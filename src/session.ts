import type { RuntimeConfig } from "@/config/runtimeConfig";

// The cookie is HttpOnly but shared across ports. Keep the second credential
// in origin-scoped storage, and bind this page to the session it started with.
const storageKey = "staker.sessionKey";
let key: string | null = null;
let expiresAt = 0;
let expiryTimer: ReturnType<typeof setTimeout>;
let unmount = () => {};

function login() {
  const next = location.pathname + location.search;
  location.replace("/login?next=" + encodeURIComponent(next));
}

function clearPage() {
  clearTimeout(expiryTimer);
  const oldKey = key;
  key = null;
  unmount();
  document.body.replaceChildren();
  if (oldKey && localStorage.getItem(storageKey) === oldKey) {
    localStorage.removeItem(storageKey);
  }
  return oldKey;
}

function expire() {
  if (!key) return;
  clearPage();
  login();
}

export function sessionActive() {
  return (
    !!key && Date.now() < expiresAt && localStorage.getItem(storageKey) === key
  );
}

export async function sessionFetch(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) {
  if (!key || !sessionActive()) {
    expire();
    throw new Error("Console locked. Sign in again.");
  }
  const url = new URL(
    input instanceof Request ? input.url : input,
    location.origin,
  );
  if (url.origin !== location.origin)
    throw new Error("Expected a local console URL.");
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  headers.set("X-Console-Key", key);
  const response = await fetch(input, {
    ...init,
    headers,
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
  });
  if (
    response.status === 401 &&
    response.headers.get("X-Console-Session") === "expired"
  )
    expire();
  if (!sessionActive()) throw new Error("Console locked. Sign in again.");
  return response;
}

export async function verifySession() {
  const start = Date.now();
  const response = await sessionFetch("/auth/session", {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Unable to verify the console session.");
  const { config, remainingMs } = await response.json();
  if (
    !config ||
    !Number.isFinite(remainingMs) ||
    remainingMs <= 0 ||
    !sessionActive()
  ) {
    throw new Error("Invalid or expired console session.");
  }
  expiresAt = start + remainingMs;
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(expire, expiresAt - Date.now());
  return config as RuntimeConfig;
}

export async function startSession(onLock: () => void) {
  unmount = onLock;
  try {
    key = localStorage.getItem(storageKey);
  } catch {
    login();
    return false;
  }
  if (!key) {
    login();
    return false;
  }
  // No application code is mounted until the server confirms both credentials.
  expiresAt = Date.now() + 15000;
  const checkStorage = () => {
    if (!sessionActive()) expire();
  };
  window.addEventListener("storage", checkStorage);
  window.addEventListener("focus", checkStorage);
  window.addEventListener("pagehide", () => {
    document.body.hidden = true;
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  try {
    window.__STAKER_CONSOLE_CONFIG__ = await verifySession();
    return sessionActive();
  } catch {
    expire();
    return false;
  }
}

export async function lockConsole() {
  // Clear the UI and notify other tabs before attempting network I/O.
  const previous = clearPage();
  if (!previous) return;
  const headers = { Accept: "application/json", "X-Console-Key": previous };
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.style.color = "white";
  const retry = document.createElement("button");
  retry.textContent = "Retry logout";
  const signIn = document.createElement("a");
  signIn.href = "/login";
  signIn.textContent = "Return to sign in";
  signIn.style.color = "white";
  document.body.append(message, retry, " ", signIn);

  async function revoke() {
    retry.hidden = true;
    signIn.hidden = true;
    message.textContent = "Locked locally. Ending the server session…";
    try {
      const response = await fetch("/auth/logout", {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok || (await response.json()).ok !== true)
        throw new Error();
      location.replace("/login");
    } catch {
      message.textContent =
        "Locked locally. The server could not confirm logout. Reconnect and retry.";
      retry.hidden = false;
      signIn.hidden = false;
    }
  }
  retry.onclick = revoke;
  await revoke();
}
