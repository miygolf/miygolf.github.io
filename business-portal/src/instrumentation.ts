// Error monitoring. Every server error is written to the log without form contents; with ERROR_WEBHOOK_URL it is also sent there.
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath: string; routeType: string }) {
  const e = err as { digest?: string; name?: string };
  const entry = { at: new Date().toISOString(), route: context.routePath, type: context.routeType, method: request.method, error: e?.name ?? "Error", digest: e?.digest };
  console.error("[error]", JSON.stringify(entry));
  const url = process.env.ERROR_WEBHOOK_URL;
  if (url) await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `Portal error on ${entry.route} (${entry.digest ?? entry.error})`, ...entry }), signal: AbortSignal.timeout(3000) }).catch(() => {});
}
