import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Two-tier in-memory + atomic JSON disk cache stored under DATA_DIR/cache.
 * Provides TTL-aware lookups, in-flight request coalescing, and stale fallback
 * when upstream beacon/deposit-backend requests fail.
 */
export function createCache({ dataDir, maxMemoryEntries = 256 } = {}) {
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

  async function writeDisk(key, entry) {
    await ensureDir();
    const target = filePathFor(key);
    const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await writeFile(tmp, JSON.stringify(entry), "utf8");
    try {
      await rename(tmp, target);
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
    try {
      await writeDisk(key, entry);
    } catch {
      // Disk write errors should not break live reads; in-memory entry remains available.
    }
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
      } catch (err) {
        if (existing) {
          return { ...existing, cacheStatus: "STALE" };
        }
        throw err;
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
