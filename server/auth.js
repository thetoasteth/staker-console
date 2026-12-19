import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD_LENGTH = 8;
// Cookie names separate console installations. The independent origin key
// protects privileged requests because browsers send cookies across ports.
function cookieName(req) {
  return (
    "staker_session_" + sha256Hex((req.headers.host || "localhost").toLowerCase()).slice(0, 16)
  );
}
export const MAX_LOGIN_BODY_BYTES = 1024;

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
const MAX_SESSIONS = 64;

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;
const MAX_TRACKED_CLIENTS = 256;

function sha256(value) {
  return createHash("sha256").update(value).digest();
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeNextPath(raw) {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\x00-\x1f\x7f\\]/.test(trimmed)) {
    return "/";
  }
  if (
    trimmed === "/login" ||
    trimmed.startsWith("/login?") ||
    trimmed === "/auth" ||
    trimmed.startsWith("/auth/")
  ) {
    return "/";
  }
  return trimmed;
}

export function parseCookieHeader(cookieHeader) {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== "string" || cookieHeader.length === 0) {
    return cookies;
  }
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && !(key in cookies)) {
      cookies[key] = val;
    }
  }
  return cookies;
}

function isHttpsRequest(req) {
  if (req?.socket?.encrypted) return true;
  const forwarded = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return forwarded === "https";
}

