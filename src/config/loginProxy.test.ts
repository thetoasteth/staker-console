import { fileURLToPath } from "node:url";
import { loadConfigFromFile } from "vite";
import { expect, it } from "vitest";

it("proxies login errors and return paths without matching unrelated pages", async () => {
  const file = fileURLToPath(new URL("../../vite.config.ts", import.meta.url));
  const result = await loadConfigFromFile(
    { command: "serve", mode: "development" },
    file,
  );
  const routes = Object.keys(result?.config.server?.proxy ?? {}).map(
    (pattern) => new RegExp(pattern),
  );
  const proxied = (url: string) => routes.some((route) => route.test(url));
  for (const url of [
    "/login",
    "/login?error=invalid",
    "/login?error=rate_limited&next=%2Fdeposit",
    "/login?next=%2Fdashboard",
    "/auth/complete.js",
    "/auth/session",
  ]) {
    expect(proxied(url), url).toBe(true);
  }
  expect(proxied("/login-other")).toBe(false);
});
