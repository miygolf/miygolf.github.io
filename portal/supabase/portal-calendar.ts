// MIY Golf Coach Portal and Nusa Planner — `portal-calendar` Edge Function (Supabase).
// The browser may not read Google's iCal address itself, so this reads it for the signed-in person and
// hands back the events. Nothing is stored or logged here: the link and the events pass straight through.
// The portal asks for what makes the coach busy. The planner sends full: true and also gets events marked
// "free" (Google marks all-day events so by itself), the place, and a longer time ahead.
import ICAL from 'npm:ical.js@2.2.1'
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const URL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/
// the lesson calendars of the two academies (nusa-academy /api/calendar/feed), nothing else on those sites
const FEED_RE = /^https:\/\/www\.(nusagolf|riisegolfacademy)\.com\/api\/calendar\/feed\/[A-Za-z0-9_-]{16,128}\.ics$/
const DAY = 86_400_000
const BACK_DAYS = 31
const AHEAD_DAYS = 120
const MAX_BYTES = 8_000_000
const MAX_STEPS = 20000
const MAX_EVENTS = 1500
const FULL_AHEAD_DAYS = 400
const FULL_MAX_EVENTS = 3000

function tzOffsetMs(utcMs: number, tz: string): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(new Date(utcMs))) p[x.type] = x.value
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000
}
// Dates without a time and "floating" times belong to the coach's own zone.
function instant(t: any, tz: string): number {
  if (!(t.isDate || t.zone === ICAL.Timezone.localTimezone)) return t.toUnixTime() * 1000
  const guess = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)
  return guess - tzOffsetMs(guess - tzOffsetMs(guess, tz), tz)
}
const day = (t: any) => `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`

// s/e are instants, or plain dates (end not included) for all-day events.
// Only with full: p is the place, f marks an event that does not make the person busy.
export interface Ev { t: string; s: string; e: string; all?: 1; p?: string; f?: 1 }

