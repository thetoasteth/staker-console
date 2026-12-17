import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const DEFAULT_STATE = Object.freeze({
  offlineAddress: null,
  updatedAt: null,
});

export function isValidEthAddress(value) {
  return typeof value === "string" && ETH_ADDRESS_RE.test(value);
}

/**
 * Atomic JSON state store persisted under DATA_DIR/state.json.
 */
export function createStateStore({ dataDir } = {}) {
  const statePath = path.join(dataDir, "state.json");
  let writeQueue = Promise.resolve();

  async function ensureDir() {
    await mkdir(dataDir, { recursive: true });
  }

  async function read() {
    try {
      const raw = await readFile(statePath, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") {
        return { ...DEFAULT_STATE };
      }
      const offlineAddress = isValidEthAddress(parsed.offlineAddress)
        ? parsed.offlineAddress
        : null;
      const updatedAt = typeof parsed.updatedAt === "string" ? parsed.updatedAt : null;
      return { offlineAddress, updatedAt };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function update(patch) {
    const next = writeQueue.then(async () => {
      await ensureDir();
      const current = await read();
      const nextState = { ...current };

      if (Object.prototype.hasOwnProperty.call(patch, "offlineAddress")) {
        const value = patch.offlineAddress;
        if (value === null || value === "") {
          nextState.offlineAddress = null;
        } else if (isValidEthAddress(value)) {
          nextState.offlineAddress = value;
        } else {
          const err = new Error("offlineAddress must be a valid 0x Ethereum address or null");
          err.statusCode = 400;
          throw err;
        }
      }

      nextState.updatedAt = new Date().toISOString();

      const tmp = `${statePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
      await writeFile(tmp, `${JSON.stringify(nextState, null, 2)}\n`, { mode: 0o600 });
      try {
        await rename(tmp, statePath);
      } catch (err) {
        await rm(tmp, { force: true }).catch(() => {});
        throw err;
      }

      return nextState;
    });

    writeQueue = next.catch(() => {});
    return next;
  }

  return {
    statePath,
    ensureDir,
    read,
    update,
  };
}
