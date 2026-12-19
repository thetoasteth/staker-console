import { isAddress } from "viem";

import { sessionFetch } from "@/session";

const SESSION_STORAGE_KEY = "offline-address";

let writeQueue: Promise<void> = Promise.resolve();
let stateVersion = 0;

export const OFFLINE_SIGNER_TOOLTIP =
  "No browser wallet is connected. Balances and validators are live from your node; transactions are prepared unsigned for you to sign externally and broadcast.";

export const loadOfflineAddress = async (): Promise<
  `0x${string}` | undefined
> => {
  const startVersion = stateVersion;
  await writeQueue;
  if (stateVersion !== startVersion) {
    return undefined;
  }

  try {
    const response = await sessionFetch("/api/state", {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (stateVersion !== startVersion) {
      return undefined;
    }
    if (response.ok) {
      const data = (await response.json()) as { offlineAddress?: unknown };
      if (stateVersion !== startVersion) {
        return undefined;
      }
      if (
        typeof data.offlineAddress === "string" &&
        isAddress(data.offlineAddress)
      ) {
        return data.offlineAddress as `0x${string}`;
      }
      if (data.offlineAddress === null) {
        return undefined;
      }
    }
  } catch {
    // Fall back to browser sessionStorage when running without the Pocket server.
  }

  if (stateVersion !== startVersion) {
    return undefined;
  }

  const stored = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
  if (!stored) {
    return undefined;
  }
  if (isAddress(stored)) {
    return stored as `0x${string}`;
  }
  window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  return undefined;
};

export const saveOfflineAddress = (
  address: `0x${string}` | null,
): Promise<void> => {
  const version = ++stateVersion;
  if (address) {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, address);
  } else {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  }

  const write = writeQueue.then(async () => {
    if (version !== stateVersion) {
      return;
    }
    try {
      await sessionFetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offlineAddress: address }),
      });
    } catch {
      // Ignore persistence errors when running standalone under vite dev.
    }
  });

  writeQueue = write;
  return write;
};
