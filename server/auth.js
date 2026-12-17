import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD_LENGTH = 8;
export const SESSION_COOKIE_NAME = "staker_session";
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
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\r\n\0]/.test(trimmed)
  ) {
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

function formatSessionCookie(value, { maxAgeSeconds, secure }) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push("Secure");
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
      label {
        display: block;
        margin-bottom: 8px;
        font-size: 0.85rem;
        font-weight: 500;
        color: #d1d5db;
      }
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
      input[type="password"]:focus {
        border-color: #627eea;
        box-shadow: 0 0 0 3px rgba(98, 126, 234, 0.25);
      }
      button {
        margin-top: 16px;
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
    for (const [hash, expiresAt] of sessions.entries()) {
      if (expiresAt <= now) {
        sessions.delete(hash);
      }
    }
  }

  function isRateLimited(req) {
    const now = Date.now();
    const key = clientKey(req);
    const recent = (failures.get(key) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );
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
    const recent = (failures.get(key) || []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );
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

  function createSessionCookie(req) {
    const now = Date.now();
    pruneExpiredSessions(now);
    while (sessions.size >= MAX_SESSIONS) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) break;
      sessions.delete(oldest);
    }

    const token = randomBytes(32).toString("base64url");
    sessions.set(sha256Hex(token), now + SESSION_TTL_MS);
    return formatSessionCookie(token, {
      maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
      secure: isHttpsRequest(req),
    });
  }

  function verifyRequest(req) {
    const cookies = parseCookieHeader(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token || token.length < 32 || token.length > 128) {
      return false;
    }
    const tokenHash = sha256Hex(token);
    const expiresAt = sessions.get(tokenHash);
    if (expiresAt === undefined) {
      return false;
    }
    if (expiresAt <= Date.now()) {
      sessions.delete(tokenHash);
      return false;
    }
    return true;
  }

  function destroySessionCookie(req) {
    const cookies = parseCookieHeader(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      sessions.delete(sha256Hex(token));
    }
    return formatSessionCookie("", {
      maxAgeSeconds: 0,
      secure: isHttpsRequest(req),
    });
  }

  return {
    isRateLimited,
    recordFailure,
    clearFailures,
    verifyPassword,
    createSessionCookie,
    verifyRequest,
    destroySessionCookie,
  };
}
