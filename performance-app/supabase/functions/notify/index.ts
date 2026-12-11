// PinOrbit — `notify` Edge Function (Supabase). Sends phone notifications.
//
// Deploy: Supabase → Edge Functions → Deploy a new function → Via Editor →
// name it `notify`, paste this whole file, Deploy. Then turn OFF "Verify JWT"
// (Enforce JWT Verification) for this function. Nothing else to set: it uses
// the database address Supabase gives every function (SUPABASE_DB_URL) and
// makes its own notification keys the first time it runs.
//
// Who may call it:
//   GET              → the public notification key (the app needs it to subscribe).
//   POST {type, id…} → sent by the database triggers in 005_notifications.sql and
//     006_coaching_programme.sql.
//     The function never trusts the message itself: it reads the row again,
//     checks it is recent, and records each event in push_sent so it is sent once.
//
// Web Push (RFC 8291 message encryption + RFC 8292 VAPID) is done with Web
// Crypto only, so there are no extra libraries to break.

import postgres from 'npm:postgres@3.4.5'

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3 })

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

/* ------------------------------ bytes ------------------------------ */

const enc = new TextEncoder()
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0))
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) (out.set(p, i), (i += p.length))
  return out
}
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/* ------------------------------ keys ------------------------------ */

interface Vapid { publicKey: string; privateKey: CryptoKey }
let vapid: Vapid | null = null

/** The VAPID key pair, made once and kept in push_keys. */
async function getVapid(): Promise<Vapid> {
  if (vapid) return vapid
  let [row] = await sql`select public_key, private_jwk from public.push_keys where id = 1`
  if (!row) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const pub = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    await sql`insert into public.push_keys (id, public_key, private_jwk) values (1, ${pub}, ${sql.json(jwk as Record<string, string>)}) on conflict (id) do nothing`
    ;[row] = await sql`select public_key, private_jwk from public.push_keys where id = 1`
  }
  const jwk = typeof row.private_jwk === 'string' ? JSON.parse(row.private_jwk) : row.private_jwk
  const privateKey = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  vapid = { publicKey: row.public_key as string, privateKey }
  return vapid
}

/* ---------------------------- web push ---------------------------- */

/** RFC 8291 aes128gcm: encrypts `payload` for one subscription. */
async function encryptPayload(payload: Uint8Array, p256dh: string, auth: string, salt = crypto.getRandomValues(new Uint8Array(16)), local?: CryptoKeyPair) {
  const uaPublic = unb64url(p256dh)
  const authSecret = unb64url(auth)
  const as = local ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256))

  const prkKey = await hmac(authSecret, ecdh)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16)
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12)

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))))
  const rs = new Uint8Array([0, 0, 16, 0]) // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher)
}

