// NGShot — `golfkit` Edge Function (Supabase). The only place the GolfKit API key lives.
//
// Why it exists: GolfKit (https://golfkit.dev) charges per call and its terms say the key
// must stay on a server. The app never sees the key. It calls this function with the
// player's own sign-in, and this function calls GolfKit.
//
// Deploy: Supabase → Edge Functions → Deploy a new function → Via Editor → name it
// `golfkit`, paste this whole file, Deploy. Turn OFF "Verify JWT" (the function checks
// the player's sign-in itself, the same way `notify` is set up).
// Then Edge Functions → Secrets → add one secret:
//   name  GOLFKIT_API_KEY      value  your key from https://golfkit.dev (starts gk_live_)
//
// Who may call it:
//   GET              → { configured: true|false }. No cost, no key needed. Lets the app
//                      know whether to offer the course guide.
//   POST {tool,args} → only for a signed-in player, only the tools listed below.
//
// Protections: signed-in players only, a short list of tools, and a per-player limit.
// Your prepaid GolfKit balance is the hard cap on spend (keep auto top-up off).
//
// GolfKit's terms (version 2026-12-16): live data may be shown to the player who asked,
// not stored, and "Data by Grassy" must be shown. The app follows that: nothing from
// GolfKit is saved in the database or on the phone, and this function keeps no copies.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const BASE = Deno.env.get('GOLFKIT_BASE_URL') ?? 'https://api.golfkit.dev'

/** Read-only course tools the app uses. Anything else is refused. */
const TOOLS = new Set([
  'search_courses',
  'get_course',
  'list_tees',
  'get_tee_scorecard',
  'list_holes',
  'get_hole',
  'get_green_distances',
  'get_hazard_distances',
  'get_hole_map',
])

/** Calls each player may make: LIMIT per WINDOW. Kept in memory, so it resets when the function restarts. */
const LIMIT = 120
const WINDOW_MS = 10 * 60 * 1000
const calls = new Map<string, number[]>()
function allowed(user: string) {
  const now = Date.now()
  const recent = (calls.get(user) ?? []).filter(t => now - t < WINDOW_MS)
  if (recent.length >= LIMIT) {
    calls.set(user, recent)
    return false
  }
  recent.push(now)
  calls.set(user, recent)
  if (calls.size > 5000) for (const [k, v] of calls) if (!v.some(t => now - t < WINDOW_MS)) calls.delete(k)
  return true
}

/** The signed-in player's id, or null. Asks Supabase Auth, so a forged token fails. */
async function signedInUser(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? ''
  if (!/^Bearer\s+\S+/i.test(auth)) return null
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey') ?? ''
  if (!url) return null
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: key } })
    if (!r.ok) return null
    const u = (await r.json()) as { id?: string }
    return u.id ?? null
  } catch {
    return null
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const apiKey = Deno.env.get('GOLFKIT_API_KEY')

  if (req.method === 'GET') return json({ configured: !!apiKey })
  if (req.method !== 'POST') return json({ error: { code: 'method_not_allowed', message: 'Use GET or POST.' } }, 405)

  if (!apiKey) return json({ error: { code: 'not_configured', message: 'The course guide is not switched on yet.' } }, 503)

  const user = await signedInUser(req)
  if (!user) return json({ error: { code: 'sign_in_required', message: 'Sign in to NGShot to use the course guide.' } }, 401)

  let body: { tool?: unknown; args?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: { code: 'bad_request', message: 'Send JSON: {tool, args}.' } }, 400)
  }
  const tool = typeof body.tool === 'string' ? body.tool : ''
  if (!TOOLS.has(tool)) return json({ error: { code: 'tool_not_allowed', message: 'That tool is not available here.' } }, 400)
  const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {}

  if (!allowed(user)) {
    return json({ error: { code: 'rate_limited', message: 'Too many course lookups just now. Try again in a few minutes.', retryAfterSeconds: 60 } }, 429)
  }

  try {
    const res = await fetch(`${BASE}/v1/tools/${tool}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(25000),
    })
    const text = await res.text()
    // Pass GolfKit's answer through untouched (its `terms` and attributions must reach the screen).
    return new Response(text, { status: res.status, headers: { ...CORS, 'Content-Type': res.headers.get('content-type') ?? 'application/json' } })
  } catch {
    return json({ error: { code: 'upstream_unreachable', message: 'The course data service did not answer. Try again in a moment.' } }, 502)
  }
})
