import { accessSync, constants as fsConstants, mkdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createSessionAuth,
  MAX_LOGIN_BODY_BYTES,
  MIN_PASSWORD_LENGTH,
  renderLoginPage,
  renderLoginSuccess,
  sanitizeNextPath,
} from "./auth.js";
import { createCache } from "./cache.js";
import { createStateStore } from "./state.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, "..", "dist");

const MAX_STATE_BODY_BYTES = 4 * 1024;
const MAX_RPC_BODY_BYTES = 1024 * 1024;
const MAX_RPC_BATCH_SIZE = 50;
const MAX_UPSTREAM_BODY_BYTES = 4 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;
const RPC_TIMEOUT_MS = 30_000;

const LOCAL_ONLY_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*",
  "frame-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'wasm-unsafe-eval' moz-extension: chrome-extension:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

const MIME_TYPES = Object.freeze({
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
});

// Strict allowlist of read-only deposit-backend API endpoints used by Staker Console.
const ALLOWED_API_ROUTES = [
  { pattern: /^\/v1\/head$/, ttlMs: 15_000 },
  { pattern: /^\/v1\/fork\/head$/, ttlMs: 60_000 },
  { pattern: /^\/v1\/validators\/0x[0-9a-fA-F]{40}$/, ttlMs: 20_000 },
  { pattern: /^\/v1\/validator\/0x[0-9a-fA-F]{96}$/, ttlMs: 60_000 },
  { pattern: /^\/v1\/builders\/0x[0-9a-fA-F]{40}$/, ttlMs: 20_000 },
  { pattern: /^\/v1\/builder\/0x[0-9a-fA-F]{96}$/, ttlMs: 60_000 },
];

// Strict allowlist of Ethereum execution JSON-RPC methods used by Staker Console.
// Administrative/node-control methods (admin_*, debug_*, personal_*, eth_accounts, etc.) are rejected.
export const ALLOWED_RPC_METHODS = new Set([
  "eth_blockNumber",
  "eth_call",
  "eth_chainId",
  "eth_estimateGas",
  "eth_feeHistory",
  "eth_gasPrice",
  "eth_getBalance",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_getLogs",
  "eth_getStorageAt",
  "eth_getTransactionByHash",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas",
  "eth_sendRawTransaction",
  "net_version",
]);

