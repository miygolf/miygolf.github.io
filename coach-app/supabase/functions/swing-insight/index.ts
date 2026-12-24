// AI Golf Coach: `swing-insight` Edge Function (Supabase). Optional second look at a swing by an AI vision model (Claude, by Anthropic).
//
// Deploy (phone friendly): Supabase → Edge Functions → Deploy a new function → Via Editor → name it exactly
// `swing-insight`, paste this whole file, Deploy. Then Edge Functions → Secrets → add ANTHROPIC_API_KEY.
// The key is made at platform.claude.com. Put it only there: never in the app, a chat or GitHub. Set a monthly spend limit there too.
// Until the key is set, the app hides this feature. Everything else works without it.
//
// Each look sends five still pictures and the readings the app already made. The answer is an opinion in words:
// it never changes the score. The database allows 5 looks a day per player.

import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0'
import { betaZodOutputFormat } from 'npm:@anthropic-ai/sdk@1.25.0/helpers/beta/zod'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@4.6.7'

const MODEL = 'claude-opus-5-6'
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const POSITIONS = ['address', 'top', 'downswing', 'impact', 'finish'] as const
const Input = z.object({
  analysis: z.uuid(),
  images: z.array(z.object({ position: z.enum(POSITIONS), jpeg: z.string().startsWith('/9j/').max(600_000).regex(/^[A-Za-z0-9+/]+=*$/) })).length(5),
})
const Output = z.object({
  summary: z.string().describe('Two short sentences for the golfer, in plain English'),
  agrees: z.enum(['yes', 'partly', 'no']).describe('Whether the pictures support the main finding from body tracking'),
  notes: z.array(z.object({
    position: z.enum(POSITIONS),
    seen: z.string().describe('One sentence: only what is visible in that picture'),
    matters: z.string().describe('One sentence: why it matters for the strike'),
    sure: z.enum(['high', 'medium', 'low']),
  })).describe('Two to four notes, most useful first'),
  limits: z.string().describe('One sentence: what these pictures cannot show'),
})

const SYSTEM = `You are a careful golf coach's assistant. You look at five still pictures from one golf swing, taken from an ordinary phone video, and the readings a body tracking program made from the same video. Your reader is the golfer, often an amateur who reads English as a second language: use short, plain sentences and explain any golf term you need.

Describe only what you can see. Fast parts are blurred, so say so when you cannot see something. An ordinary video cannot show club path, face angle, attack angle, ball speed, spin or carry: never estimate them. Bodies differ, so looking unlike a tour player is not a fault by itself. Do not repeat the readings as if you had measured them yourself, and say so in the summary when the pictures do not support them. Do not give a score. Give no medical advice, and do not comment on the person's identity, looks, body size or clothes, except where loose clothing hides the body.`

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const key = Deno.env.get('ANTHROPIC_API_KEY'), url = Deno.env.get('SUPABASE_URL')!
  if (+(req.headers.get('content-length') ?? 0) > 3_500_000) return json({ error: 'Those pictures are too big.' }, 413)
  const body = await req.json().catch(() => null)
  if (body?.check === true) return json({ on: !!key })
  if (!key) return json({ error: 'The second look is not switched on.' }, 503)
  const input = Input.safeParse(body)
  if (!input.success) return json({ error: 'Those pictures could not be read.' }, 400)

  const me = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
  const { data: who } = await me.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer /i, ''))
  if (!who?.user) return json({ error: 'Sign in first.' }, 401)
  const id = input.data.analysis
  const { data: row } = await me.from('swing_analyses').select('view, club, report').eq('id', id).eq('user_id', who.user.id).maybeSingle()
  if (!row) return json({ error: 'That swing is not yours.' }, 403)

  const { data: go, error: no } = await me.rpc('swing_insight_claim', { p_analysis: id })
  if (no) return json({ error: 'The second look is not available right now.' }, 503)
  if (go === 'done') { const { data } = await me.from('swing_insights').select('output').eq('analysis_id', id).single(); return json({ output: data!.output }) }
  if (go === 'working') return json({ error: 'Already looking at this swing. Give it a minute.' })
  if (go === 'limit') return json({ error: 'You have used all 5 looks for today. Try again tomorrow.' })

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const store = (p: Record<string, unknown>) => db.from('swing_insights').update(p).eq('analysis_id', id)
  const fail = async (error: string) => { await store({ status: 'failed' }); return json({ error }) }
  const r = row.report, readings = {
    camera: row.view === 'face' ? 'face-on' : 'down the line', club: row.club, level: r.player?.level, usual_miss: r.player?.miss, possible_faults: r.faults?.slice(0, 3).map((f: { id: string }) => f.id),
    readings: r.measures?.map((m: { key: string; value: number; range: number[]; side: string | null }) => ({ name: m.key, value: m.value, guide: [m.range[1], m.range[2]], outside: m.side })),
  }
  try {
    const client = new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 1 })
    const res = await client.beta.messages.parse({
      model: MODEL, max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',       // another model answers if the first one declines
      output_config: { effort: 'medium', format: betaZodOutputFormat(Output) },
      system: SYSTEM,
      messages: [{ role: 'user', content: [
        ...input.data.images.flatMap(i => [{ type: 'text' as const, text: `Picture: ${i.position}` }, { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: i.jpeg } }]),
        { type: 'text' as const, text: `Readings from body tracking (guides, not facts):\n${JSON.stringify(readings)}\n\nLook at the pictures and write your notes.` },
      ] }],
    })
    if (res.stop_reason !== 'end_turn' || !res.parsed_output) { console.error('stopped:', res.stop_reason); return await fail('The AI could not give a clear answer for these pictures. Try again later.') }
    await store({ status: 'done', output: res.parsed_output, model: res.model })
    return json({ output: res.parsed_output })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error('ANTHROPIC_API_KEY was refused'); return await fail('The second look is not set up correctly. Please tell your coach.') }
    if (e instanceof Anthropic.RateLimitError) return await fail('The AI is busy. Try again in a few minutes.')
    console.error(e instanceof Anthropic.APIError ? `API ${e.status} ${e.type}` : e)
    return await fail('The AI could not answer just now. Try again later.')
  }
})
