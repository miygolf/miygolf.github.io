/* One link for the iPhone Shortcut: …/functions/v1/planner-link?k=<private key>. Whatever text fields the Shortcut sends are joined
   and handed to planner_capture (supabase_capture.sql), which checks the key. Uses only the public key: it can do nothing more than that.
   Deployed as "planner-link" with verify_jwt off, because the Shortcut does not sign in. */
export async function handle(req: Request, env: (n: string) => string | undefined, call: typeof fetch = fetch): Promise<Response> {
  const say = (t: string, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  if (req.method !== "POST") return say("Set Method to POST", 405);
  const key = new URL(req.url).searchParams.get("k") || "";
  if (!/^nc_[0-9a-f]{64}$/.test(key)) return say("This link is not complete. Copy it again from Planner.", 400);
  const raw = await req.text();
  if (raw.length > 10000) return say("Too long", 413);
  let app = "", parts: string[] = [];
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [n, x] of Object.entries(v)) {
        if (typeof x !== "string" || !x.trim() || x.trim().startsWith("nc_")) continue;
        if (/^\s*(p_)?app\s*$/i.test(n)) app = x.trim(); else parts.push(x.trim());
      }
    } else parts = [String(v)];
  } catch { parts = [raw]; }
  const r = await call(env("SUPABASE_URL") + "/rest/v1/rpc/planner_capture", {
    method: "POST", headers: { apikey: env("SUPABASE_ANON_KEY") || "", "content-type": "application/json" },
    body: JSON.stringify({ p_key: key, p_text: parts.join(" "), p_app: app }) });
  const out = await r.json().catch(() => null);
  if (!r.ok) return out && out.message === "Unknown key" ? say("This link has been replaced. Copy the new one from Planner.", 403) : say("Could not save", 502);
  return say(String(out));
}
// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
if (D) D.serve((r: Request) => handle(r, (n) => D.env.get(n)));