function formatSessionCookie(req, value, maxAgeSeconds) {
  const parts = [
    `${cookieName(req)}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function renderLoginPage({ error = "", nextPath = "/" } = {}) {
  const safeNext = sanitizeNextPath(nextPath);
  const errorMessage =
    error === "rate_limited"
      ? "Too many failed attempts. Wait a few minutes and try again."
      : error === "invalid"
        ? "Incorrect password. Try again."
        : "";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Sign In — Staker Console</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        height: 100%;
        background: #171717;
        color: #f3f4f6;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
      }
      .card {
        width: 100%;
        max-width: 380px;
        background: #222222;
        border: 1px solid #333333;
        border-radius: 12px;
        padding: 32px 28px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
      }
      .icon {
        width: 48px;
        height: 48px;
        margin: 0 auto 16px;
        border-radius: 12px;
        background: rgba(98, 126, 234, 0.14);
        border: 1px solid rgba(98, 126, 234, 0.35);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #627eea;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 1.35rem;
        font-weight: 600;
        text-align: center;
      }
      p.subtitle {
        margin: 0 0 24px;
        font-size: 0.9rem;
        color: #9ca3af;
        text-align: center;
        line-height: 1.45;
      }
      .error {
        margin: 0 0 16px;
        padding: 10px 12px;
        border-radius: 8px;
        background: rgba(239, 68, 68, 0.14);
        border: 1px solid rgba(239, 68, 68, 0.4);
        color: #fca5a5;
        font-size: 0.875rem;
      }
      .field {
        margin-bottom: 14px;
      }
      label {
        display: block;
        margin-bottom: 6px;
        font-size: 0.85rem;
        font-weight: 500;
        color: #d1d5db;
      }
      input[type="text"],
      input[type="password"] {
        width: 100%;
        padding: 11px 14px;
        border-radius: 8px;
        border: 1px solid #404040;
        background: #171717;
        color: #ffffff;
        font-size: 0.95rem;
        outline: none;
      }
      input[type="text"]:focus,
      input[type="password"]:focus {
        border-color: #627eea;
        box-shadow: 0 0 0 3px rgba(98, 126, 234, 0.25);
      }
      button {
        margin-top: 2px;
        width: 100%;
        padding: 11px 16px;
        border: none;
        border-radius: 8px;
        background: #627eea;
        color: #ffffff;
        font-size: 0.95rem;
        font-weight: 600;
        cursor: pointer;
      }
      button:hover {
        background: #526fd9;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
        </svg>
      </div>
      <h1>Staker Console</h1>
      <p class="subtitle">Enter your console password to unlock.</p>
      ${errorMessage ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>` : ""}
      <form method="POST" action="/auth/login">
        <input type="hidden" name="next" value="${escapeHtml(safeNext)}" />
        <div class="field">
          <label for="username">Username</label>
          <input
            id="username"
            name="username"
            type="text"
            value="staker"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
          />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Console password"
            required
            autofocus
          />
        </div>
        <button type="submit">Unlock</button>
      </form>
    </main>
  </body>
</html>
`;
}

/**
 * Password-only session authenticator using HttpOnly cookies and constant-time
 * password verification. Returns null (fail-closed) when password is missing or
 * shorter than MIN_PASSWORD_LENGTH characters.
 */
export function createSessionAuth(password) {
  if (typeof password !== "string" || password.trim().length < MIN_PASSWORD_LENGTH) {
    return null;
  }

  const expectedDigest = sha256(password);
  const sessions = new Map();
  const failures = new Map();

  function clientKey(req) {
    return req?.socket?.remoteAddress || "local";
  }

  function pruneExpiredSessions(now) {
    for (const [hash, { expiresAt }] of sessions.entries()) {
      if (expiresAt <= now) {
        sessions.delete(hash);
      }
    }
  }

  function isRateLimited(req) {
    const now = Date.now();
    const key = clientKey(req);
    const recent = (failures.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (recent.length === 0) {
      failures.delete(key);
      return false;
    }
    failures.set(key, recent);
    return recent.length >= RATE_LIMIT_MAX_FAILURES;
  }

  function recordFailure(req) {
    const now = Date.now();
    const key = clientKey(req);
    const recent = (failures.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    recent.push(now);
    if (!failures.has(key) && failures.size >= MAX_TRACKED_CLIENTS) {
      const oldestKey = failures.keys().next().value;
      if (oldestKey !== undefined) failures.delete(oldestKey);
    }
    failures.set(key, recent);
  }

  function clearFailures(req) {
    failures.delete(clientKey(req));
  }

  function verifyPassword(candidate) {
    if (typeof candidate !== "string") return false;
    return timingSafeEqual(expectedDigest, sha256(candidate));
  }

  function createSession(req) {
    const now = Date.now();
    pruneExpiredSessions(now);
    // Rotate the browser's old session on successful reauthentication.
    const previous = lookupCookie(req);
    if (previous) sessions.delete(previous.hash);
    while (sessions.size >= MAX_SESSIONS) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) break;
      sessions.delete(oldest);
    }

    const token = randomBytes(32).toString("base64url");
    const key = randomBytes(32).toString("base64url");
    sessions.set(sha256Hex(token), {
      keyDigest: sha256(key),
      expiresAt: now + SESSION_TTL_MS,
    });
    return { cookie: formatSessionCookie(req, token, SESSION_MAX_AGE_SECONDS), key };
  }

  function lookupCookie(req) {
    const token = parseCookieHeader(req.headers.cookie)[cookieName(req)];
    if (!token || token.length !== 43) return;
    const hash = sha256Hex(token);
    const session = sessions.get(hash);
    if (!session) return;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(hash);
      return;
    }
    return { ...session, hash };
  }

  function verifyRequest(req) {
    const session = lookupCookie(req);
    const key = req.headers["x-console-key"];
    if (!session || typeof key !== "string" || key.length !== 43) return;
    if (timingSafeEqual(session.keyDigest, sha256(key))) return session;
  }

  function destroySessionCookie(req, session) {
    sessions.delete(session.hash);
    return formatSessionCookie(req, "", 0);
  }

  return {
    isRateLimited,
    recordFailure,
    clearFailures,
    verifyPassword,
    createSession,
    hasShellCookie: (req) => !!lookupCookie(req),
    verifyRequest,
    destroySessionCookie,
  };
}

// A successful password POST is the only time the browser receives this key.
// Keep it out of redirect URLs, logs and cookies.
export function renderLoginSuccess(key, next) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Unlocking Staker Console</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        height: 100%;
        background: #171717;
        color: #d1d5db;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        text-align: center;
        font-size: 0.95rem;
      }
      .status {
        margin: 0;
        color: #9ca3af;
      }
      noscript p {
        margin: 12px 0 0;
        color: #fca5a5;
      }
    </style>
  </head>
  <body data-key="${escapeHtml(key)}" data-next="${escapeHtml(sanitizeNextPath(next))}">
    <main>
      <p class="status">Unlocking Staker Console…</p>
      <noscript><p>Enable JavaScript and browser storage to continue.</p></noscript>
    </main>
    <script src="/auth/complete.js"></script>
  </body>
</html>`;
}