/** RFC 8292 VAPID header for the push service that owns `endpoint`. */
async function vapidHeader(endpoint: string, v: Vapid) {
  const aud = new URL(endpoint).origin
  const head = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const body = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://miygolf.github.io/performance/' })))
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.privateKey, enc.encode(`${head}.${body}`)))
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${v.publicKey}`
}

interface Message { title: string; body: string; url: string; tag: string }
interface Sub { endpoint: string; p256dh: string; auth: string }

async function pushOne(sub: Sub, msg: Message, v: Vapid) {
  const body = await encryptPayload(enc.encode(JSON.stringify(msg)), sub.p256dh, sub.auth)
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(sub.endpoint, v), TTL: String(3 * 24 * 3600), Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
    body,
  })
  await res.body?.cancel()
  return res.status
}

/** Sends `msg` to every phone of every user in `userIds`; forgets phones the push service no longer knows. */
async function sendTo(userIds: string[], msg: Message) {
  if (!userIds.length) return { phones: 0, sent: 0 }
  const subs = await sql<Sub[]>`select endpoint, p256dh, auth from public.push_subscriptions where user_id = any(${userIds}::uuid[])`
  if (!subs.length) return { phones: 0, sent: 0 }
  const v = await getVapid()
  let sent = 0
  await Promise.all(
    subs.map(async s => {
      try {
        const status = await pushOne(s, msg, v)
        if (status >= 200 && status < 300) sent++
        else if (status === 404 || status === 410) await sql`delete from public.push_subscriptions where endpoint = ${s.endpoint}`
        else console.warn('push failed', status, new URL(s.endpoint).host)
      } catch (e) {
        console.warn('push error', String(e))
      }
    }),
  )
  return { phones: subs.length, sent }
}

/* ----------------------------- events ----------------------------- */

const FRESH = "now() - interval '15 minutes'"
const once = async (key: string) => (await sql`insert into public.push_sent (key) values (${key}) on conflict do nothing returning key`).length > 0
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

interface Hole { par: number; strokes: number | null }
function scoreLine(data: { courseName?: string; holes?: Hole[]; holesCount?: number }) {
  const played = (data.holes ?? []).filter(h => h.strokes != null)
  const strokes = played.reduce((n, h) => n + (h.strokes ?? 0), 0)
  const toPar = strokes - played.reduce((n, h) => n + h.par, 0)
  const rel = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : String(toPar)
  const holes = played.length === (data.holesCount ?? played.length) ? `${played.length} holes` : `${played.length} of ${data.holesCount} holes`
  return played.length ? `${data.courseName || 'Round'} · ${strokes} (${rel}) · ${holes}` : data.courseName || 'Round'
}

async function handleEvent(e: Record<string, unknown>) {
  const uuid = (x: unknown) => (typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x) ? x : null)

  if (e.type === 'note') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    // A new lesson or comment, a booked (planned) lesson, or a planned lesson now written up.
    const [n] = await sql`select student_id, kind, title, body, coach_name, coalesce(to_jsonb(cn) ->> 'status', 'done') as status, note_date::text as day, created_at > ${sql.unsafe(FRESH)} as new
      from public.coach_notes cn where id = ${id} and updated_at > ${sql.unsafe(FRESH)}`
    if (!n) return { skipped: 'old' }
    const status = n.status as string
    // The lesson changed again before this call arrived: the newer call speaks for it.
    if (typeof e.status === 'string' && e.status !== status) return { skipped: 'changed' }
    if (!(await once(n.new && status !== 'done' ? `note:${id}` : `note:${id}:${status}`))) return { skipped: 'sent' }
    if (status === 'cancelled') return { skipped: 'cancelled' }
    const coach = (n.coach_name as string) || 'your coach'
    const Coach = coach[0].toUpperCase() + coach.slice(1)
    if (status === 'planned') {
      return sendTo([n.student_id], { title: `Lesson booked with ${coach}`, body: clip(`${n.day}${n.title ? ' · ' + n.title : ''}`, 140), url: 'coaching', tag: 'note-' + id })
    }
    const lesson = n.kind === 'lesson'
    return sendTo([n.student_id], {
      title: lesson ? (n.new ? `New lesson from ${coach}` : `${Coach} wrote up your lesson`) : `${Coach} commented on your round`,
      body: clip(lesson ? (n.title as string) || (n.body as string) || 'Open the app to read it.' : (n.body as string) || 'Open the app to read it.', 140),
      url: 'coaching',
      tag: 'note-' + id,
    })
  }

  if (e.type === 'drill') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [d] = await sql`select student_id, title, coach_name, attempts, goal, per_week from public.practice_drills where id = ${id} and created_at > ${sql.unsafe(FRESH)}`
    if (!d || !(await once('drill:' + id))) return { skipped: 'old or sent' }
    const target = d.attempts ? ` · target ${d.goal ?? '–'} of ${d.attempts}` : ''
    return sendTo([d.student_id], { title: `New practice from ${(d.coach_name as string) || 'your coach'}`, body: clip(`${d.title}${target} · ${d.per_week}× a week`, 140), url: 'coaching', tag: 'drill-' + id })
  }

  if (e.type === 'practice') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [l] = await sql`
      select l.student_id, l.coach_id, l.made, l.attempts, l.video <> '' as video, d.title, coalesce(p.full_name, '') as name
      from public.practice_logs l join public.practice_drills d on d.id = l.drill_id left join public.profiles p on p.id = l.student_id
      where l.id = ${id} and l.created_at > ${sql.unsafe(FRESH)}
        and exists (select 1 from public.coach_links k where k.coach_id = l.coach_id and k.student_id = l.student_id)`
    if (!l || !(await once('practice:' + id))) return { skipped: 'old, unlinked or sent' }
    const score = l.made != null && l.attempts ? ` · ${l.made} of ${l.attempts} (${Math.round((100 * l.made) / l.attempts)}%)` : ''
    return sendTo([l.coach_id], { title: `${(l.name as string) || 'A student'} logged practice${l.video ? ' with a video' : ''}`, body: clip(`${l.title}${score}`, 140), url: `coaching/students/${l.student_id}?tab=practice`, tag: 'practice-' + l.student_id })
  }

  if (e.type === 'review') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [l] = await sql`
      select l.student_id, l.feedback, d.title, d.coach_name, extract(epoch from l.reviewed_at)::bigint as at
      from public.practice_logs l join public.practice_drills d on d.id = l.drill_id
      where l.id = ${id} and l.reviewed_at > ${sql.unsafe(FRESH)} and l.feedback <> ''`
    if (!l || !(await once(`review:${id}:${l.at}`))) return { skipped: 'old or sent' }
    return sendTo([l.student_id], { title: `${(l.coach_name as string) || 'Your coach'} reviewed your practice`, body: clip(`${l.title}: ${l.feedback}`, 140), url: 'coaching', tag: 'review-' + id })
  }

  if (e.type === 'assessment') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [a] = await sql`select student_id, kind, coach_name from public.player_assessments where id = ${id} and created_at > ${sql.unsafe(FRESH)}`
    if (!a || !(await once('assessment:' + id))) return { skipped: 'old or sent' }
    return sendTo([a.student_id], { title: `${a.kind === 'initial' ? 'Your first assessment' : 'New assessment'} from ${(a.coach_name as string) || 'your coach'}`, body: 'See your skill scores and what to work on next.', url: 'coaching', tag: 'assessment-' + id })
  }

  if (e.type === 'round') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [r] = await sql`
      select r.user_id, r.data, coalesce(p.full_name, '') as name from public.rounds r left join public.profiles p on p.id = r.user_id
      where r.id = ${id} and r.status = 'complete' and not r.deleted and r.synced_at > ${sql.unsafe(FRESH)}`
    if (!r) return { skipped: 'old' }
    const coaches = (await sql`select coach_id from public.coach_links where student_id = ${r.user_id}`).map(x => x.coach_id as string)
    if (!coaches.length || !(await once('round:' + id))) return { skipped: 'no coach or sent' }
    return sendTo(coaches, { title: `${(r.name as string) || 'A student'} finished a round`, body: scoreLine(r.data), url: `coaching/students/${r.user_id}`, tag: 'round-' + id })
  }

  if (e.type === 'link') {
    const coach = uuid(e.coach_id)
    const student = uuid(e.student_id)
    if (!coach || !student) return { skipped: 'bad id' }
    const [l] = await sql`
      select extract(epoch from l.created_at)::bigint as at, coalesce(p.full_name, '') as name from public.coach_links l left join public.profiles p on p.id = l.student_id
      where l.coach_id = ${coach} and l.student_id = ${student} and l.created_at > ${sql.unsafe(FRESH)}`
    if (!l || !(await once(`link:${coach}:${student}:${l.at}`))) return { skipped: 'old or sent' }
    return sendTo([coach], { title: 'New student connected', body: `${(l.name as string) || 'A new student'} is now sharing their rounds with you.`, url: 'coaching', tag: 'link-' + student })
  }

  if (e.type === 'test') {
    const id = uuid(e.id)
    if (!id) return { skipped: 'bad id' }
    const [t] = await sql`select user_id from public.push_tests where id = ${id} and created_at > now() - interval '2 minutes'`
    if (!t || !(await once('test:' + id))) return { skipped: 'old or sent' }
    return sendTo([t.user_id], { title: 'PinOrbit notifications are on', body: 'You will get a message like this when your coach or students add something new.', url: 'profile', tag: 'test' })
  }

  return { skipped: 'unknown type' }
}

async function tidy() {
  if (Math.random() < 0.05) {
    await sql`delete from public.push_sent where created_at < now() - interval '30 days'`
    await sql`delete from public.push_tests where created_at < now() - interval '1 day'`
  }
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    if (req.method === 'GET') return json({ publicKey: (await getVapid()).publicKey })
    if (req.method !== 'POST') return json({ error: 'method' }, 405)
    const e = await req.json().catch(() => null)
    if (!e || typeof e !== 'object') return json({ error: 'bad body' }, 400)
    const result = await handleEvent(e as Record<string, unknown>)
    await tidy()
    return json(result)
  } catch (err) {
    console.error(err)
    return json({ error: 'failed' }, 500)
  }
}

Deno.serve(handle)
