import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  readdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createCache } from "./cache.js";
import {
  buildUpstreamApiUrl,
  matchAllowedApiRoute,
  parseBeaconUrls,
  redactEndpoints,
  resolveRuntimeSettings,
  startServer,
  validateJsonRpcPayload,
} from "./index.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const RUN_BACKEND_SCRIPT = path.join(
  REPO_ROOT,
  "scripts",
  "run-deposit-backend.sh",
);

const VALID_ADDRESS = "0xd8da6bf26964af9d7eed9e03e53415d37aa9604a";
const VALID_PUBKEY = `0x${"ab".repeat(48)}`;

const testPassword = "test-server-only-password";
const sessions = new Map();

async function login(port, password = testPassword) {
  const res = await fetch(`http://127.0.0.1:${port}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (res.status !== 200) return;
  return {
    cookie: res.headers.get("set-cookie").split(";")[0],
    "X-Console-Key": (await res.json()).key,
  };
}

async function authenticatedFetch(url, options = {}) {
  const port = Number(new URL(url).port);
  if (!sessions.has(port)) sessions.set(port, await login(port));
  return fetch(url, {
    ...options,
    headers: { ...sessions.get(port), ...options.headers },
  });
}

const activeServers = [];
const tempDirs = [];

async function createTempFixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "staker-console-test-"));
  const dataDir = path.join(root, "data");
  const distDir = path.join(root, "dist");
  await mkdir(path.join(distDir, "assets"), { recursive: true });
  await writeFile(
    path.join(distDir, "index.html"),
    "<!doctype html><html><body><div id='app-root'></div></body></html>",
    "utf8",
  );
  await writeFile(
    path.join(distDir, "assets", "main.hash.js"),
    "console.log('ok');",
    "utf8",
  );
  tempDirs.push(root);
  return { root, dataDir, distDir };
}

async function bootTestServer(options = {}) {
  const started = await startServer({
    host: "127.0.0.1",
    port: 0,
    ...options,
    env: { CONSOLE_PASSWORD: testPassword, ...options.env },
  });
  activeServers.push(started.server);
  return started;
}

afterEach(async () => {
  sessions.clear();
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    await new Promise((resolve) => srv.close(resolve));
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("URL helpers, runtime settings, and JSON-RPC validation", () => {
  it("does not enable any third-party default URLs when no env vars are set", () => {
    const settings = resolveRuntimeSettings({});
    assert.equal(settings.hoodiEnabled, false);
    assert.equal(settings.mainnetEnabled, false);
    assert.equal(settings.hoodiRpcEnabled, false);
    assert.equal(settings.mainnetRpcEnabled, false);
    assert.equal(settings.hoodiApiUrl, "");
    assert.equal(settings.mainnetApiUrl, "");
    assert.equal(settings.hoodiRpcUrl, "");
    assert.equal(settings.mainnetRpcUrl, "");
  });

  it("parses Beacon URLs and prefers explicit API URL overrides over internal Compose deposit-backend", () => {
    assert.deepEqual(
      parseBeaconUrls(
        "http://127.0.0.1:5052, https://beacon.local:5052 file:///etc/passwd not-a-url http://127.0.0.1:5052",
      ),
      ["http://127.0.0.1:5052/", "https://beacon.local:5052/"],
    );

    const noInternal = resolveRuntimeSettings({
      MAINNET_BEACON_URL: "http://127.0.0.1:5052",
    });
    assert.equal(noInternal.useComposeMainnet, false);
    assert.equal(noInternal.mainnetEnabled, false);
    assert.equal(noInternal.mainnetApiUrl, "");

    const compose = resolveRuntimeSettings({
      MAINNET_BEACON_URL: "http://127.0.0.1:5052",
      MAINNET_INTERNAL_API_URL: "http://deposit-backend-mainnet:8080/api",
    });
    assert.equal(compose.useComposeMainnet, true);
    assert.equal(compose.mainnetEnabled, true);
    assert.equal(
      compose.mainnetApiUrl,
      "http://deposit-backend-mainnet:8080/api",
    );

    const overridden = resolveRuntimeSettings({
      MAINNET_BEACON_URL: "http://127.0.0.1:5052",
      MAINNET_INTERNAL_API_URL: "http://deposit-backend-mainnet:8080/api",
      VITE_MAINNET_API_URL: "http://127.0.0.1:9000/api",
    });
    assert.equal(overridden.useComposeMainnet, false);
    assert.equal(overridden.mainnetEnabled, true);
    assert.equal(overridden.mainnetApiUrl, "http://127.0.0.1:9000/api");
  });

  it("respects self-hosted Mainnet API and local RPC configuration", () => {
    const settings = resolveRuntimeSettings({
      VITE_MAINNET_API_URL: "http://127.0.0.1:8081/api",
      MAINNET_RPC_URL: "http://127.0.0.1:8545",
    });
    assert.equal(settings.hoodiEnabled, false);
    assert.equal(settings.mainnetEnabled, true);
    assert.equal(settings.mainnetRpcEnabled, true);
    assert.equal(settings.hoodiRpcEnabled, false);
    assert.equal(settings.mainnetApiUrl, "http://127.0.0.1:8081/api");
    assert.equal(settings.mainnetRpcUrl, "http://127.0.0.1:8545/");
  });

  it("builds upstream URLs cleanly whether or not base URL includes /api", () => {
    assert.equal(
      buildUpstreamApiUrl("http://127.0.0.1:8081", "/v1/head"),
      "http://127.0.0.1:8081/api/v1/head",
    );
    assert.equal(
      buildUpstreamApiUrl(
        "http://127.0.0.1:8081/api/",
        `/v1/validators/${VALID_ADDRESS}`,
      ),
      `http://127.0.0.1:8081/api/v1/validators/${VALID_ADDRESS}`,
    );
  });

  it("allowlists only expected deposit-backend routes", () => {
    assert.ok(matchAllowedApiRoute("/v1/head"));
    assert.ok(matchAllowedApiRoute("/v1/fork/head"));
    assert.ok(matchAllowedApiRoute(`/v1/validators/${VALID_ADDRESS}`));
    assert.ok(matchAllowedApiRoute(`/v1/validator/${VALID_PUBKEY}`));
    assert.ok(matchAllowedApiRoute(`/v1/builders/${VALID_ADDRESS}`));
    assert.ok(matchAllowedApiRoute(`/v1/builder/${VALID_PUBKEY}`));
    assert.equal(matchAllowedApiRoute("/v1/admin/secret"), null);
    assert.equal(matchAllowedApiRoute("/v1/validators/not-an-address"), null);
    assert.equal(matchAllowedApiRoute("/v1/head/../secret"), null);
  });

  it("limits eth_getLogs to Safe execution events for one address and at most 500 blocks", () => {
    const filter = {
      address: VALID_ADDRESS,
      fromBlock: "0x1",
      toBlock: "0x1f4",
      topics: [[
        "0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e",
        "0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23",
      ]],
    };
    const request = { method: "eth_getLogs", params: [filter] };
    assert.equal(validateJsonRpcPayload(request).ok, true);
    for (const params of [
      [], [null], [filter, filter], [{ ...filter, address: [VALID_ADDRESS] }],
      [{ ...filter, fromBlock: "earliest" }], [{ ...filter, toBlock: "0x0" }],
      [{ ...filter, toBlock: "0x1f5" }], [{ ...filter, topics: [null] }],
      [{ ...filter, topics: [[filter.topics[0][0], null]] }],
      [{ ...filter, blockHash: "0x01" }],
    ]) {
      assert.equal(validateJsonRpcPayload([request, { ...request, params }]).statusCode, 403);
    }
  });

  it("allowlists only safe Ethereum JSON-RPC methods and rejects admin methods", () => {
    assert.equal(
      validateJsonRpcPayload({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [],
      }).ok,
      true,
    );
    assert.equal(
      validateJsonRpcPayload([
        { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
        {
          jsonrpc: "2.0",
          id: 2,
          method: "eth_getBalance",
          params: [VALID_ADDRESS, "latest"],
        },
      ]).ok,
      true,
    );

    const adminCheck = validateJsonRpcPayload({
      jsonrpc: "2.0",
      id: 1,
      method: "admin_nodeInfo",
    });
    assert.equal(adminCheck.ok, false);
    assert.equal(adminCheck.statusCode, 403);

    const debugCheck = validateJsonRpcPayload({
      jsonrpc: "2.0",
      id: 1,
      method: "debug_traceTransaction",
    });
    assert.equal(debugCheck.ok, false);
    assert.equal(debugCheck.statusCode, 403);

    const emptyBatch = validateJsonRpcPayload([]);
    assert.equal(emptyBatch.ok, false);
    assert.equal(emptyBatch.statusCode, 400);
  });
});

