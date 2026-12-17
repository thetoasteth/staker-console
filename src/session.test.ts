import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const key = "test-session-key";
const request = vi.fn();
const unmount = vi.fn();
const location = {
  origin: "http://127.0.0.1:8080",
  pathname: "/dashboard",
  search: "",
  replace: vi.fn(),
  reload: vi.fn(),
};
const storage = new Map<string, string>();
const body = { hidden: false, replaceChildren: vi.fn(), append: vi.fn() };
let events: EventTarget;

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  events = new EventTarget();
  storage.set("staker.sessionKey", key);
  vi.stubGlobal("window", events);
  vi.stubGlobal("location", location);
  vi.stubGlobal("document", {
    body,
    createElement: () => ({ style: {}, setAttribute: vi.fn() }),
  });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => storage.get(name) ?? null,
    removeItem: (name: string) => storage.delete(name),
  });
  vi.stubGlobal(
    "fetch",
    request.mockResolvedValueOnce(
      Response.json({ config: { hoodiEnabled: true }, remainingMs: 60000 }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function unlock() {
  const session = await import("./session");
  expect(await session.startSession(unmount)).toBe(true);
  expect(window.__STAKER_CONSOLE_CONFIG__?.hoodiEnabled).toBe(true);
  return session;
}

describe("console sessions", () => {
  it("keeps the session key on the exact origin and rejects redirects", async () => {
    const { sessionFetch } = await unlock();
    request.mockResolvedValueOnce(Response.json({}));
    await sessionFetch("/rpc/hoodi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    const options = request.mock.calls[1][1];
    expect(options.headers.get("X-Console-Key")).toBe(key);
    expect(options.headers.get("Content-Type")).toBe("application/json");
    expect(options.redirect).toBe("error");
    await expect(
      sessionFetch("http://127.0.0.1:8081/api/state"),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("clears every tab when the origin key is removed", async () => {
    const { sessionActive, sessionFetch } = await unlock();
    storage.clear();
    events.dispatchEvent(new Event("storage"));
    expect(sessionActive()).toBe(false);
    expect(unmount).toHaveBeenCalledOnce();
    expect(body.replaceChildren).toHaveBeenCalledOnce();
    expect(location.replace).toHaveBeenCalledWith("/login?next=%2Fdashboard");
    await expect(sessionFetch("/api/state")).rejects.toThrow(/locked/);
  });

  it("does not erase a replacement session when an old tab closes", async () => {
    await unlock();
    storage.set("staker.sessionKey", "new-session");
    events.dispatchEvent(new Event("storage"));
    expect(storage.get("staker.sessionKey")).toBe("new-session");
    expect(unmount).toHaveBeenCalledOnce();
  });

  it("locks immediately on session expiry", async () => {
    const { sessionActive } = await unlock();
    vi.advanceTimersByTime(60000);
    expect(sessionActive()).toBe(false);
    expect(unmount).toHaveBeenCalledOnce();
  });

  it("locks on a rejected session, keeping upstream failures separate", async () => {
    const { sessionFetch, sessionActive } = await unlock();
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await sessionFetch("/rpc/mainnet");
    expect(sessionActive()).toBe(true);
    request.mockResolvedValueOnce(
      new Response(null, {
        status: 401,
        headers: { "X-Console-Session": "expired" },
      }),
    );
    await expect(sessionFetch("/api/state")).rejects.toThrow(/locked/);
    expect(sessionActive()).toBe(false);
  });

  it.each(["network", "http"])(
    "stays locked and offers retry after a %s logout failure",
    async (failure) => {
      const { lockConsole, sessionActive } = await unlock();
      if (failure === "network")
        request.mockRejectedValueOnce(new Error("offline"));
      else request.mockResolvedValueOnce(new Response(null, { status: 503 }));
      const pending = lockConsole();
      expect(sessionActive()).toBe(false);
      expect(unmount).toHaveBeenCalledOnce();
      expect(storage.size).toBe(0);
      await pending;
      const [message, retry] = body.append.mock.calls[0];
      expect(message.textContent).toMatch(/could not confirm logout/);
      expect(retry.hidden).toBe(false);
      expect(location.replace).not.toHaveBeenCalled();
      request.mockResolvedValueOnce(Response.json({ ok: true }));
      await retry.onclick();
      expect(request.mock.calls[2][1].headers["X-Console-Key"]).toBe(key);
      expect(location.replace).toHaveBeenCalledWith("/login");
    },
  );
});
