// NGShot — `sync-calendar` Edge Function (Supabase). Reads the coach's Google Calendar so students cannot book over it.
//
// Deploy (phone friendly): Supabase → Edge Functions → Deploy a new function → Via Editor → name it exactly
// `sync-calendar`, paste this whole file, Deploy. If you are asked about "Verify JWT" / "Enforce JWT Verification",
// either setting works: the function checks the signed-in user itself. Nothing else to set: it uses the database
// address and keys Supabase gives every function. Needs the 010_calendar_busy.sql update in the database first.
//
// What it does, each time the app calls it (POST {coachId, force?}):
//   1. Checks who is calling: the coach, or a student the coach has approved. Nobody else.
//   2. Asks the database (calendar_claim) whether a read is due. At most one read per 5 minutes per coach
//      (the coach's own "Sync now" button: one per 20 seconds), so students opening the page cannot hammer Google.
//   3. Downloads the coach's private Google Calendar link (only https://calendar.google.com/calendar/ical/… links),
//      works out the busy times for the next 120 days (repeating events included) and keeps ONLY start and end times.
//      Titles, places and guests are thrown away here and never stored.
//   4. Gives them to the database (calendar_apply), which swaps the old list for the new one in one step.
// Free ("transparent") events, cancelled events, events the coach declined and the lessons this app added to the
// calendar itself (they carry an "ngshot-booking:" note) do not count as busy.

import ICAL from 'npm:ical.js@2.2.1'
import postgres from 'npm:postgres@3.4.5'
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const URL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/
const MARK = 'ngshot-booking:'
const HORIZON_DAYS = 120
const MAX_BYTES = 8_000_000
const MAX_STEPS = 20000
const MAX_INTERVALS = 5000

/* ------------------------------ time zones ------------------------------ */

// Offset (ms) of a time zone from UTC at a given instant.
function tzOffsetMs(utcMs: number, tz: string): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(new Date(utcMs))) p[x.type] = x.value
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000
}
// A wall-clock time in a zone ("2026-12-20 09:00 in Kuala Lumpur") as a UTC instant.
function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  let t = guess - tzOffsetMs(guess, tz)
  t = guess - tzOffsetMs(t, tz)
  return t
}
// Dates without a time (all-day) and "floating" times belong to the coach's own zone.
function instant(t: any, tz: string): number {
  if (t.isDate || t.zone === ICAL.Timezone.localTimezone) return wallToUtc(t.year, t.month, t.day, t.hour, t.minute, t.second, tz)
  return t.toUnixTime() * 1000
}

/* ------------------------------- parsing ------------------------------- */

const ownerOf = (url: string): string => {
  try { return decodeURIComponent(url.split('/ical/')[1].split('/')[0]).toLowerCase() } catch { return '' }
}

// Should this event be ignored (it does not make the coach busy)?
function ignorable(item: any, owner: string): boolean {
  const c = item.component
  if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return true
  if (String(c.getFirstPropertyValue('transp') ?? '').toUpperCase() === 'TRANSPARENT') return true
  if (String(c.getFirstPropertyValue('description') ?? '').includes(MARK)) return true
  if (owner) {
    for (const a of c.getAllProperties('attendee')) {
      const who = String(a.getFirstValue() ?? '').toLowerCase().replace(/^mailto:/, '')
      if (who === owner && String(a.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED') return true
    }
  }
  return false
}

export interface Busy { s: string; e: string }

// Turns the text of a Google Calendar feed into a short list of busy times (start/end only).
export function parseBusy(text: string, opts: { tz: string; now: Date; ownerEmail?: string }): Busy[] {
  const { tz } = opts
  const owner = opts.ownerEmail ?? ''
  const from = opts.now.getTime()
  const until = from + HORIZON_DAYS * 86_400_000
  const root = new ICAL.Component(ICAL.parse(text))
  for (const z of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(z) } catch { /* a zone we cannot read: its events fall back to UTC/floating */ }
  }

  const raw: Array<[number, number]> = []
  const consider = (item: any, start: any, end: any) => {
    if (!start || ignorable(item, owner)) return
    const s = instant(start, tz)
    let e = end ? instant(end, tz) : s
    if (e <= s) { if (start.isDate) e = s + 86_400_000; else return } // an instant, not a block of time
    if (e <= from || s >= until) return
    raw.push([Math.max(s, from), Math.min(e, until)])
  }

  const masters = new Map<string, any>()
  const exceptions = new Map<string, any[]>()
  const singles: any[] = []
  for (const comp of root.getAllSubcomponents('vevent')) {
    let ev: any
    try { ev = new ICAL.Event(comp) } catch { continue }
    if (!ev.startDate) continue
    if (ev.isRecurrenceException()) exceptions.set(ev.uid, [...(exceptions.get(ev.uid) ?? []), ev])
    else if (ev.isRecurring()) masters.set(ev.uid, ev)
    else singles.push(ev)
  }
  for (const [uid, list] of exceptions) if (!masters.has(uid)) singles.push(...list) // a lone changed copy is just an event

  for (const ev of singles) consider(ev, ev.startDate, ev.endDate)
  for (const [uid, master] of masters) {
    for (const ex of exceptions.get(uid) ?? []) { try { master.relateException(ex) } catch { /* ignore a broken change */ } }
    const it = master.iterator()
    let next: any
    for (let steps = 0; steps < MAX_STEPS && (next = it.next()); steps++) {
      if (instant(next, tz) >= until) break
      const d = master.getOccurrenceDetails(next)
      consider(d.item, d.startDate, d.endDate)
    }
  }

  // Sort and join overlapping or touching times, so the list stays short.
  raw.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const [s, e] of raw) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else merged.push([s, e])
  }
  return merged.slice(0, MAX_INTERVALS).map(([s, e]) => ({ s: new Date(s).toISOString(), e: new Date(e).toISOString() }))
}