describe("Pocket HTTP server", () => {
  it("serves GET and HEAD /health returning 200 with strict local-only CSP", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const { port } = await bootTestServer({
      dataDir,
      distDir,
      env: {
        VITE_HOODI_API_URL: "http://127.0.0.1:8081/api",
        HOODI_RPC_URL: "http://127.0.0.1:8545",
      },
    });

    const res = await authenticatedFetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    const csp = res.headers.get("content-security-policy") || "";
    assert.match(csp, /connect-src 'self'/);
    assert.match(csp, /frame-src 'none'/);
    assert.match(csp, /'wasm-unsafe-eval'/);
    assert.doesNotMatch(csp, /reown|walletconnect|googleapis/);

    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.dataDirWritable, true);
    assert.equal(body.configured, true);
    assert.equal(body.networks.hoodi, true);
    assert.equal(body.networks.mainnet, false);
    assert.equal(body.rpc.hoodi, true);
    assert.equal(body.rpc.mainnet, false);

    const headRes = await authenticatedFetch(
      `http://127.0.0.1:${port}/health`,
      {
        method: "HEAD",
      },
    );
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), "");
  });

  it("serves dynamic /runtime-config.js without exposing upstream API or RPC URLs", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const { port } = await bootTestServer({
      dataDir,
      distDir,
      env: {
        VITE_MAINNET_API_URL: "http://127.0.0.1:8081/api",
        MAINNET_RPC_URL: "http://127.0.0.1:8545/secret-token",
        VITE_MAINNET_APP_URL: "https://user:secret-token@example.com/",
        VITE_HOODI_APP_URL: "https://example.com/?key=secret-token",
      },
    });

    const res = await authenticatedFetch(
      `http://127.0.0.1:${port}/runtime-config.js`,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const script = await res.text();
    assert.match(script, /"mainnetEnabled":true/);
    assert.match(script, /"mainnetRpcEnabled":true/);
    assert.match(script, /"hoodiEnabled":false/);
    assert.match(script, /"hoodiRpcEnabled":false/);
    assert.doesNotMatch(script, /projectId/);
    assert.doesNotMatch(script, /secret-token/);
    assert.doesNotMatch(script, /8081/);
    assert.doesNotMatch(script, /8545/);
  });

  it("serves static assets, SPA fallback, and blocks encoded traversal", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const { port } = await bootTestServer({ dataDir, distDir, env: {} });

    const assetRes = await authenticatedFetch(
      `http://127.0.0.1:${port}/assets/main.hash.js`,
    );
    assert.equal(assetRes.status, 200);
    assert.match(assetRes.headers.get("cache-control") || "", /immutable/);
    assert.equal(await assetRes.text(), "console.log('ok');");

    const spaRes = await authenticatedFetch(
      `http://127.0.0.1:${port}/dashboard`,
    );
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /app-root/);

    const traversalStatus = await new Promise((resolve, reject) => {
      const req = http.get(
        {
          hostname: "127.0.0.1",
          port,
          path: "/%2e%2e/data/state.json",
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
    });
    assert.equal(traversalStatus, 400);
  });

  it("persists state under DATA_DIR/state.json and enforces validation & CSRF checks", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const first = await bootTestServer({ dataDir, distDir, env: {} });

    const initialRes = await authenticatedFetch(
      `http://127.0.0.1:${first.port}/api/state`,
    );
    assert.equal(initialRes.status, 200);
    assert.equal((await initialRes.json()).offlineAddress, null);

    // Reject cross-site write
    const csrfRes = await authenticatedFetch(
      `http://127.0.0.1:${first.port}/api/state`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ offlineAddress: VALID_ADDRESS }),
      },
    );
    assert.equal(csrfRes.status, 403);

    // Reject invalid address
    const badAddrRes = await authenticatedFetch(
      `http://127.0.0.1:${first.port}/api/state`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offlineAddress: "not-an-eth-address" }),
      },
    );
    assert.equal(badAddrRes.status, 400);

    // Reject wrong content type
    const badTypeRes = await authenticatedFetch(
      `http://127.0.0.1:${first.port}/api/state`,
      {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: "hello",
      },
    );
    assert.equal(badTypeRes.status, 415);

    // Valid write persists to DATA_DIR/state.json
    const saveRes = await authenticatedFetch(
      `http://127.0.0.1:${first.port}/api/state`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offlineAddress: VALID_ADDRESS }),
      },
    );
    assert.equal(saveRes.status, 200);
    const saved = await saveRes.json();
    assert.equal(saved.offlineAddress, VALID_ADDRESS);

    const diskRaw = await readFile(path.join(dataDir, "state.json"), "utf8");
    assert.equal(JSON.parse(diskRaw).offlineAddress, VALID_ADDRESS);

    // Restart server against the same DATA_DIR and verify persistence
    const second = await bootTestServer({ dataDir, distDir, env: {} });
    const reloadRes = await authenticatedFetch(
      `http://127.0.0.1:${second.port}/api/state`,
    );
    assert.equal(reloadRes.status, 200);
    assert.equal((await reloadRes.json()).offlineAddress, VALID_ADDRESS);
  });

  it("merges saved wallet edits, keeps labels across disconnects and supports old state files", async () => {
    const fixture = await createTempFixture();
    const { port } = await bootTestServer(fixture);
    const url = `http://127.0.0.1:${port}/api/state`;
    const put = (patch) => authenticatedFetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    await writeFile(path.join(fixture.dataDir, "state.json"), JSON.stringify({ offlineAddress: VALID_ADDRESS }));
    assert.deepEqual((await (await authenticatedFetch(url)).json()).wallets, []);
    const wallet = { address: VALID_ADDRESS, label: "Primary" };
    const other = { address: "0x" + "ab".repeat(20), label: "Secondary" };
    await Promise.all([put({ saveWallet: wallet }), put({ saveWallet: other }), put({ offlineAddress: null })]);
    const renamed = await (await put({ saveWallet: {
      address: VALID_ADDRESS.replace("d8", "D8"), label: " Updated ",
    } })).json();
    assert.equal(renamed.offlineAddress, null);
    assert.equal(renamed.wallets.length, 2);
    assert.equal(renamed.wallets.find(w => w.address === VALID_ADDRESS).label, "Updated");
    for (const patch of [
      { saveWallet: { ...wallet, label: "x".repeat(25) } },
      { saveWallet: { ...wallet, label: "bad\nlabel" } },
      { saveWallet: { ...wallet, address: "invalid" } },
      { removeWallet: 42 },
    ]) assert.equal((await put(patch)).status, 400);
    await put({ removeWallet: VALID_ADDRESS });
    const restart = await bootTestServer(fixture);
    const state = await authenticatedFetch(`http://127.0.0.1:${restart.port}/api/state`);
    assert.deepEqual((await state.json()).wallets, [other]);
  });

  it("preserves legacy labels across writes and limits new and edited labels to 24 characters", async () => {
    const fixture = await createTempFixture();
    const { port } = await bootTestServer(fixture);
    const legacy = { address: VALID_ADDRESS, label: "x".repeat(48) };
    await writeFile(path.join(fixture.dataDir, "state.json"), JSON.stringify({ wallets: [legacy] }));
    const url = `http://127.0.0.1:${port}/api/state`;
    const save = (saveWallet) => authenticatedFetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ saveWallet }),
    });
    const other = { address: "0x" + "ab".repeat(20), label: "y".repeat(24) };
    assert.equal((await save({ ...other, label: other.label + "z" })).status, 400);
    assert.equal((await save(other)).status, 200);
    assert.equal((await save({ ...legacy, label: "x".repeat(25) })).status, 400);
    assert.deepEqual((await (await authenticatedFetch(url)).json()).wallets, [legacy, other]);
    const renamed = { ...legacy, label: "x".repeat(24) };
    assert.deepEqual((await (await save(renamed)).json()).wallets, [renamed, other]);
  });

  it("reports upstream statuses and transport failures without logging endpoints or wallet data", async () => {
    const logs = [];
    const secret = "https://private.invalid/secret?token=hidden";
    const responses = [
      () => new Response(secret, { status: 503 }),
      () => { throw new TypeError(secret, { cause: { code: "ECONNREFUSED" } }); },
      () => new Response(secret, { status: 429 }),
      () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "Failed " + secret } }),
      () => { throw new DOMException(secret, "TimeoutError"); },
    ];
    const { port } = await bootTestServer({
      ...(await createTempFixture()),
      env: { MAINNET_API_URL: secret, MAINNET_RPC_URL: secret },
      fetchImpl: async () => responses.shift()(),
      logError: line => logs.push(line),
    });
    const url = `http://127.0.0.1:${port}`;
    const validator = () => authenticatedFetch(url + "/api/mainnet/v1/validators/" + VALID_ADDRESS);
    const rpc = () => authenticatedFetch(url + "/rpc/mainnet", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "eth_chainId", id: 1 }),
    });
    for (const [request, status, pattern] of [
      [validator, 502, /HTTP 503 Service Unavailable/],
      [validator, 502, /Connection refused.*ECONNREFUSED/],
      [validator, 429, /HTTP 429/],
      [rpc, 200, /-32000/],
      [rpc, 502, /timed out/],
    ]) {
      const result = await request();
      const body = await result.text();
      assert.equal(result.status, status);
      assert.match(body, pattern);
      assert.match(logs.at(-1), pattern);
      assert.doesNotMatch(body + logs.join(" "), /https?:|private|secret|hidden|0xd8da/i);
    }
    assert.equal(logs.length, 5);
  });

  it("proxies JSON-RPC calls to local execution node with method allowlist and CSRF protection", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const rpcCalls = [];

    const fakeFetch = async (url, init) => {
      rpcCalls.push({ url, init });
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    };

    const started = await bootTestServer({
      dataDir,
      distDir,
      env: {
        MAINNET_RPC_URL: "http://127.0.0.1:8545",
      },
      fetchImpl: fakeFetch,
    });

    // Reject GET
    const getRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/rpc/mainnet`,
    );
    assert.equal(getRes.status, 405);

    // Reject cross-site POST
    const csrfRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/rpc/mainnet`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_chainId",
          params: [],
        }),
      },
    );
    assert.equal(csrfRes.status, 403);

    // Reject unconfigured network
    const hoodiRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/rpc/hoodi`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_chainId",
          params: [],
        }),
      },
    );
    assert.equal(hoodiRes.status, 503);

    // Reject disallowed admin method
    const adminRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/rpc/mainnet`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "admin_peers",
          params: [],
        }),
      },
    );
    assert.equal(adminRes.status, 403);
    assert.equal(rpcCalls.length, 0);

    // Forward allowed method
    const okRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/rpc/mainnet`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_chainId",
          params: [],
        }),
      },
    );
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), {
      jsonrpc: "2.0",
      id: 1,
      result: "0x1",
    });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].url, "http://127.0.0.1:8545/");
    assert.equal(rpcCalls[0].init.method, "POST");
  });

  it("proxies read-only deposit-backend APIs to user-configured upstream and caches in DATA_DIR", async () => {
    const { dataDir, distDir } = await createTempFixture();
    const calls = [];
    let shouldFail = false;

    const fakeFetch = async (url, init) => {
      calls.push({ url, init });
      if (shouldFail) {
        return new Response("upstream down", { status: 503 });
      }
      return new Response(JSON.stringify({ slot: "123456" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const started = await bootTestServer({
      dataDir,
      distDir,
      env: {
        VITE_HOODI_API_URL: "http://127.0.0.1:8081/api",
      },
      fetchImpl: fakeFetch,
    });

    // First call -> MISS, routed directly to configured local deposit-backend
    const res1 = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/head`,
    );
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get("x-cache"), "MISS");
    assert.deepEqual(await res1.json(), { slot: "123456" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:8081/api/v1/head");
    assert.equal(calls[0].init.redirect, "error");

    // Second call -> HIT from cache (no upstream fetch)
    const res2 = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/head`,
    );
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get("x-cache"), "HIT");
    assert.equal(calls.length, 1);

    // Restart server with same DATA_DIR -> reads persisted disk cache
    const restarted = await bootTestServer({
      dataDir,
      distDir,
      env: {
        VITE_HOODI_API_URL: "http://127.0.0.1:8081/api",
      },
      fetchImpl: fakeFetch,
    });
    const res3 = await authenticatedFetch(
      `http://127.0.0.1:${restarted.port}/api/hoodi/v1/head`,
    );
    assert.equal(res3.status, 200);
    assert.equal(res3.headers.get("x-cache"), "HIT");
    assert.equal(calls.length, 1);

    // Unconfigured mainnet returns 503
    const mainnetRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/mainnet/v1/head`,
    );
    assert.equal(mainnetRes.status, 503);

    // Disallowed route returns 404
    const unknownRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/unknown`,
    );
    assert.equal(unknownRes.status, 404);

    // Non-GET/HEAD method returns 405
    const postRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/head`,
      { method: "POST" },
    );
    assert.equal(postRes.status, 405);

    // Verify 502 when upstream fails with no prior cache entry
    shouldFail = true;
    const coldFailRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/validators/${VALID_ADDRESS}`,
    );
    assert.equal(coldFailRes.status, 502);

    // Reject stale data when an expired cache entry exists on disk and upstream fails
    const staleKey = `hoodi:/v1/validators/${VALID_ADDRESS}`;
    const staleCachePath = path.join(
      dataDir,
      "cache",
      `${(await import("node:crypto")).createHash("sha256").update(staleKey).digest("hex")}.json`,
    );
    await writeFile(
      staleCachePath,
      JSON.stringify({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{ validator: "cached-stale" }]),
        fetchedAt: Date.now() - 120_000,
      }),
      "utf8",
    );
    const staleServer = await bootTestServer({
      dataDir,
      distDir,
      env: {
        VITE_HOODI_API_URL: "http://127.0.0.1:8081/api",
      },
      fetchImpl: fakeFetch,
    });
    const staleRes = await authenticatedFetch(
      `http://127.0.0.1:${staleServer.port}/api/hoodi/v1/validators/${VALID_ADDRESS}`,
    );
    assert.equal(staleRes.status, 502);
    assert.doesNotMatch(await staleRes.text(), /cached-stale/);
  });

  it("proxies head and builder APIs to the internal Compose deposit-backend when MAINNET_BEACON_URL is set", async () => {
    const { dataDir, distDir } = await createTempFixture();

    const backendServer = http.createServer((req, res) => {
      if (req.url === "/api/v1/head") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ slot: "999999" }));
        return;
      }
      if (req.url === `/api/v1/builders/${VALID_ADDRESS}`) {
        // v1.0.0 signals an address with no builders with a bodyless 404.
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(500);
      res.end();
    });
    await new Promise((resolve) => backendServer.listen(0, "127.0.0.1", resolve));
    activeServers.push(backendServer);
    const { port: backendPort } = backendServer.address();

    const started = await bootTestServer({
      dataDir,
      distDir,
      env: {
        MAINNET_BEACON_URL: "http://127.0.0.1:5052,http://127.0.0.1:5053",
        MAINNET_INTERNAL_API_URL: `http://127.0.0.1:${backendPort}/api`,
        // Verify internal Compose backend bypasses POCKETS_HTTPS_GATEWAY
        POCKETS_HTTPS_GATEWAY: "http://127.0.0.1:9999",
      },
    });

    const healthRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/health`,
    );
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.configured, true);
    assert.equal(health.networks.mainnet, true);
    assert.equal(health.backends.mainnet, "compose");
    assert.equal(health.backends.hoodi, "disabled");

    const cfgRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/runtime-config.js`,
    );
    const cfgScript = await cfgRes.text();
    assert.match(cfgScript, /"mainnetEnabled":true/);
    assert.doesNotMatch(cfgScript, /5052|5053/);

    const headRes = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/mainnet/v1/head`,
    );
    assert.equal(headRes.status, 200);
    assert.deepEqual(await headRes.json(), { slot: "999999" });

    const builders = await authenticatedFetch(
      `http://127.0.0.1:${started.port}/api/mainnet/v1/builders/${VALID_ADDRESS}`,
    );
    assert.equal(builders.status, 404);
    assert.equal(builders.headers.get("X-Cache"), "BYPASS");
    assert.equal(await builders.text(), "");
  });

  it("identifies the Compose service to check when its index is unavailable", async () => {
    const logs = [];
    const { port } = await bootTestServer({
      ...(await createTempFixture()),
      env: {
        HOODI_BEACON_URL: "https://beacon.invalid/secret",
        HOODI_INTERNAL_API_URL: "http://deposit-backend-hoodi:8080/api",
      },
      fetchImpl: async () => {
        throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      },
      logError: line => logs.push(line),
    });
    const res = await authenticatedFetch(`http://127.0.0.1:${port}/api/hoodi/v1/head`);
    assert.equal(res.status, 502);
    const { error } = await res.json();
    assert.match(error, /ECONNREFUSED.*deposit-backend-hoodi logs/);
    assert.deepEqual(logs, [error]);
    assert.doesNotMatch(error, /https?:|secret|8080/i);
  });

  it("keeps wrapper startup in sync with the console, filters logs and forwards shutdown", async () => {
    const { root } = await createTempFixture();
    const argsFile = path.join(root, "captured-args.json");
    const mockBin = path.join(root, "mock-deposit-backend.mjs");

    await writeFile(
      mockBin,
      [
        `#!${process.execPath}`,
        'import { writeFileSync } from "node:fs";',
        'console.log("provider https://private.invalid/secret-token failed HTTP 503");',
        'console.error("GET HTTP://node.invalid/secret?token=hidden timed out");',
        'console.error("key", process.env.MAINNET_BEACON_API_KEY);',
        'process.exitCode = Number(process.env.MOCK_EXIT || 0);',
        'if (process.env.MOCK_WAIT) {',
        '  const timeout = setTimeout(() => process.exit(1), 4000);',
        '  process.once("SIGTERM", () => { clearTimeout(timeout); console.log("shutdown complete"); });',
        '  console.log("waiting for signal");',
        '}',
        `writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));`,
      ].join("\n"),
      "utf8",
    );
    await chmod(mockBin, 0o755);

    const runScript = (env, stopWhen) =>
      new Promise((resolve, reject) => {
        const child = spawn("/bin/sh", [RUN_BACKEND_SCRIPT], {
          env: { PATH: process.env.PATH, TMPDIR: root, ...env },
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 5000,
        });
        let output = "";
        child.stdout.on("data", (chunk) => {
          output += chunk.toString("utf8");
          if (stopWhen && output.includes(stopWhen)) {
            stopWhen = undefined;
            child.kill("SIGTERM");
          }
        });
        child.stderr.on("data", (chunk) => {
          output += chunk.toString("utf8");
        });
        child.once("error", reject);
        child.once("close", (code, signal) => resolve({ code, signal, output }));
      });

    const config = {
      NETWORK_NAME: "mainnet",
      DEPOSIT_BACKEND_BIN: mockBin,
      MAINNET_BEACON_URL:
        "HTTP://127.0.0.1:5052, https://BEACON.local:443/secret-token file:///etc/passwd http://127.0.0.1:5052/",
      MAINNET_INTERNAL_API_URL: "http://deposit-backend-mainnet:8080/api",
      VITE_MAINNET_API_URL: "wrong",
      MAINNET_BEACON_API_KEY: "super-secret-api-key",
      DEPOSIT_BACKEND_REFRESH_SLOTS: "8",
    };
    const settings = resolveRuntimeSettings(config);
    assert.equal(settings.useComposeMainnet, true);
    const active = await runScript(config);
    assert.equal(active.code, 0, active.output);
    assert.match(active.output, /starting with 2 beacon endpoint\(s\)/);
    assert.match(active.output, /redacted endpoint.*HTTP 503/);
    assert.match(active.output, /redacted endpoint.*timed out/);
    assert.doesNotMatch(active.output, /secret|hidden|https?:|private\.invalid|node\.invalid/i);

    const captured = JSON.parse(await readFile(argsFile, "utf8"));
    assert.deepEqual(captured, [
      "-host",
      "0.0.0.0",
      "-port",
      "8080",
      "-log-level",
      "info",
      "-beacon-url",
      "http://127.0.0.1:5052",
      "-beacon-url",
      "https://beacon.local/secret-token",
      "-api-key",
      "super-secret-api-key",
      "-refreshInterval",
      "8",
    ]);

    assert.deepEqual(
      captured.flatMap((arg, i) => arg === "-beacon-url" ? [new URL(captured[i + 1]).href] : []),
      settings.mainnetBeaconUrls,
    );

    const stopped = await runScript({ ...config, MOCK_WAIT: "1" }, "waiting for signal");
    assert.equal(stopped.code, 0);
    assert.match(stopped.output, /shutdown complete/);

    const failed = await runScript({
      NETWORK_NAME: "hoodi",
      DEPOSIT_BACKEND_BIN: mockBin,
      HOODI_BEACON_URL: "https://[::1]:5052",
      VITE_HOODI_API_URL: "http://bad:90000",
      MOCK_EXIT: "137",
    });
    assert.equal(failed.code, 137);
    assert.match(failed.output, /SIGKILL.*memory/);
    const hoodiArgs = JSON.parse(await readFile(argsFile, "utf8"));
    assert.deepEqual(hoodiArgs.slice(-2), ["-beacon-url", "https://[::1]:5052"]);

    // Verify idle mode exits cleanly on SIGTERM when unconfigured or overridden
    for (const idleEnv of [
      { NETWORK_NAME: "hoodi", DEPOSIT_BACKEND_BIN: mockBin },
      {
        NETWORK_NAME: "mainnet",
        DEPOSIT_BACKEND_BIN: mockBin,
        MAINNET_BEACON_URL: "http://127.0.0.1:5052",
        VITE_MAINNET_API_URL: "  HTTP://external-backend:8080/api  ",
      },
    ]) {
      const result = await runScript(idleEnv, "idle (");
      assert.equal(result.code, 0);
      assert.match(result.output, /idle \(/);
    }
  });
});

