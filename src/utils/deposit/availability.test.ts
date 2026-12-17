import { afterEach, describe, expect, it, vi } from "vitest";

import { verifyNewValidators } from "./availability";

vi.mock("@/session", () => ({
  sessionFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));

const deposit = {
  pubkey: "AF".repeat(48),
  withdrawal_credentials: "01" + "00".repeat(31),
  amount: 32e9,
  signature: "ab".repeat(96),
};
const missing = () =>
  new Response(null, { status: 404, headers: { "X-Cache": "BYPASS" } });

describe("new validator preflight", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("checks each normalized key against the selected network without caching", async () => {
    const fetch = vi.fn(async () => missing());
    vi.stubGlobal("fetch", fetch);
    await verifyNewValidators(
      [deposit, { ...deposit, pubkey: "ac".repeat(48) }],
      560048,
    );
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledWith(
      "/api/hoodi/v1/validators/0x" + "00".repeat(20) + "?fresh=1",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(fetch).toHaveBeenCalledWith(
      "/api/hoodi/v1/validator/0x" + "af".repeat(48) + "?fresh=1",
      expect.objectContaining({ cache: "no-store", redirect: "error" }),
    );
  });

  it("rejects an indexed deposit before the key appears in the beacon state", async () => {
    const validator = {
      balance: "0",
      index: "0",
      status: "unknown",
      validator: {
        pubkey: "0x" + deposit.pubkey.toLowerCase(),
        withdrawal_credentials: "0x" + deposit.withdrawal_credentials,
        effective_balance: "0",
        activation_eligibility_epoch: "0",
        activation_epoch: "0",
        exit_epoch: "0",
        slashed: false,
        withdrawable_epoch: "0",
      },
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json([{ validator }], { headers: { "X-Cache": "BYPASS" } }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(verifyNewValidators([deposit], 1)).rejects.toThrow(
      /pending deposit/,
    );
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("rejects duplicates with mixed case before any requests", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(
      verifyNewValidators(
        [deposit, { ...deposit, pubkey: deposit.pubkey.toLowerCase() }],
        1,
      ),
    ).rejects.toThrow(/unique/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks the entire submission on a used key, an ambiguous 404 or a failed lookup", async () => {
    for (const response of [
      Response.json({ index: 1 }),
      new Response(null, { status: 503 }),
      new Response("Not found", {
        status: 404,
        headers: { "X-Cache": "BYPASS" },
      }),
      new Response(null, { status: 404, headers: { "X-Cache": "STALE" } }),
      new Response(null, { status: 404 }),
    ]) {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(missing())
          .mockResolvedValueOnce(missing())
          .mockResolvedValueOnce(response),
      );
      await expect(
        verifyNewValidators(
          [deposit, { ...deposit, pubkey: "cd".repeat(48) }],
          1,
        ),
      ).rejects.toThrow();
    }
  });
});