/* -------------------------------- fetching -------------------------------- */

class Friendly extends Error {}

async function fetchIcs(url: string): Promise<string> {
  let r: Response
  try {
    r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12_000), headers: { Accept: 'text/calendar' } })
  } catch {
    throw new Friendly('Google did not answer in time. It will try again.')
  }
  if (r.status >= 300 && r.status < 400) throw new Friendly('Google moved the link. Copy the secret address in iCal format again.')
  if ([401, 403, 404, 410].includes(r.status)) throw new Friendly('Google says this link does not work any more. Copy the secret address again (it changes if you reset it).')
  if (!r.ok) throw new Friendly(`Google answered with an error (${r.status}).`)
  const reader = r.body?.getReader()
  if (!reader) throw new Friendly('Google sent an empty answer.')
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BYTES) { await reader.cancel(); throw new Friendly('The calendar is too big to read.') }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { all.set(c, at); at += c.length }
  const text = new TextDecoder().decode(all)
  if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new Friendly('Google did not send a calendar. Copy the secret address in iCal format again.')
  return text
}

/* -------------------------------- handler -------------------------------- */

export interface Deps {
  sql: any // postgres.js tagged template
  getUserId: (token: string) => Promise<string | null>
  fetchIcs: (url: string) => Promise<string>
  now: () => Date
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only.' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const uid = token ? await d.getUserId(token) : null
  if (!uid) return json({ error: 'Sign in first.' }, 401)

  let body: any
  try { body = await req.json() } catch { return json({ error: 'Bad request.' }, 400) }
  const coachId = typeof body?.coachId === 'string' ? body.coachId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(coachId)) return json({ error: 'Bad request.' }, 400)

  if (uid !== coachId) {
    const ok = await d.sql`select 1 from public.coach_links where coach_id = ${coachId}::uuid and student_id = ${uid}::uuid and status = 'approved'`
    if (ok.length === 0) return json({ error: 'Not allowed.' }, 403)
  }
  const minAge = uid === coachId && body?.force === true ? '20 seconds' : '5 minutes'
  const rows = await d.sql`select st, url, zone from public.calendar_claim(${coachId}::uuid, ${minAge}::interval)`
  const claim = rows[0]
  if (!claim || claim.st === 'none') return json({ state: 'none' })
  if (claim.st === 'fresh') return json({ state: 'fresh' })

  const url: string = claim.url
  try {
    if (!URL_RE.test(url)) throw new Friendly('That is not a Google Calendar link.')
    const text = await d.fetchIcs(url)
    let busy: Busy[]
    try { busy = parseBusy(text, { tz: claim.zone, now: d.now(), ownerEmail: ownerOf(url) }) } catch { throw new Friendly('Could not understand the calendar Google sent.') }
    const done = await d.sql`select public.calendar_apply(${coachId}::uuid, ${url}, ${JSON.stringify(busy)}::text::jsonb, ${null}::text) as n`
    return json({ state: 'synced', busy: done[0].n })
  } catch (e) {
    const msg = e instanceof Friendly ? e.message : 'Could not read the calendar.' // never echo raw errors to the app: they could carry the secret link
    if (!(e instanceof Friendly)) console.error('sync-calendar failed:', String((e as Error)?.message ?? e).split(url).join('[link]')) // for the Supabase function logs, link hidden
    await d.sql`select public.calendar_apply(${coachId}::uuid, ${url}, ${null}::jsonb, ${msg}::text)`
    return json({ state: 'error', error: msg })
  }
}

// @ts-ignore: only exists inside Supabase's Edge runtime
if (typeof Deno !== 'undefined') {
  // @ts-ignore
  const env = (k: string) => Deno.env.get(k)!
  const sql = postgres(env('SUPABASE_DB_URL'), { prepare: false, max: 2 })
  const auth = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
  const deps: Deps = {
    sql,
    getUserId: async (t) => { const { data, error } = await auth.auth.getUser(t); return error ? null : data.user?.id ?? null },
    fetchIcs,
    now: () => new Date(),
  }
  // @ts-ignore
  Deno.serve((req: Request) => handle(req, deps).catch(() => json({ error: 'Something went wrong. Try again.' }, 500)))
}