describe("Security regressions", () => {
  it("fails closed without credentials and leaves the health check accessible", async () => {
    const fixture = await createTempFixture();
    for (const password of ["", "1234567", " 1234567 "]) {
      const { port } = await bootTestServer({
        ...fixture,
        env: { CONSOLE_PASSWORD: password },
      });
      const url = "http://127.0.0.1:" + port;
      const health = await fetch(url + "/health");
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { status: "ok" });
      const blocked = await authenticatedFetch(url + "/api/state");
      assert.equal(blocked.status, 503);
      assert.match(await blocked.text(), /at least 8 characters/);
    }
    const { port } = await bootTestServer(fixture);
    const url = "http://127.0.0.1:" + port;
    for (const [route, method] of [
      ["/", "GET"],
      ["/runtime-config.js", "GET"],
      ["/api/state", "GET"],
      ["/api/state", "PUT"],
      ["/api/mainnet/v1/head", "GET"],
      ["/rpc/mainnet", "POST"],
    ]) {
      for (const headers of [{}, { cookie: "staker_session=invalid-token" }]) {
        const res = await fetch(url + route, { method, headers });
        assert.equal(res.status, 401);
        assert.equal(res.headers.get("www-authenticate"), null);
      }
    }

    // Browser HTML navigation redirects to password-only /login screen
    const navRes = await fetch(url + "/dashboard", {
      headers: { accept: "text/html" },
      redirect: "manual",
    });
    assert.equal(navRes.status, 303);
    assert.equal(navRes.headers.get("location"), "/login?next=%2Fdashboard");

    const loginPage = await fetch(url + "/login?next=%2Fdashboard");
    assert.equal(loginPage.status, 200);
    const loginHtml = await loginPage.text();
    assert.match(loginHtml, /name="username"/);
    assert.match(loginHtml, /value="staker"/);
    assert.match(loginHtml, /autocomplete="username"/);
    assert.match(loginHtml, /type="password"/);

    // Reject cross-origin login
    const crossSiteLogin = await fetch(url + "/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Sec-Fetch-Site": "cross-site",
      },
      body: `username=staker&password=${encodeURIComponent(testPassword)}`,
    });
    assert.equal(crossSiteLogin.status, 403);

    // Form login sets HttpOnly cookie and sanitizes open redirects
    const formLogin = await fetch(url + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `username=staker&password=${encodeURIComponent(testPassword)}&next=${encodeURIComponent("//evil.example/phish")}`,
      redirect: "manual",
    });
    assert.equal(formLogin.status, 200);
    assert.equal(formLogin.headers.get("cache-control"), "no-store");
    const html = await formLogin.text();
    assert.match(html, /background:\s*#171717/);
    assert.match(html, /<noscript><p>Enable JavaScript and browser storage to continue\.<\/p><\/noscript>/);
    assert.match(html, /data-next="\/"/);
    const key = html.match(/data-key="([\w-]{43})"/)[1];
    const script = await fetch(url + "/auth/complete.js");
    assert.equal(script.status, 200);
    const scriptBody = await script.text();
    const storage = new Map();
    const { runInNewContext } = await import("node:vm");
    let destination;
    runInNewContext(scriptBody, {
      document: {
        body: { dataset: { key, next: "/dashboard" }, removeAttribute() {} },
      },
      localStorage: { setItem: (name, value) => storage.set(name, value) },
      location: {
        origin: url,
        replace: (target) => {
          destination = target;
        },
      },
      URL,
    });
    assert.equal(storage.get("staker.sessionKey"), key);
    assert.equal(destination, url + "/dashboard");
    const setCookie = formLogin.headers.get("set-cookie") || "";
    assert.match(setCookie, /staker_session_[0-9a-f]{16}=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);

    const credentials = {
      cookie: setCookie.split(";")[0],
      "X-Console-Key": key,
    };
    const res = await fetch(url + "/runtime-config.js", {
      headers: credentials,
    });
    assert.equal(res.status, 200);
    assert.ok(!(await res.text()).includes(testPassword));

    // Logout immediately invalidates the session cookie
    const logoutRes = await fetch(url + "/auth/logout", {
      method: "POST",
      headers: { ...credentials, accept: "application/json" },
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get("set-cookie") || "", /Max-Age=0/);
    const afterLogout = await fetch(url + "/api/state", {
      headers: credentials,
    });
    assert.equal(afterLogout.status, 401);
  });

  it("requires the matching origin key for every privileged route, even with a valid cookie", async () => {
    const { port } = await bootTestServer(await createTempFixture());
    const base = `http://127.0.0.1:${port}`;
    const valid = await login(port);
    const other = await login(port);
    const elsewhere = await bootTestServer(await createTempFixture());
    const separate = await login(elsewhere.port);
    assert.notEqual(valid.cookie.split("=")[0], separate.cookie.split("=")[0]);

    for (const headers of [
      { cookie: valid.cookie },
      { "X-Console-Key": valid["X-Console-Key"] },
      { ...other, cookie: valid.cookie },
    ]) {
      for (const [path, method] of [
        ["/auth/session", "GET"],
        ["/runtime-config.js", "GET"],
        ["/api/state", "GET"],
        ["/api/state", "PUT"],
        ["/api/mainnet/v1/head", "GET"],
        ["/rpc/mainnet", "POST"],
        ["/auth/logout", "POST"],
      ]) {
        assert.equal(
          (await fetch(base + path, { method, headers })).status,
          401,
          path,
        );
      }
      assert.deepEqual(
        await (await fetch(base + "/health", { headers })).json(),
        { status: "ok" },
      );
    }
    const session = await fetch(base + "/auth/session", { headers: valid });
    assert.equal(session.status, 200);
    assert.equal(session.headers.get("cache-control"), "no-store");
    const { remainingMs, config } = await session.json();
    assert.ok(remainingMs > 0 && remainingMs <= 12 * 60 * 60 * 1000);
    assert.equal(config.mainnetEnabled, false);
    assert.equal(
      (
        await fetch(base + "/login", {
          headers: { cookie: valid.cookie },
          redirect: "manual",
        })
      ).status,
      200,
    );
  });

  it("rotates the cookie and origin key on a new login from the same browser", async () => {
    const { port } = await bootTestServer(await createTempFixture());
    const base = `http://127.0.0.1:${port}`;
    const previous = await login(port);
    const response = await fetch(base + "/auth/login", {
      method: "POST",
      headers: {
        cookie: previous.cookie,
        "Content-Type": "application/json",
        "X-Forwarded-Proto": "https",
      },
      body: JSON.stringify({ password: testPassword }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie"), /; Secure/);
    assert.notEqual((await response.json()).key, previous["X-Console-Key"]);
    assert.equal(
      (await fetch(base + "/auth/session", { headers: previous })).status,
      401,
    );
  });

  it("accepts exactly eight characters, rejects wrong passwords, and rate-limits brute force", async () => {
    const password = "abcdefgh";
    const { port } = await bootTestServer({
      ...(await createTempFixture()),
      env: { CONSOLE_PASSWORD: password },
    });
    const base = `http://127.0.0.1:${port}`;
    assert.equal((await fetch(base + "/api/state")).status, 401);

    const badLogin = await fetch(base + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    assert.equal(badLogin.status, 401);

    const headers = await login(port, password);
    assert.ok(headers.cookie.startsWith("staker_session_"));
    const res = await fetch(base + "/api/state", { headers });
    assert.equal(res.status, 200);

    // Trigger rate limit after 10 failed login attempts
    for (let i = 0; i < 10; i += 1) {
      const fail = await fetch(base + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "nope-nope" }),
      });
      assert.equal(fail.status, 401);
    }
    const limited = await fetch(base + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    assert.equal(limited.status, 429);
  });

  it("redacts endpoint URLs from error logs", () => {
    const output = redactEndpoints(
      "failed https://example.invalid/secret-token and http://127.0.0.1:5052/eth",
    );
    assert.equal(
      output,
      "failed [redacted endpoint] and [redacted endpoint]",
    );
    assert.doesNotMatch(output, /secret-token|5052/);
  });

  it("allows transaction lookup while rejecting ambiguous RPC fields", () => {
    assert.ok(
      validateJsonRpcPayload({ method: "eth_getTransactionByHash" }).ok,
    );
    assert.ok(
      !validateJsonRpcPayload({ method: "eth_call", Method: "eth_blockNumber" })
        .ok,
    );
  });

  it("does not use memory or disk for fresh registry checks, including during outages", async () => {
    let calls = 0;
    const { port } = await bootTestServer({
      ...(await createTempFixture()),
      env: { MAINNET_API_URL: "http://localhost:9000" },
      fetchImpl: async (target, options) => {
        assert.equal(options.headers.authorization, undefined);
        assert.ok(!target.includes("?"));
        if (calls > 0)
          assert.equal(options.headers["Cache-Control"], "no-cache");
        calls++;
        return calls === 1
          ? Response.json({ index: 1 })
          : new Response(null, { status: calls === 2 ? 404 : 503 });
      },
    });
    const url = `http://127.0.0.1:${port}/api/mainnet/v1/validator/${VALID_PUBKEY}`;
    assert.equal((await authenticatedFetch(url)).status, 200);
    const fresh = await authenticatedFetch(url + "?fresh=1");
    assert.equal(fresh.status, 404);
    assert.equal(fresh.headers.get("x-cache"), "BYPASS");
    assert.equal(await fresh.text(), "");
    assert.equal((await authenticatedFetch(url + "?fresh=1")).status, 502);
    assert.equal(calls, 3);
  });

  it("stops consuming oversized upstream responses for both proxies", async () => {
    let cancelled = 0;
    const { port } = await bootTestServer({
      ...(await createTempFixture()),
      env: {
        MAINNET_API_URL: "http://localhost:9000",
        MAINNET_RPC_URL: "http://localhost:9001",
      },
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(4 * 1024 * 1024 + 1));
            },
            cancel() {
              cancelled++;
            },
          }),
        ),
    });
    const url = "http://127.0.0.1:" + port;
    assert.equal(
      (await authenticatedFetch(url + "/api/mainnet/v1/head")).status,
      502,
    );
    assert.equal(
      (
        await authenticatedFetch(url + "/rpc/mainnet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ method: "eth_chainId" }),
        })
      ).status,
      502,
    );
    assert.equal(cancelled, 2);
  });

  it("evicts old disk entries even with concurrent writes", async () => {
    const { dataDir } = await createTempFixture();
    const cache = createCache({ dataDir, maxDiskEntries: 2 });
    await Promise.all(
      ["a", "b", "c", "d"].map((k) =>
        cache.set(k, { status: 200, body: "[]" }),
      ),
    );
    assert.equal((await readdir(cache.cacheDir)).length, 2);
  });
});
