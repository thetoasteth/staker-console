import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchBuilder } from "./useBuilderLookup";
import { fetchBuilders } from "./useBuilders";

vi.mock("@/session", () => ({
  sessionFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));

const address = "0x" + "11".repeat(20);
const pubkey = "0x" + "ab".repeat(48);

describe("builder backend support", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("accepts a valid builder list or a confirmed empty lookup", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const result of [
      new Response("", { status: 404 }),
      new Response("", { status: 404, headers: { "X-Cache": "STALE" } }),
      new Response("Not found", {
        status: 404,
        headers: { "X-Cache": "BYPASS" },
      }),
      new Response("", { status: 501 }),
      Response.json({}),
    ]) {
      fetch.mockResolvedValueOnce(result);
      await expect(fetchBuilders(address, 560048)).rejects.toThrow();
    }
    fetch.mockResolvedValueOnce(
      new Response(null, { status: 404, headers: { "X-Cache": "BYPASS" } }),
    );
    await expect(fetchBuilders(address, 560048)).resolves.toEqual([]);
    fetch.mockResolvedValueOnce(Response.json([]));
    await expect(fetchBuilders(address, 560048)).resolves.toEqual([]);
  });

  it("distinguishes fresh missing builder keys from failed or cached lookups", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const result of [
      new Response("", { status: 404 }),
      new Response("Not found", {
        status: 404,
        headers: { "X-Cache": "BYPASS" },
      }),
      new Response("", { status: 501 }),
    ]) {
      fetch.mockResolvedValueOnce(result);
      await expect(fetchBuilder(pubkey, 560048)).rejects.toThrow();
    }
    fetch.mockResolvedValueOnce(
      new Response("", { status: 404, headers: { "X-Cache": "BYPASS" } }),
    );
    await expect(fetchBuilder(pubkey, 560048)).resolves.toBeNull();
  });
});