export function parseEvents(text: string, opts: { tz: string; now: Date; owner?: string; full?: boolean }): Ev[] {
  const { tz, owner = '', full = false } = opts
  const from = opts.now.getTime() - BACK_DAYS * DAY
  const until = opts.now.getTime() + (full ? FULL_AHEAD_DAYS : AHEAD_DAYS) * DAY
  const root = new ICAL.Component(ICAL.parse(text))
  for (const z of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(z) } catch { /* unreadable zone: its events fall back to floating */ }
  }

  // Cancelled, "free" and declined events do not make the coach busy.
  const free = (c: any) => String(c.getFirstPropertyValue('transp') ?? '').toUpperCase() === 'TRANSPARENT'
  const ignorable = (c: any) => {
    if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return true
    if (!full && free(c)) return true
    // what the planner itself sent to Google (planner/js/ics.js) is in the planner already
    if (full && /@miyplanner$/i.test(String(c.getFirstPropertyValue('uid') ?? ''))) return true
    return !!owner && c.getAllProperties('attendee').some((a: any) =>
      String(a.getFirstValue() ?? '').toLowerCase().replace(/^mailto:/, '') === owner && String(a.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED')
  }

  const out: Array<Ev & { at: number }> = []
  const consider = (item: any, start: any, end: any) => {
    if (!start || ignorable(item.component)) return
    const s = instant(start, tz)
    let e = end ? instant(end, tz) : s
    if (e <= s) { if (start.isDate) e = s + DAY; else if (!full) return; else e = s }
    if (e <= from || s >= until) return
    const p = full ? String(item.location ?? '').trim().slice(0, 120) : ''
    const more = { ...(p ? { p } : {}), ...(full && free(item.component) ? { f: 1 as const } : {}) }
    const t = String(item.summary ?? '').trim().slice(0, 80) || 'Busy'
    if (!start.isDate) return void out.push({ t, s: new Date(s).toISOString(), e: new Date(e).toISOString(), ...more, at: s })
    let last = end && instant(end, tz) > s ? end : null
    if (!last) { last = start.clone(); last.adjust(1, 0, 0, 0) }
    out.push({ t, s: day(start), e: day(last), all: 1, ...more, at: s })
  }

  const masters = new Map<string, any>()
  const exceptions = new Map<string, any[]>()
  const singles: any[] = []
  for (const comp of root.getAllSubcomponents('vevent')) {
    let ev: any
    // exceptions: [] because it would otherwise look through the whole calendar for every event, and take the
    // moved rounds of other series for its own; they are put with their own series below
    try { ev = new ICAL.Event(comp, { exceptions: [] }) } catch { continue }
    if (!ev.startDate) continue
    if (ev.isRecurrenceException()) exceptions.set(ev.uid, [...(exceptions.get(ev.uid) ?? []), ev])
    else if (ev.isRecurring()) masters.set(ev.uid, ev)
    else singles.push(ev)
  }
  for (const [uid, list] of exceptions) if (!masters.has(uid)) singles.push(...list)

  for (const ev of singles) consider(ev, ev.startDate, ev.endDate)
  for (const [uid, master] of masters) {
    for (const ex of exceptions.get(uid) ?? []) { try { master.relateException(ex) } catch { /* ignore a broken change */ } }
    const it = master.iterator()
    // long past rounds need no closer look, unless one of them may have been moved
    const len = exceptions.has(uid) ? Infinity : Math.max(DAY, master.duration.toSeconds() * 1000)
    let next: any
    for (let steps = 0; steps < MAX_STEPS && (next = it.next()); steps++) {
      const at = instant(next, tz)
      if (at >= until) break
      if (at + len <= from) continue
      const d = master.getOccurrenceDetails(next)
      consider(d.item, d.startDate, d.endDate)
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, full ? FULL_MAX_EVENTS : MAX_EVENTS).map(({ at: _, ...ev }) => ev)
}

class Friendly extends Error {}

async function fetchIcs(url: string, who = 'Google'): Promise<string> {
  let r: Response
  try {
    r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12_000), headers: { Accept: 'text/calendar' } })
  } catch {
    throw new Friendly(`${who} did not answer in time. It will try again.`)
  }
  if (who !== 'Google' && (r.status >= 300 && r.status < 500)) throw new Friendly('This link does not work any more. Make a new one in your academy account and paste it here.')
  if (r.status >= 300 && r.status < 400) throw new Friendly('Google moved the link. Copy the secret address in iCal format again.')
  if ([401, 403, 404, 410].includes(r.status)) throw new Friendly('Google says this link does not work any more. Copy the secret address again (it changes if you reset it).')
  if (!r.ok) throw new Friendly(`${who} answered with an error (${r.status}).`)
  const reader = r.body?.getReader()
  if (!reader) throw new Friendly(`${who} sent an empty answer.`)
  const dec = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BYTES) { await reader.cancel(); throw new Friendly('The calendar is too big to read.') }
    text += dec.decode(value, { stream: true })
  }
  text += dec.decode()
  if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new Friendly(who === 'Google' ? 'Google did not send a calendar. Copy the secret address in iCal format again.' : 'That link did not send a calendar.')
  return text
}

export async function handle(req: Request, getUserId: (token: string) => Promise<string | null>): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only.' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token || !(await getUserId(token))) return json({ error: 'Sign in first.' }, 401)
  let body: any
  try { body = await req.json() } catch { return json({ error: 'Bad request.' }, 400) }
  const url = typeof body?.url === 'string' ? body.url : ''
  const feed = FEED_RE.test(url)
  if (!feed && !URL_RE.test(url)) return json({ error: 'That is not a Google Calendar secret address.' }, 400)
  let tz = typeof body?.tz === 'string' ? body.tz : ''
  try { new Intl.DateTimeFormat('en', { timeZone: tz || 'x' }) } catch { tz = 'Asia/Kuala_Lumpur' }
  try {
    const text = await fetchIcs(url, feed ? 'The academy' : 'Google')
    let owner = ''
    if (!feed) try { owner = decodeURIComponent(url.split('/ical/')[1].split('/')[0]).toLowerCase() } catch { /* keep empty */ }
    let events: Ev[]
    try { events = parseEvents(text, { tz, now: new Date(), owner, full: body?.full === true }) } catch { throw new Friendly('Could not understand the calendar.') }
    return json({ events })
  } catch (e) {
    // never echo raw errors: they could carry the secret link
    return json({ error: e instanceof Friendly ? e.message : 'Could not read the calendar.' }, 502)
  }
}

// @ts-ignore: only exists inside Supabase's Edge runtime
if (typeof Deno !== 'undefined') {
  // @ts-ignore
  const env = (k: string) => Deno.env.get(k)!
  const auth = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
  const who = async (t: string) => { const { data, error } = await auth.auth.getUser(t); return error ? null : data.user?.id ?? null }
  // @ts-ignore
  Deno.serve((req: Request) => handle(req, who).catch(() => json({ error: 'Something went wrong. Try again.' }, 500)))
}
