import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { parseBeaconUrls } from "./depositBackend.js";
import {
  buildUpstreamApiUrl,
  matchAllowedApiRoute,
  resolveRuntimeSettings,
  startServer,
  validateJsonRpcPayload,
} from "./index.js";

const VALID_ADDRESS = "0xd8da6bf26964af9d7eed9e03e53415d37aa9604a";
const VALID_PUBKEY = `0x${"ab".repeat(48)}`;

const activeServers = [];
const tempDirs = [];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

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
  });
  activeServers.push(started.server);
  return started;
}

afterEach(async () => {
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

  it("parses Beacon URLs and prefers explicit API URL overrides over bundled deposit-backend", () => {
    assert.deepEqual(
      parseBeaconUrls(
        "http://127.0.0.1:5052, https://beacon.local:5052 file:///etc/passwd not-a-url http://127.0.0.1:5052",
      ),
      ["http://127.0.0.1:5052/", "https://beacon.local:5052/"],
    );

    const bundled = resolveRuntimeSettings({
      MAINNET_BEACON_URL: "http://127.0.0.1:5052",
      MAINNET_DEPOSIT_BACKEND_PORT: "19081",
    });
    assert.equal(bundled.useBundledMainnet, true);
    assert.equal(bundled.mainnetEnabled, true);
    assert.equal(bundled.mainnetApiUrl, "http://127.0.0.1:19081/api");

    const overridden = resolveRuntimeSettings({
      MAINNET_BEACON_URL: "http://127.0.0.1:5052",
      VITE_MAINNET_API_URL: "http://127.0.0.1:9000/api",
    });
    assert.equal(overridden.useBundledMainnet, false);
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
    assert.ok(matchAllowedApiRoute(`/v1/validators/${VALID_ADDRESS}`));
    assert.ok(matchAllowedApiRoute(`/v1/validator/${VALID_PUBKEY}`));
    assert.ok(matchAllowedApiRoute(`/v1/builders/${VALID_ADDRESS}`));
    assert.ok(matchAllowedApiRoute(`/v1/builder/${VALID_PUBKEY}`));
    assert.equal(matchAllowedApiRoute("/v1/admin/secret"), null);
    assert.equal(matchAllowedApiRoute("/v1/validators/not-an-address"), null);
    assert.equal(matchAllowedApiRoute("/v1/head/../secret"), null);
  });

  it("allowlists only safe Ethereum JSON-RPC methods and rejects admin methods", () => {
    assert.equal(
      validateJsonRpcPayload({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [] }).ok,
      true,
    );
    assert.equal(
      validateJsonRpcPayload([
        { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
        { jsonrpc: "2.0", id: 2, method: "eth_getBalance", params: [VALID_ADDRESS, "latest"] },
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

    const res = await fetch(`http://127.0.0.1:${port}/health`);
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

    const headRes = await fetch(`http://127.0.0.1:${port}/health`, {
      method: "HEAD",
    });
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
      },
    });

    const res = await fetch(`http://127.0.0.1:${port}/runtime-config.js`);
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

    const assetRes = await fetch(`http://127.0.0.1:${port}/assets/main.hash.js`);
    assert.equal(assetRes.status, 200);
    assert.match(assetRes.headers.get("cache-control") || "", /immutable/);
    assert.equal(await assetRes.text(), "console.log('ok');");

    const spaRes = await fetch(`http://127.0.0.1:${port}/dashboard`);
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

    const initialRes = await fetch(`http://127.0.0.1:${first.port}/api/state`);
    assert.equal(initialRes.status, 200);
    assert.equal((await initialRes.json()).offlineAddress, null);

    // Reject cross-site write
    const csrfRes = await fetch(`http://127.0.0.1:${first.port}/api/state`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ offlineAddress: VALID_ADDRESS }),
    });
    assert.equal(csrfRes.status, 403);

    // Reject invalid address
    const badAddrRes = await fetch(`http://127.0.0.1:${first.port}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offlineAddress: "not-an-eth-address" }),
    });
    assert.equal(badAddrRes.status, 400);

    // Reject wrong content type
    const badTypeRes = await fetch(`http://127.0.0.1:${first.port}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "text/plain" },
      body: "hello",
    });
    assert.equal(badTypeRes.status, 415);

    // Valid write persists to DATA_DIR/state.json
    const saveRes = await fetch(`http://127.0.0.1:${first.port}/api/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offlineAddress: VALID_ADDRESS }),
    });
    assert.equal(saveRes.status, 200);
    const saved = await saveRes.json();
    assert.equal(saved.offlineAddress, VALID_ADDRESS);

    const diskRaw = await readFile(path.join(dataDir, "state.json"), "utf8");
    assert.equal(JSON.parse(diskRaw).offlineAddress, VALID_ADDRESS);

    // Restart server against the same DATA_DIR and verify persistence
    const second = await bootTestServer({ dataDir, distDir, env: {} });
    const reloadRes = await fetch(`http://127.0.0.1:${second.port}/api/state`);
    assert.equal(reloadRes.status, 200);
    assert.equal((await reloadRes.json()).offlineAddress, VALID_ADDRESS);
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
    const getRes = await fetch(`http://127.0.0.1:${started.port}/rpc/mainnet`);
    assert.equal(getRes.status, 405);

    // Reject cross-site POST
    const csrfRes = await fetch(`http://127.0.0.1:${started.port}/rpc/mainnet`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    });
    assert.equal(csrfRes.status, 403);

    // Reject unconfigured network
    const hoodiRes = await fetch(`http://127.0.0.1:${started.port}/rpc/hoodi`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    });
    assert.equal(hoodiRes.status, 503);

    // Reject disallowed admin method
    const adminRes = await fetch(`http://127.0.0.1:${started.port}/rpc/mainnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "admin_peers", params: [] }),
    });
    assert.equal(adminRes.status, 403);
    assert.equal(rpcCalls.length, 0);

    // Forward allowed method
    const okRes = await fetch(`http://127.0.0.1:${started.port}/rpc/mainnet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { jsonrpc: "2.0", id: 1, result: "0x1" });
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
    const res1 = await fetch(`http://127.0.0.1:${started.port}/api/hoodi/v1/head`);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get("x-cache"), "MISS");
    assert.deepEqual(await res1.json(), { slot: "123456" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:8081/api/v1/head");
    assert.equal(calls[0].init.redirect, "error");

    // Second call -> HIT from cache (no upstream fetch)
    const res2 = await fetch(`http://127.0.0.1:${started.port}/api/hoodi/v1/head`);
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
    const res3 = await fetch(
      `http://127.0.0.1:${restarted.port}/api/hoodi/v1/head`,
    );
    assert.equal(res3.status, 200);
    assert.equal(res3.headers.get("x-cache"), "HIT");
    assert.equal(calls.length, 1);

    // Unconfigured mainnet returns 503
    const mainnetRes = await fetch(
      `http://127.0.0.1:${started.port}/api/mainnet/v1/head`,
    );
    assert.equal(mainnetRes.status, 503);

    // Disallowed route returns 404
    const unknownRes = await fetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/unknown`,
    );
    assert.equal(unknownRes.status, 404);

    // Non-GET/HEAD method returns 405
    const postRes = await fetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/head`,
      { method: "POST" },
    );
    assert.equal(postRes.status, 405);

    // Verify 502 when upstream fails with no prior cache entry
    shouldFail = true;
    const coldFailRes = await fetch(
      `http://127.0.0.1:${started.port}/api/hoodi/v1/validators/${VALID_ADDRESS}`,
    );
    assert.equal(coldFailRes.status, 502);

    // Verify stale fallback when an expired cache entry exists on disk and upstream fails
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
    const staleRes = await fetch(
      `http://127.0.0.1:${staleServer.port}/api/hoodi/v1/validators/${VALID_ADDRESS}`,
    );
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.headers.get("x-cache"), "STALE");
    assert.deepEqual(await staleRes.json(), [{ validator: "cached-stale" }]);
  });

  it("spawns and proxies to bundled deposit-backend when MAINNET_BEACON_URL is set", async () => {
    const { root, dataDir, distDir } = await createTempFixture();
    const backendPort = await getFreePort();
    const mockBin = path.join(root, "mock-deposit-backend.mjs");

    await writeFile(
      mockBin,
      [
        `#!${process.execPath}`,
        'import http from "node:http";',
        "const args = process.argv.slice(2);",
        'let host = "127.0.0.1";',
        "let port = 8080;",
        "const beaconUrls = [];",
        "for (let i = 0; i < args.length; i += 1) {",
        '  if (args[i] === "-host") host = args[++i];',
        '  else if (args[i] === "-port") port = Number(args[++i]);',
        '  else if (args[i] === "-beacon-url") beaconUrls.push(args[++i]);',
        "}",
        "const server = http.createServer((req, res) => {",
        '  if (req.url === "/api/v1/head") {',
        '    res.writeHead(200, { "Content-Type": "application/json" });',
        '    res.end(JSON.stringify({ slot: "999999", beaconUrls }));',
        "    return;",
        "  }",
        "  res.writeHead(404);",
        "  res.end();",
        "});",
        "server.listen(port, host);",
        'process.on("SIGTERM", () => server.close(() => process.exit(0)));',
      ].join("\n"),
      "utf8",
    );
    await chmod(mockBin, 0o755);

    const started = await bootTestServer({
      dataDir,
      distDir,
      env: {
        MAINNET_BEACON_URL: "http://127.0.0.1:5052,http://127.0.0.1:5053",
        MAINNET_DEPOSIT_BACKEND_PORT: String(backendPort),
        DEPOSIT_BACKEND_BIN: mockBin,
        // Verify loopback bundled backend bypasses POCKETS_HTTPS_GATEWAY
        POCKETS_HTTPS_GATEWAY: "http://127.0.0.1:9999",
      },
    });

    const healthRes = await fetch(`http://127.0.0.1:${started.port}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.configured, true);
    assert.equal(health.networks.mainnet, true);
    assert.equal(health.bundledBackends.mainnet, "running");

    const cfgRes = await fetch(
      `http://127.0.0.1:${started.port}/runtime-config.js`,
    );
    const cfgScript = await cfgRes.text();
    assert.match(cfgScript, /"mainnetEnabled":true/);
    assert.doesNotMatch(cfgScript, /5052|5053/);

    // Wait briefly for the spawned mock binary to bind its port
    let headRes;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      headRes = await fetch(
        `http://127.0.0.1:${started.port}/api/mainnet/v1/head`,
      );
      if (headRes.status === 200) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(headRes.status, 200);
    assert.deepEqual(await headRes.json(), {
      slot: "999999",
      beaconUrls: ["http://127.0.0.1:5052/", "http://127.0.0.1:5053/"],
    });

    await started.depositBackendManager.stop();
    assert.equal(started.depositBackendManager.getStatus().mainnet, "stopped");
  });
});
