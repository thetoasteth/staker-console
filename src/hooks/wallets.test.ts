import { connect, createConfig, disconnect, http } from "@wagmi/core";
import { mainnet } from "viem/chains";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OfflineConnector } from "@/config/OfflineConnector";
import { parseValidatorsResponse } from "@/types/validator";

import { fetchValidators, summarizeValidators } from "./useValidators";
import { canTransactWith, walletOptions } from "./useWallets";

vi.mock("@/session", () => ({
  sessionFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));

const first = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const other = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const rows = (address: string, key: string) => {
  const pubkey = "0x" + key.repeat(48);
  return parseValidatorsResponse([
    {
      validator: {
        index: "1",
        balance: "32000000000",
        status: "active_ongoing",
        validator: {
          pubkey,
          withdrawal_credentials: "0x02" + "00".repeat(11) + address.slice(2),
          effective_balance: "32000000000",
          activation_epoch: "1",
          activation_eligibility_epoch: "0",
          exit_epoch: "0",
          slashed: false,
          withdrawable_epoch: "0",
        },
      },
      pending_deposits: [
        {
          amount: "2000000000",
          pubkey,
          signature: "0x" + "cd".repeat(96),
          slot: "1",
          withdrawal_credentials: "0x02" + "00".repeat(11) + address.slice(2),
        },
      ],
      pending_partial_withdrawals: [
        { validator_index: "1", amount: "1000000000", withdrawable_epoch: "2" },
      ],
    },
  ]);
};

describe("wallet scope", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("merges labels case-insensitively without giving a watched address transaction access", () => {
    const saved = [
      { address: first, label: "Primary" },
      { address: other, label: "Secondary" },
    ] as const;
    const mixed = "0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    expect(walletOptions([...saved], mixed, "all")).toEqual(saved);
    expect(canTransactWith(first, mixed)).toBe(true);
    expect(canTransactWith(first, "all")).toBe(false);
    expect(canTransactWith(first, other)).toBe(false);
    expect(canTransactWith(undefined, first)).toBe(false);
  });

  it("combines pending changes and balances once per key and rejects another wallet's rows", () => {
    const a = rows(first, "ab");
    const b = rows(other, "cd");
    const group = { address: first, rows: [...a, ...a, ...b] };
    expect(summarizeValidators([group])).toMatchObject({
      validatorCount: 1,
      totalBalance: 32,
    });
    expect(
      summarizeValidators([group, { address: other, rows: b }]),
    ).toMatchObject({
      activeValidatorCount: 2,
      validatorCount: 2,
      totalBalance: 64,
      totalEffective: 64,
      totalDepositAmount: 4,
      totalWithdrawalAmount: 2,
    });
  });

  it("switches the offline account in wagmi and in the provider together", async () => {
    const config = createConfig({
      chains: [mainnet],
      transports: { 1: http() },
      storage: null,
    });
    await connect(config, {
      connector: OfflineConnector({ address: first, defaultChainId: 1 }),
    });
    const connector = config.state.connections.get(
      config.state.current!,
    )!.connector;
    const provider = (await connector.getProvider()) as {
      request(args: { method: string }): Promise<string[]>;
    };
    connector.onAccountsChanged([other]);
    expect(config.state.connections.get(connector.uid)?.accounts).toEqual([
      other,
    ]);
    expect(await provider.request({ method: "eth_accounts" })).toEqual([other]);
    connector.onAccountsChanged(["bad"]);
    expect(await connector.getAccounts()).toEqual([other]);
    expect(
      walletOptions(
        [
          { address: first, label: "Primary" },
          { address: other, label: "Secondary" },
        ],
        other,
        other,
      ),
    ).toEqual([
      { address: other, label: "Secondary" },
      { address: first, label: "Primary" },
    ]);
    await disconnect(config);
  });

  it("keeps an empty 404 distinct from a failed lookup and shows both proxy and upstream status", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(
          Response.json({ error: "Unknown route" }, { status: 404 }),
        )
        .mockResolvedValueOnce(
          Response.json(
            { error: "mainnet deposit-backend — HTTP 503 Service Unavailable" },
            { status: 502 },
          ),
        ),
    );
    await expect(fetchValidators(first, 1)).resolves.toEqual([]);
    await expect(fetchValidators(first, 1)).rejects.toThrow(
      /HTTP 404.*Unknown route/,
    );
    await expect(fetchValidators(other, 1)).rejects.toThrow(
      /HTTP 502.*503 Service Unavailable/,
    );
  });
});