function cleanEnvValue(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

function normalizeHttpUrl(raw) {
  const trimmed = cleanEnvValue(raw);
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

function publicAppUrl(raw) {
  const url = normalizeHttpUrl(raw);
  if (!url) return "";
  const { username, password, search, hash } = new URL(url);
  return username || password || search || hash ? "" : url;
}

export function redactEndpoints(text) {
  return text.replace(/https?:\/\/[^\s"]+/gi, "[redacted endpoint]");
}

// Match the companion wrapper's explicit HTTP(S) syntax. new URL alone
// also accepts shorthand like "http:node" or silently escapes spaces.
function normalizeBackendUrl(raw) {
  const value = cleanEnvValue(raw);
  if (!/^https?:\/\/[^/?#\s]+(?:[/?#]\S*)?$/i.test(value)) return "";
  return normalizeHttpUrl(value);
}

export function parseBeaconUrls(raw) {
  if (typeof raw !== "string") return [];
  const urls = raw.split(/[\s,]+/).map(normalizeBackendUrl).filter(Boolean);
  return [...new Set(urls)];
}

export function resolveRuntimeSettings(env = process.env) {
  const explicitHoodiApiUrl =
    normalizeBackendUrl(env.VITE_HOODI_API_URL) || normalizeBackendUrl(env.HOODI_API_URL);
  const explicitMainnetApiUrl =
    normalizeBackendUrl(env.VITE_MAINNET_API_URL) || normalizeBackendUrl(env.MAINNET_API_URL);
  const hoodiInternalApiUrl = normalizeHttpUrl(env.HOODI_INTERNAL_API_URL);
  const mainnetInternalApiUrl = normalizeHttpUrl(env.MAINNET_INTERNAL_API_URL);
  const hoodiBeaconUrls = parseBeaconUrls(env.HOODI_BEACON_URL || env.VITE_HOODI_BEACON_URL);
  const mainnetBeaconUrls = parseBeaconUrls(env.MAINNET_BEACON_URL || env.VITE_MAINNET_BEACON_URL);
  const hoodiRpcUrl =
    normalizeHttpUrl(env.HOODI_RPC_URL) || normalizeHttpUrl(env.VITE_HOODI_RPC_URL);
  const mainnetRpcUrl =
    normalizeHttpUrl(env.MAINNET_RPC_URL) || normalizeHttpUrl(env.VITE_MAINNET_RPC_URL);
  const hoodiAppUrl = publicAppUrl(env.VITE_HOODI_APP_URL);
  const mainnetAppUrl = publicAppUrl(env.VITE_MAINNET_APP_URL);

  const useComposeHoodi =
    !explicitHoodiApiUrl && hoodiBeaconUrls.length > 0 && Boolean(hoodiInternalApiUrl);
  const useComposeMainnet =
    !explicitMainnetApiUrl && mainnetBeaconUrls.length > 0 && Boolean(mainnetInternalApiUrl);

  const hoodiApiUrl = explicitHoodiApiUrl || (useComposeHoodi ? hoodiInternalApiUrl : "");
  const mainnetApiUrl = explicitMainnetApiUrl || (useComposeMainnet ? mainnetInternalApiUrl : "");

  return {
    hoodiApiUrl,
    mainnetApiUrl,
    hoodiBeaconUrls,
    mainnetBeaconUrls,
    useComposeHoodi,
    useComposeMainnet,
    hoodiRpcUrl,
    mainnetRpcUrl,
    hoodiAppUrl,
    mainnetAppUrl,
    hoodiEnabled: Boolean(hoodiApiUrl || hoodiAppUrl),
    mainnetEnabled: Boolean(mainnetApiUrl || mainnetAppUrl),
    hoodiRpcEnabled: Boolean(hoodiRpcUrl),
    mainnetRpcEnabled: Boolean(mainnetRpcUrl),
  };
}

export function buildUpstreamApiUrl(baseUrl, apiSubpath) {
  const parsed = new URL(baseUrl);
  const basePath = parsed.pathname.replace(/\/+$/, "");
  const prefix = basePath === "" ? "/api" : basePath;
  parsed.pathname = `${prefix}${apiSubpath}`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

export function matchAllowedApiRoute(subpath) {
  for (const route of ALLOWED_API_ROUTES) {
    if (route.pattern.test(subpath)) {
      return route;
    }
  }
  return null;
}

// Only allow the bounded ExecutionSuccess / ExecutionFailure lookup used by
// waitForSafeExecution. The runtime image has no frontend dependencies.
const SAFE_EXECUTION_TOPICS = [
  "0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e",
  "0x23428b18acfb3ea64b08dc0c1d296ea9c09702c09083ca5272e64d115b687d23",
];

function isSafeLogQuery(params) {
  if (!Array.isArray(params) || params.length !== 1) return false;
  const filter = params[0];
  if (!filter || typeof filter !== "object" || Object.keys(filter).length !== 4) return false;
  const { address, fromBlock, toBlock, topics } = filter;
  const block = /^0x[0-9a-f]{1,16}$/i;
  if (
    typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address) ||
    typeof fromBlock !== "string" || !block.test(fromBlock) ||
    typeof toBlock !== "string" || !block.test(toBlock) ||
    !Array.isArray(topics) || topics.length !== 1 ||
    !Array.isArray(topics[0]) || topics[0].length !== 2 ||
    !SAFE_EXECUTION_TOPICS.every((topic, i) => topics[0][i] === topic)
  ) return false;
  const span = BigInt(toBlock) - BigInt(fromBlock);
  return span >= 0n && span < 500n;
}

export function validateJsonRpcPayload(payload) {
  const items = Array.isArray(payload) ? payload : [payload];
  if (items.length === 0 || items.length > MAX_RPC_BATCH_SIZE) {
    return {
      ok: false,
      statusCode: 400,
      error: `JSON-RPC batch must contain between 1 and ${MAX_RPC_BATCH_SIZE} requests`,
    };
  }

  for (const item of items) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).some((key) => !["method", "params", "id", "jsonrpc"].includes(key))
    ) {
      return {
        ok: false,
        statusCode: 400,
        error: "Each JSON-RPC request must be an object",
      };
    }
    if (typeof item.method !== "string" || item.method.length === 0) {
      return {
        ok: false,
        statusCode: 400,
        error: "JSON-RPC request missing valid method",
      };
    }
    if (
      !ALLOWED_RPC_METHODS.has(item.method) ||
      (item.method === "eth_getLogs" && !isSafeLogQuery(item.params))
    ) {
      return {
        ok: false,
        statusCode: 403,
        error: `JSON-RPC method not allowed: ${item.method}`,
      };
    }
  }

  return { ok: true };
}

function defaultHeaders(extra = {}) {
  return {
    "Content-Security-Policy": LOCAL_ONLY_CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    ...extra,
  };
}

function sendJson(res, statusCode, payload, extraHeaders = {}, headOnly = false) {
  const body = JSON.stringify(payload);
  res.writeHead(
    statusCode,
    defaultHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  );
  res.end(headOnly ? undefined : body);
}

function sendText(
  res,
  statusCode,
  text,
  contentType = "text/plain; charset=utf-8",
  extraHeaders = {},
  headOnly = false,
) {
  res.writeHead(
    statusCode,
    defaultHeaders({
      "Content-Type": contentType,
      "Content-Length": Buffer.byteLength(text),
      ...extraHeaders,
    }),
  );
  res.end(headOnly ? undefined : text);
}

function sendRedirect(res, location, extraHeaders = {}, headOnly = false) {
  res.writeHead(
    303,
    defaultHeaders({
      Location: location,
      "Content-Length": 0,
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  );
  res.end();
}

function isBrowserHtmlNavigation(req, pathname) {
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") return false;
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/rpc" ||
    pathname.startsWith("/rpc/") ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/assets/") ||
    pathname === "/runtime-config.js" ||
    pathname === "/health"
  ) {
    return false;
  }
  const accept = String(req.headers.accept || "").toLowerCase();
  return accept.includes("text/html");
}

async function readLoginBody(req) {
  const contentType = String(req.headers["content-type"] || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  const isJson = contentType === "application/json";
  const isForm = contentType === "application/x-www-form-urlencoded";
  if (!isJson && !isForm) {
    const err = new Error(
      "Content-Type must be application/x-www-form-urlencoded or application/json",
    );
    err.statusCode = 415;
    throw err;
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_LOGIN_BODY_BYTES) {
      const err = new Error("Request body too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  if (isJson) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const err = new Error("Invalid JSON body");
      err.statusCode = 400;
      throw err;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      const err = new Error("JSON body must be an object");
      err.statusCode = 400;
      throw err;
    }
    return {
      password: typeof parsed.password === "string" ? parsed.password : "",
      next: typeof parsed.next === "string" ? parsed.next : "/",
      isJson: true,
    };
  }

  const params = new URLSearchParams(raw);
  return {
    password: params.get("password") ?? "",
    next: params.get("next") ?? "/",
    isJson: false,
  };
}

// Never interpolate request URLs, raw fetch errors, headers or response bodies
// into diagnostics. They can contain credentials, wallet IDs or signed payloads.
class UpstreamError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function failureReason(err) {
  if (err instanceof UpstreamError) return err.message;
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "Request timed out";
  const code = err?.cause?.code || err?.code;
  const reasons = {
    ECONNREFUSED: "Connection refused",
    ECONNRESET: "Connection reset",
    ENOTFOUND: "Host not found",
    EAI_AGAIN: "DNS temporarily unavailable",
    EHOSTUNREACH: "Host unreachable",
    ENETUNREACH: "Network unreachable",
    ETIMEDOUT: "Connection timed out",
    UND_ERR_CONNECT_TIMEOUT: "Connection timed out",
    UND_ERR_SOCKET: "Connection closed",
    CERT_HAS_EXPIRED: "TLS certificate expired",
    DEPTH_ZERO_SELF_SIGNED_CERT: "Self-signed TLS certificate",
  };
  if (Object.hasOwn(reasons, code)) return `${reasons[code]} (${code})`;
  return "Upstream request failed";
}

function httpReason(status) {
  return `HTTP ${status} ${http.STATUS_CODES[status] || "Unexpected response"}`;
}

async function readUpstream(response) {
  const chunks = [];
  let size = 0;
  if (!response.body) return Buffer.alloc(0);
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_UPSTREAM_BODY_BYTES) throw new UpstreamError("Response exceeds the 4 MiB limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function isSameOriginWrite(req) {
  const secFetchSite = req.headers["sec-fetch-site"];
  if (
    typeof secFetchSite === "string" &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return false;
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin === "string" && origin.length > 0 && typeof host === "string") {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

async function readJsonBody(req, maxBytes, { allowArray = false } = {}) {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (contentType.split(";")[0].trim() !== "application/json") {
    const err = new Error("Content-Type must be application/json");
    err.statusCode = 415;
    throw err;
  }

  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("Request body too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    const parsed = JSON.parse(raw);
    const isValidContainer = allowArray
      ? Boolean(parsed && typeof parsed === "object")
      : Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
    if (!isValidContainer) {
      const err = new Error(
        allowArray ? "JSON body must be an object or array" : "JSON body must be an object",
      );
      err.statusCode = 400;
      throw err;
    }
    return { parsed };
  } catch (err) {
    if (err.statusCode) throw err;
    const parseErr = new Error("Invalid JSON body");
    parseErr.statusCode = 400;
    throw parseErr;
  }
}

async function fetchUpstream(endpoint, { gatewayUrl, fetchImpl, fresh }) {
  const gateway = cleanEnvValue(gatewayUrl);
  let targetUrl;

  if (gateway) {
    const parsedEndpoint = new URL(endpoint);
    if (parsedEndpoint.protocol !== "https:") {
      throw new UpstreamError("Preview HTTPS gateway only allows HTTPS endpoints");
    }
    const gw = new URL("/fetch", gateway);
    gw.searchParams.set("url", endpoint);
    targetUrl = gw.toString();
  } else {
    targetUrl = endpoint;
  }

  const response = await fetchImpl(targetUrl, {
    method: "GET",
    headers: {
      ...(fresh && { "Cache-Control": "no-cache" }),
      Accept: "application/json",
      "User-Agent": "staker-console-pocket/1.0",
    },
    redirect: "error",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  const buffer = await readUpstream(response);

  const body = buffer.toString("utf8");
  const contentType = "application/json; charset=utf-8";

  if (response.status !== 200 && !(response.status === 404 && body === "")) {
    throw new UpstreamError(httpReason(response.status), response.status);
  }

  if (response.status === 200) {
    try {
      JSON.parse(body);
    } catch {
      throw new UpstreamError("HTTP 200 with invalid JSON");
    }
  }
  return {
    status: response.status,
    contentType,
    body,
    cacheable: response.status === 200,
  };
}

async function forwardJsonRpc(rpcUrl, rawBody, { fetchImpl, logError }) {
  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "staker-console-pocket/1.0",
    },
    body: rawBody,
    redirect: "error",
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });

  let buffer = await readUpstream(response);
  const httpFailure = !response.ok && new UpstreamError(httpReason(response.status), response.status);
  let payload;
  try {
    payload = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw httpFailure || new UpstreamError("Invalid JSON from execution RPC");
  }
  let failed = false;
  for (const item of Array.isArray(payload) ? payload : [payload]) {
    if (item?.error) {
      const code = Number.isInteger(item.error.code) ? item.error.code : "unknown";
      logError(`${httpReason(response.status)}, JSON-RPC error ${code}`);
      failed = true;
    }
  }
  if (!failed && httpFailure) throw httpFailure;
  if (failed) {
    // Preserve RPC error codes and revert data for viem, stripping URLs.
    buffer = Buffer.from(JSON.stringify(payload, (key, value) =>
      typeof value === "string" ? redactEndpoints(value) : value));
  }

  const contentType = "application/json; charset=utf-8";

  return {
    status: response.status,
    contentType,
    body: buffer,
  };
}

function publicConfig(settings) {
  return {
    hoodiEnabled: settings.hoodiEnabled,
    mainnetEnabled: settings.mainnetEnabled,
    hoodiRpcEnabled: settings.hoodiRpcEnabled,
    mainnetRpcEnabled: settings.mainnetRpcEnabled,
    hoodiAppUrl: settings.hoodiAppUrl,
    mainnetAppUrl: settings.mainnetAppUrl,
  };
}

function serializeRuntimeConfigScript(settings) {
  const safeJson = JSON.stringify(publicConfig(settings)).replace(/</g, "\\u003c");
  return `window.__STAKER_CONSOLE_CONFIG__ = Object.freeze(${safeJson});\n`;
}

function resolveStaticPath(distDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes("\0") || decoded.includes("\\") || decoded.split("/").includes("..")) {
    return null;
  }

  const normalized = path.posix.normalize(decoded);
  if (normalized.startsWith("..") || normalized.includes("/../")) {
    return null;
  }

  const rel = normalized.replace(/^\/+/, "");
  const resolved = path.resolve(distDir, rel);
  const distPrefix = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;

  if (resolved !== distDir && !resolved.startsWith(distPrefix)) {
    return null;
  }
  return resolved;
}

async function serveFile(res, filePath, { cacheControl, headOnly }) {
  const data = await readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  res.writeHead(
    200,
    defaultHeaders({
      "Content-Type": contentType,
      "Content-Length": data.length,
      "Cache-Control": cacheControl,
    }),
  );
  res.end(headOnly ? undefined : data);
}

export function createAppServer(options = {}) {
  const env = options.env || process.env;
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const dataDir = path.resolve(options.dataDir || env.DATA_DIR || "/data");
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const logError = options.logError || console.error;

  mkdirSync(dataDir, { recursive: true });
  mkdirSync(path.join(dataDir, "cache"), { recursive: true });

  const auth = createSessionAuth(env.CONSOLE_PASSWORD);
  let pending = 0;
  const cache = createCache({ dataDir });
  const stateStore = createStateStore({ dataDir });
  const settings = resolveRuntimeSettings(env);

  function upstreamFailure(res, err, service, headOnly, hint = "") {
    const status = err instanceof UpstreamError && err.status >= 400 && err.status < 500
      ? err.status : 502;
    const error = [`${service} — ${failureReason(err)}`, hint].filter(Boolean).join(". ");
    logError(error);
    sendJson(res, status, { error }, {}, headOnly);
  }

  function checkDataDirWritable() {
    try {
      accessSync(dataDir, fsConstants.R_OK | fsConstants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method || "GET";
    const headOnly = method === "HEAD";

    const rawPath = (req.url || "/").split("?")[0];
    if (
      /(?:^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:\/|$)/i.test(rawPath) ||
      /%00|%5c|\\/i.test(rawPath)
    ) {
      sendText(res, 400, "Bad Request", "text/plain; charset=utf-8", {}, headOnly);
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    } catch {
      sendJson(res, 400, { error: "Malformed request URL" }, {}, headOnly);
      return;
    }

    const { pathname } = parsedUrl;
    let counted = false;

    try {
      // 1. Health endpoint
      if (pathname === "/health") {
        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" }, headOnly);
          return;
        }
        const dataWritable = checkDataDirWritable();
        sendJson(
          res,
          dataWritable ? 200 : 503,
          {
            status: dataWritable ? "ok" : "degraded",
            ...(auth?.verifyRequest(req) && {
              service: "staker-console",
              dataDirWritable: dataWritable,
              networks: {
                hoodi: settings.hoodiEnabled,
                mainnet: settings.mainnetEnabled,
              },
              rpc: {
                hoodi: settings.hoodiRpcEnabled,
                mainnet: settings.mainnetRpcEnabled,
              },
              backends: {
                hoodi: settings.useComposeHoodi
                  ? "compose"
                  : settings.hoodiApiUrl
                    ? "external"
                    : "disabled",
                mainnet: settings.useComposeMainnet
                  ? "compose"
                  : settings.mainnetApiUrl
                    ? "external"
                    : "disabled",
              },
              configured: Boolean(settings.hoodiEnabled || settings.mainnetEnabled),
            }),
          },
          {},
          headOnly,
        );
        return;
      }

      if (!auth) {
        sendText(
          res,
          503,
          `Set CONSOLE_PASSWORD to a strong password of at least ${MIN_PASSWORD_LENGTH} characters, then restart.`,
          undefined,
          { "Cache-Control": "no-store" },
          headOnly,
        );
        return;
      }

      // 1b. Password-only login page and session auth endpoints
      if (pathname === "/login") {
        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" }, headOnly);
          return;
        }
        const nextPath = sanitizeNextPath(parsedUrl.searchParams.get("next") || "/");
        const html = renderLoginPage({
          error: parsedUrl.searchParams.get("error") || "",
          nextPath,
        });
        sendText(
          res,
          200,
          html,
          "text/html; charset=utf-8",
          { "Cache-Control": "no-store" },
          headOnly,
        );
        return;
      }

      if (pathname === "/auth/complete.js" && (method === "GET" || headOnly)) {
        await serveFile(res, path.join(__dirname, "complete.js"), {
          cacheControl: "no-store",
          headOnly,
        });
        return;
      }

      if (pathname === "/auth/login") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "POST" }, headOnly);
          return;
        }
        if (!isSameOriginWrite(req)) {
          sendJson(res, 403, { error: "Cross-origin login rejected" });
          return;
        }
        const { password, next, isJson } = await readLoginBody(req);
        const safeNext = sanitizeNextPath(next);
        const nextQuery = safeNext !== "/" ? `&next=${encodeURIComponent(safeNext)}` : "";

        if (auth.isRateLimited(req)) {
          if (isJson) {
            sendJson(res, 429, { error: "Too many failed attempts" }, { "Retry-After": "300" });
          } else {
            sendRedirect(res, `/login?error=rate_limited${nextQuery}`);
          }
          return;
        }

        if (!auth.verifyPassword(password)) {
          auth.recordFailure(req);
          if (isJson) {
            sendJson(res, 401, { error: "Incorrect password" });
          } else {
            sendRedirect(res, `/login?error=invalid${nextQuery}`);
          }
          return;
        }

        auth.clearFailures(req);
        const { cookie, key } = auth.createSession(req);
        if (isJson) {
          sendJson(res, 200, { ok: true, key }, { "Set-Cookie": cookie });
        } else {
          sendText(res, 200, renderLoginSuccess(key, safeNext), "text/html; charset=utf-8", {
            "Set-Cookie": cookie,
            "Cache-Control": "no-store",
          });
        }
        return;
      }

      const session = auth.verifyRequest(req);
      if (pathname === "/auth/session") {
        if (method !== "GET") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET" }, headOnly);
        } else if (!session) {
          sendJson(
            res,
            401,
            { error: "Authentication required" },
            { "X-Console-Session": "expired" },
          );
        } else {
          sendJson(res, 200, {
            remainingMs: session.expiresAt - Date.now(),
            config: publicConfig(settings),
          });
        }
        return;
      }

      if (pathname === "/auth/logout") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "POST" }, headOnly);
          return;
        }
        if (!isSameOriginWrite(req)) {
          sendJson(res, 403, { error: "Cross-origin logout rejected" });
          return;
        }
        if (!session) {
          sendJson(
            res,
            401,
            { error: "Authentication required" },
            { "X-Console-Session": "expired" },
          );
          return;
        }
        const cookie = auth.destroySessionCookie(req, session);
        const wantsJson =
          String(req.headers.accept || "").includes("application/json") ||
          String(req.headers["content-type"] || "")
            .toLowerCase()
            .startsWith("application/json");
        if (wantsJson) {
          sendJson(res, 200, { ok: true }, { "Set-Cookie": cookie });
        } else {
          sendRedirect(res, "/login", { "Set-Cookie": cookie });
        }
        return;
      }

      if (pathname === "/auth" || pathname.startsWith("/auth/")) {
        sendJson(res, 404, { error: "Auth route not found" }, {}, headOnly);
        return;
      }

      // Browser navigations and static assets cannot supply a custom header.
      // Only the data-free app shell may load with the cookie alone.
      const shell =
        (method === "GET" || headOnly) &&
        !/^\/(api|rpc|auth)(\/|$)/.test(pathname) &&
        pathname !== "/runtime-config.js";
      if (!session && !(shell && auth.hasShellCookie(req))) {
        if (isBrowserHtmlNavigation(req, pathname)) {
          const target =
            pathname === "/"
              ? "/login"
              : `/login?next=${encodeURIComponent(pathname + parsedUrl.search)}`;
          sendRedirect(res, target, {}, headOnly);
          return;
        }
        sendJson(
          res,
          401,
          { error: "Authentication required" },
          { "X-Console-Session": "expired" },
          headOnly,
        );
        return;
      }
      if (pathname.startsWith("/api/") || pathname.startsWith("/rpc/")) {
        if (pending >= 32) {
          sendJson(res, 429, { error: "Too many concurrent requests" }, {}, headOnly);
          return;
        }
        pending++;
        counted = true;
      }

      // 2. Runtime configuration script for SPA
      if (pathname === "/runtime-config.js") {
        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" }, headOnly);
          return;
        }
        sendText(
          res,
          200,
          serializeRuntimeConfigScript(settings),
          "application/javascript; charset=utf-8",
          { "Cache-Control": "no-store" },
          headOnly,
        );
        return;
      }

      // 3. Persistent app state under DATA_DIR/state.json
      if (pathname === "/api/state") {
        if (method === "GET" || method === "HEAD") {
          const state = await stateStore.read();
          sendJson(res, 200, state, {}, headOnly);
          return;
        }
        if (method === "PUT") {
          if (!isSameOriginWrite(req)) {
            sendJson(res, 403, { error: "Cross-origin state update rejected" });
            return;
          }
          const { parsed } = await readJsonBody(req, MAX_STATE_BODY_BYTES);
          const updated = await stateStore.update(parsed);
          sendJson(res, 200, updated);
          return;
        }
        sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD, PUT" }, headOnly);
        return;
      }

      // 4. Same-origin JSON-RPC proxy to the user's local/self-hosted execution client
      if (pathname === "/rpc/hoodi" || pathname === "/rpc/mainnet") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "POST" }, headOnly);
          return;
        }
        if (!isSameOriginWrite(req)) {
          sendJson(res, 403, { error: "Cross-origin RPC request rejected" });
          return;
        }

        const isHoodi = pathname === "/rpc/hoodi";
        const networkKey = isHoodi ? "hoodi" : "mainnet";
        const rpcUrl = isHoodi ? settings.hoodiRpcUrl : settings.mainnetRpcUrl;
        if (!rpcUrl) {
          sendJson(res, 503, {
            error: `${networkKey} local execution RPC URL is not configured`,
          });
          return;
        }

        const { parsed } = await readJsonBody(req, MAX_RPC_BODY_BYTES, {
          allowArray: true,
        });
        const validation = validateJsonRpcPayload(parsed);
        if (!validation.ok) {
          sendJson(res, validation.statusCode, { error: validation.error });
          return;
        }

        const service = `${networkKey} execution RPC`;
        try {
          const rpcResult = await forwardJsonRpc(rpcUrl, JSON.stringify(parsed), {
            fetchImpl, logError: reason => logError(`${service} — ${reason}`),
          });
          res.writeHead(
            rpcResult.status,
            defaultHeaders({
              "Content-Type": rpcResult.contentType,
              "Content-Length": rpcResult.body.length,
              "Cache-Control": "no-store",
            }),
          );
          res.end(rpcResult.body);
        } catch (err) {
          upstreamFailure(res, err, service, headOnly);
        }
        return;
      }

      if (pathname === "/rpc" || pathname.startsWith("/rpc/")) {
        sendJson(res, 404, { error: "RPC route not found" }, {}, headOnly);
        return;
      }

      // 5. Read-only deposit-backend proxy with DATA_DIR cache
      if (pathname.startsWith("/api/hoodi/") || pathname.startsWith("/api/mainnet/")) {
        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" }, headOnly);
          return;
        }

        const isHoodi = pathname.startsWith("/api/hoodi/");
        const networkKey = isHoodi ? "hoodi" : "mainnet";
        const baseUrl = isHoodi ? settings.hoodiApiUrl : settings.mainnetApiUrl;
        const isInternalService = isHoodi ? settings.useComposeHoodi : settings.useComposeMainnet;
        if (!baseUrl) {
          sendJson(
            res,
            503,
            { error: `${networkKey} deposit-backend API URL is not configured` },
            {},
            headOnly,
          );
          return;
        }

        const subpath = pathname.slice(isHoodi ? "/api/hoodi".length : "/api/mainnet".length);
        const route = matchAllowedApiRoute(subpath);
        if (!route) {
          sendJson(res, 404, { error: "Unknown API endpoint" }, {}, headOnly);
          return;
        }

        const upstreamUrl = buildUpstreamApiUrl(baseUrl, subpath);
        const cacheKey = `${networkKey}:${subpath.toLowerCase()}`;

        try {
          const fresh = parsedUrl.searchParams.get("fresh") === "1";
          const read = () =>
            fetchUpstream(upstreamUrl, {
              fresh,
              gatewayUrl: isInternalService ? "" : env.POCKETS_HTTPS_GATEWAY,
              fetchImpl,
            });
          const result = fresh
            ? { ...(await read()), cacheStatus: "BYPASS" }
            : await cache.getOrFetch(cacheKey, route.ttlMs, read);
          const payload = Buffer.from(result.body, "utf8");
          res.writeHead(
            result.status,
            defaultHeaders({
              "Content-Type": result.contentType,
              "Content-Length": payload.length,
              "Cache-Control": "no-store",
              "X-Cache": result.cacheStatus,
            }),
          );
          res.end(headOnly ? undefined : payload);
        } catch (err) {
          const routeName = subpath.split("/")[2];
          const hint = isInternalService && err?.cause?.code === "ECONNREFUSED"
            ? `Check deposit-backend-${networkKey} logs for startup, beacon state access or memory errors`
            : "";
          upstreamFailure(res, err, `${networkKey} deposit-backend (${routeName})`, headOnly, hint);
        }
        return;
      }

      // Reject unknown /api/* routes explicitly instead of falling back to index.html
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: "API route not found" }, {}, headOnly);
        return;
      }

      // 6. Static asset & SPA serving from dist/
      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" }, headOnly);
        return;
      }

      const candidate = resolveStaticPath(distDir, pathname);
      if (!candidate) {
        sendText(res, 400, "Bad Request", "text/plain; charset=utf-8", {}, headOnly);
        return;
      }

      if (pathname !== "/") {
        try {
          const info = await stat(candidate);
          if (info.isFile()) {
            const isImmutableAsset = pathname.startsWith("/assets/");
            await serveFile(res, candidate, {
              cacheControl: isImmutableAsset
                ? "public, max-age=31536000, immutable"
                : "public, max-age=3600",
              headOnly,
            });
            return;
          }
        } catch {
          // Fall through to SPA index.html for client-side routes
        }
      }

      const indexPath = path.join(distDir, "index.html");
      try {
        await serveFile(res, indexPath, {
          cacheControl: "no-cache",
          headOnly,
        });
      } catch {
        sendJson(
          res,
          503,
          { error: "Frontend build not found in dist/. Run npm run build first." },
          {},
          headOnly,
        );
      }
    } catch (err) {
      const statusCode = err && typeof err.statusCode === "number" ? err.statusCode : 500;
      const message = statusCode >= 500 ? "Internal server error" : err.message || "Request error";
      sendJson(res, statusCode, { error: message }, {}, headOnly);
    } finally {
      if (counted) pending--;
    }
  });

  return {
    server,
    cache,
    stateStore,
    settings,
    dataDir,
    distDir,
  };
}

export function startServer(options = {}) {
  const env = options.env || process.env;
  const host = options.host || env.HOST || "127.0.0.1";
  const rawPort = options.port !== undefined ? options.port : (env.PORT ?? "8080");
  const port = Number(rawPort);

  const app = createAppServer(options);

  return new Promise((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen(port, host, () => {
      app.server.off("error", reject);
      const addr = app.server.address();
      resolve({
        ...app,
        host,
        port: typeof addr === "object" && addr ? addr.port : port,
      });
    });
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  startServer()
    .then(({ server, host, port, dataDir }) => {
      console.log(`Staker Console listening on http://${host}:${port} (data: ${dataDir})`);

      const shutdown = (signal) => {
        console.log(`Received ${signal}, shutting down gracefully...`);
        const forceExit = setTimeout(() => process.exit(1), 6000);
        forceExit.unref();
        new Promise((resolve) => server.close(resolve)).finally(() => process.exit(0));
      };

      process.on("SIGTERM", () => shutdown("SIGTERM"));
      process.on("SIGINT", () => shutdown("SIGINT"));
    })
    .catch((err) => {
      console.error("Failed to start Staker Console server:", err);
      process.exit(1);
    });
}
