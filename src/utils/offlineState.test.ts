import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadOfflineAddress, saveOfflineAddress } from "./offlineState";

const first = "0x1111111111111111111111111111111111111111" as const;
const second = "0x2222222222222222222222222222222222222222" as const;

const mockSessionFetch = vi.fn();

vi.mock("@/session", () => ({
  sessionFetch: (...args: unknown[]) => mockSessionFetch(...args),
}));

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("offlineState", () => {
  beforeEach(() => {
    mockSessionFetch.mockReset();
    vi.stubGlobal("window", { sessionStorage: createMemoryStorage() });
  });

  it("waits for an in-flight disconnect clear before loading the offline address", async () => {
    let serverAddress: string | null = first;
    let resolvePut!: () => void;
    const putDone = new Promise<void>((resolve) => {
      resolvePut = resolve;
    });

    mockSessionFetch.mockImplementation(
      async (_url: string, init?: Parameters<typeof fetch>[1]) => {
        if (init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as {
            offlineAddress: string | null;
          };
          await putDone;
          serverAddress = body.offlineAddress;
          return Response.json({ offlineAddress: serverAddress });
        }
        return Response.json({ offlineAddress: serverAddress });
      },
    );

    const clearPromise = saveOfflineAddress(null);
    const loadPromise = loadOfflineAddress();

    resolvePut();
    await clearPromise;
    await expect(loadPromise).resolves.toBeUndefined();
  });

  it("discards a stale load when disconnect clears offlineAddress right after load starts", async () => {
    let resolveGet!: (res: Response) => void;
    const getPromise = new Promise<Response>((resolve) => {
      resolveGet = resolve;
    });

    mockSessionFetch.mockImplementation(
      async (_url: string, init?: Parameters<typeof fetch>[1]) => {
        if (init?.method === "PUT") {
          return Response.json({ offlineAddress: null });
        }
        return getPromise;
      },
    );

    // Simulates ConnectWallet child effect firing before AppContent disconnect effect.
    const loadPromise = loadOfflineAddress();
    const clearPromise = saveOfflineAddress(null);

    resolveGet(Response.json({ offlineAddress: first }));
    await clearPromise;
    await expect(loadPromise).resolves.toBeUndefined();
  });

  it("persists the newly chosen address when clearing and reconnecting quickly", async () => {
    const writes: Array<string | null> = [];
    mockSessionFetch.mockImplementation(
      async (_url: string, init?: Parameters<typeof fetch>[1]) => {
        if (init?.method === "PUT") {
          const body = JSON.parse(String(init.body)) as {
            offlineAddress: string | null;
          };
          writes.push(body.offlineAddress);
          return Response.json({ offlineAddress: body.offlineAddress });
        }
        return Response.json({ offlineAddress: writes.at(-1) ?? null });
      },
    );

    await Promise.all([saveOfflineAddress(null), saveOfflineAddress(second)]);
    expect(writes.at(-1)).toBe(second);
    await expect(loadOfflineAddress()).resolves.toBe(second);
  });
});
