import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

// Leave capacity for balance, session and other requests under the proxy's
// 32 concurrent request limit when the combined dashboard refreshes.
const MAX_WALLETS = 20;
const MAX_LABEL_LENGTH = 24;
// Keep wallets saved by older versions intact until their labels are edited.
const LEGACY_MAX_LABEL_LENGTH = 48;

const DEFAULT_STATE = Object.freeze({
  offlineAddress: null,
  wallets: [],
  updatedAt: null,
});

function validWallet(wallet, maxLabelLength) {
  return isValidEthAddress(wallet?.address) && typeof wallet.label === "string" &&
    wallet.label.length <= maxLabelLength && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(wallet.label);
}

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
      const wallets = Array.isArray(parsed.wallets)
        ? parsed.wallets
            .filter(wallet => validWallet(wallet, LEGACY_MAX_LABEL_LENGTH))
            .map(({ address, label }) => ({ address, label }))
        : [];
      return { offlineAddress, wallets, updatedAt };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function update(patch) {
    const next = writeQueue.then(async () => {
      await ensureDir();
      const current = await read();
      const nextState = { ...current };

      // Apply one address at a time inside the write queue so edits from
      // different sessions don't replace each other's lists or reconnect choice.
      if ("saveWallet" in patch || "removeWallet" in patch) {
        const save = "saveWallet" in patch;
        const address = save ? patch.saveWallet?.address : patch.removeWallet;
        if (!isValidEthAddress(address) || (save && (!validWallet(patch.saveWallet, MAX_LABEL_LENGTH) || "removeWallet" in patch))) {
          throw Object.assign(new Error(`Enter a valid address and a label of up to ${MAX_LABEL_LENGTH} characters.`), { statusCode: 400 });
        }
        const wallets = [...current.wallets];
        const index = wallets.findIndex(w => w.address.toLowerCase() === address.toLowerCase());
        if (save) {
          if (index < 0 && wallets.length >= MAX_WALLETS) {
            throw Object.assign(new Error(`You can save up to ${MAX_WALLETS} wallets.`), { statusCode: 400 });
          }
          wallets[index < 0 ? wallets.length : index] = {
            address: address.toLowerCase(),
            label: patch.saveWallet.label.trim(),
          };
        } else if (index >= 0) {
          wallets.splice(index, 1);
        }
        nextState.wallets = wallets;
      }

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
