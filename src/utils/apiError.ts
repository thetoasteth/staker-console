// The same-origin proxy supplies a safe diagnostic. Never render HTML from a
// reverse proxy, stringified request objects or arbitrary upstream payloads.
export async function apiError(response: Response) {
  const status = `HTTP ${response.status}`;
  const detail = await response.json().catch(() => null);
  const reason =
    typeof detail?.error === "string" ? detail.error : response.statusText;
  const safeReason = reason
    ?.replace(/https?:\/\/[^\s"]+/gi, "[redacted endpoint]")
    .slice(0, 320);
  return new Error(
    safeReason?.includes(status)
      ? safeReason
      : [status, safeReason].filter(Boolean).join(" — "),
  );
}
