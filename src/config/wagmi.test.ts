import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "wagmi";

import { config, localHoodi } from "./wagmi";

const initialState = config.state;
const request = () =>
  config
    .getClient({ chainId: localHoodi.id })
    .request({ method: "eth_chainId" }, { retryCount: 0 });

describe("RPC fallback without a configured execution endpoint", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    config.setState(initialState);
  });

  it("uses only the active browser connector on the selected network", async () => {
    const injected = vi.fn();
    const active = vi.fn().mockResolvedValue("0x88bb0");
    vi.stubGlobal("window", { ethereum: { request: injected } });
    const connect = (id: string, chainId: number) => {
      const connection = {
        chainId,
        accounts: [],
        connector: {
          id,
          uid: "active",
          getProvider: async () => ({ request: active }),
        },
      };
      config.setState({
        ...initialState,
        current: "active",
        connections: new Map([["active", connection]]),
      } as unknown as Config["state"]);
    };
    await expect(request()).rejects.toThrow(/No local/);
    connect("offline", localHoodi.id);
    await expect(request()).rejects.toThrow(/No local/);
    connect("browser", 1);
    await expect(request()).rejects.toThrow(/No local/);
    connect("browser", localHoodi.id);
    await expect(request()).resolves.toBe("0x88bb0");
    expect(active).toHaveBeenCalledOnce();
    expect(injected).not.toHaveBeenCalled();
  });
});
