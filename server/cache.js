import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Two-tier in-memory + atomic JSON disk cache stored under DATA_DIR/cache.
 * Never return expired data after a failed refresh.
 */
export function createCache({ dataDir, maxMemoryEntries = 32, maxDiskEntries = 128 } = {}) {
  const cacheDir = path.join(dataDir, "cache");
  const memory = new Map();
  const inflight = new Map();
  let dirReady = null;

  function ensureDir() {
    if (!dirReady) {
      dirReady = mkdir(cacheDir, { recursive: true }).catch((err) => {
        dirReady = null;
        throw err;
      });
    }
    return dirReady;
  }

  function filePathFor(key) {
    const hash = createHash("sha256").update(key).digest("hex");
    return path.join(cacheDir, `${hash}.json`);
  }

  function rememberInMemory(key, entry) {
    if (memory.has(key)) {
      memory.delete(key);
    }
    memory.set(key, entry);
    while (memory.size > maxMemoryEntries) {
      const oldestKey = memory.keys().next().value;
      memory.delete(oldestKey);
    }
  }

  async function readDisk(key) {
    try {
      const raw = await readFile(filePathFor(key), "utf8");
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed !== "object" ||
        typeof parsed.fetchedAt !== "number" ||
        typeof parsed.status !== "number" ||
        typeof parsed.body !== "string"
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  let writes = Promise.resolve();
  async function trimDisk() {
    const files = (await readdir(cacheDir)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name));
    if (files.length <= maxDiskEntries) return;
    const entries = [];
    for (const name of files) {
      const file = path.join(cacheDir, name);
      entries.push({ file, time: (await stat(file)).mtimeMs });
    }
    entries.sort((a, b) => a.time - b.time);
    for (const { file } of entries.slice(0, entries.length - maxDiskEntries)) {
      await rm(file, { force: true });
    }
  }

  async function writeDisk(key, entry) {
    await ensureDir();
    const target = filePathFor(key);
    const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(entry), { mode: 0o600 });
      await rename(tmp, target);
      await trimDisk();
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  async function peek(key, ttlMs) {
    let entry = memory.get(key);
    if (!entry) {
      entry = await readDisk(key);
      if (entry) {
        rememberInMemory(key, entry);
      }
    }
    if (!entry) {
      return null;
    }
    const ageMs = Date.now() - entry.fetchedAt;
    return {
      ...entry,
      isFresh: ageMs >= 0 && ageMs < ttlMs,
    };
  }

  async function set(key, value) {
    const entry = {
      status: value.status,
      contentType: value.contentType || "application/json",
      body: value.body,
      fetchedAt: Date.now(),
    };
    rememberInMemory(key, entry);
    // Serialize writes so pruning can't race another rename.
    writes = writes.then(() => writeDisk(key, entry)).catch(() => {});
    await writes;
    return entry;
  }

  async function getOrFetch(key, ttlMs, fetcher) {
    const existing = await peek(key, ttlMs);
    if (existing && existing.isFresh) {
      return { ...existing, cacheStatus: "HIT" };
    }

    if (inflight.has(key)) {
      return inflight.get(key);
    }

    const promise = (async () => {
      try {
        const result = await fetcher();
        if (result.cacheable) {
          const saved = await set(key, result);
          return { ...saved, cacheStatus: "MISS" };
        }
        return {
          status: result.status,
          contentType: result.contentType || "application/json",
          body: result.body,
          fetchedAt: Date.now(),
          cacheStatus: "BYPASS",
        };
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, promise);
    return promise;
  }

  return {
    cacheDir,
    ensureDir,
    peek,
    set,
    getOrFetch,
  };
}
