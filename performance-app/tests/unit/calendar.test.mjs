// Unit tests for the sync-calendar Edge Function: reading a Google-style calendar feed, and who may call it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { genCalendarFn } from './gen-fn.mjs'
const { parseBusy, handle } = await import(genCalendarFn())

const NOW = new Date('2026-12-18T00:00:00Z') // a Friday
const TZ = 'Asia/Kuala_Lumpur'
const KL_ZONE = `BEGIN:VTIMEZONE
TZID:Asia/Kuala_Lumpur
X-LIC-LOCATION:Asia/Kuala_Lumpur
BEGIN:STANDARD
TZOFFSETFROM:+0800
TZOFFSETTO:+0800
TZNAME:+08
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`
const ev = (lines) => `BEGIN:VEVENT\r\n${lines.trim().replace(/\n/g, '\r\n')}\r\nEND:VEVENT`
const cal = (...events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\r\n${KL_ZONE.replace(/\n/g, '\r\n')}\r\n${events.join('\r\n')}\r\nEND:VCALENDAR\r\n`
const busy = (text, o = {}) => parseBusy(text, { tz: TZ, now: NOW, ...o })
const starts = (b) => b.map((x) => x.s)
const span = (b, s) => b.find((x) => x.s === s)

test('a timed event in UTC and one in the coach time zone give the same hour', () => {
  const b = busy(cal(
    ev('UID:a1\nDTSTART:20261220T020000Z\nDTEND:20261220T030000Z\nSUMMARY:Secret meeting'),
    ev('UID:a2\nDTSTART;TZID=Asia/Kuala_Lumpur:20261222T100000\nDTEND;TZID=Asia/Kuala_Lumpur:20261222T110000\nSUMMARY:Dentist'),
  ))
  assert.deepEqual(b, [
    { s: '2026-12-20T02:00:00.000Z', e: '2026-12-20T03:00:00.000Z' },
    { s: '2026-12-22T02:00:00.000Z', e: '2026-12-22T03:00:00.000Z' },
  ])
})

test('only start and end times come out, never titles', () => {
  const b = busy(cal(ev('UID:a1\nDTSTART:20261220T020000Z\nDTEND:20261220T030000Z\nSUMMARY:Secret meeting\nLOCATION:Somewhere\nDESCRIPTION:private notes')))
  assert.deepEqual(Object.keys(b[0]).sort(), ['e', 's'])
  assert.ok(!JSON.stringify(b).includes('Secret'))
})

test('an all-day event that is busy blocks the whole day in the coach time zone; a free one is ignored', () => {
  const b = busy(cal(
    ev('UID:d1\nDTSTART;VALUE=DATE:20261221\nDTEND;VALUE=DATE:20261222\nTRANSP:OPAQUE\nSUMMARY:Away'),
    ev('UID:d2\nDTSTART;VALUE=DATE:20261223\nDTEND;VALUE=DATE:20261224\nTRANSP:TRANSPARENT\nSUMMARY:Public holiday'),
  ))
  assert.deepEqual(b, [{ s: '2026-12-20T16:00:00.000Z', e: '2026-12-21T16:00:00.000Z' }]) // 21 Dec 00:00 KL to 22 Dec 00:00 KL
})

test('floating times (no zone) are read in the coach time zone', () => {
  const b = busy(cal(ev('UID:f1\nDTSTART:20261222T090000\nDTEND:20261222T100000')))
  assert.deepEqual(b, [{ s: '2026-12-22T01:00:00.000Z', e: '2026-12-22T02:00:00.000Z' }])
})

test('DURATION instead of DTEND works', () => {
  const b = busy(cal(ev('UID:u1\nDTSTART:20261220T020000Z\nDURATION:PT90M')))
  assert.deepEqual(b, [{ s: '2026-12-20T02:00:00.000Z', e: '2026-12-20T03:30:00.000Z' }])
})

test('cancelled, declined and this-app lessons are not busy', () => {
  const b = busy(cal(
    ev('UID:c1\nDTSTART:20261220T020000Z\nDTEND:20261220T030000Z\nSTATUS:CANCELLED'),
    ev('UID:c2\nDTSTART:20261221T020000Z\nDTEND:20261221T030000Z\nATTENDEE;PARTSTAT=DECLINED;CN=Iqbal:mailto:iqbal@example.com\nATTENDEE;PARTSTAT=ACCEPTED:mailto:other@example.com'),
    ev('UID:c3\nDTSTART:20261222T020000Z\nDTEND:20261222T030000Z\nDESCRIPTION:Booked in NGShot. ngshot-booking:7a1b'),
    ev('UID:c4\nDTSTART:20261223T020000Z\nDTEND:20261223T030000Z\nATTENDEE;PARTSTAT=DECLINED:mailto:someone-else@example.com'),
  ), { ownerEmail: 'iqbal@example.com' })
  assert.deepEqual(starts(b), ['2026-12-23T02:00:00.000Z']) // someone else declining does not free the coach
})

test('events in the past or beyond 120 days are left out; one running now is cut at now', () => {
  const b = busy(cal(
    ev('UID:p1\nDTSTART:20261201T020000Z\nDTEND:20261201T030000Z'),
    ev('UID:p2\nDTSTART:20270601T020000Z\nDTEND:20270601T030000Z'),
    ev('UID:p3\nDTSTART:20261217T230000Z\nDTEND:20261218T010000Z'),
  ))
  assert.deepEqual(b, [{ s: '2026-12-18T00:00:00.000Z', e: '2026-12-18T01:00:00.000Z' }])
})

test('overlapping and touching events are joined into one busy time', () => {
  const b = busy(cal(
    ev('UID:m1\nDTSTART:20261220T020000Z\nDTEND:20261220T030000Z'),
    ev('UID:m2\nDTSTART:20261220T023000Z\nDTEND:20261220T040000Z'),
    ev('UID:m3\nDTSTART:20261220T040000Z\nDTEND:20261220T050000Z'),
  ))
  assert.deepEqual(b, [{ s: '2026-12-20T02:00:00.000Z', e: '2026-12-20T05:00:00.000Z' }])
})

test('a weekly event: skipped date, moved copy, repeats until the 120-day limit', () => {
  const weekly = ev(`UID:w1
DTSTART;TZID=Asia/Kuala_Lumpur:20261105T190000
DTEND;TZID=Asia/Kuala_Lumpur:20261105T200000
RRULE:FREQ=WEEKLY;BYDAY=TH
EXDATE;TZID=Asia/Kuala_Lumpur:20261231T190000
SUMMARY:Squad`)
  const moved = ev(`UID:w1
RECURRENCE-ID;TZID=Asia/Kuala_Lumpur:20270107T190000
DTSTART;TZID=Asia/Kuala_Lumpur:20270108T200000
DTEND;TZID=Asia/Kuala_Lumpur:20270108T210000
SUMMARY:Squad (moved)`)
  const b = busy(cal(weekly, moved))
  const s = starts(b)
  assert.ok(s.includes('2026-12-24T11:00:00.000Z'), 'first Thursday after now')
  assert.ok(!s.includes('2026-12-31T11:00:00.000Z'), 'the skipped date is not busy')
  assert.ok(!s.includes('2027-01-07T11:00:00.000Z'), 'the original time of the moved copy is free')
  assert.ok(s.includes('2027-01-08T12:00:00.000Z'), 'the moved copy is busy at its new time')
  assert.ok(s.includes('2027-04-15T11:00:00.000Z'), 'repeats up to the limit')
  assert.ok(!s.includes('2027-04-22T11:00:00.000Z'), 'but not beyond it')
  assert.equal(b.length, 16)
  assert.equal(span(b, '2026-12-24T11:00:00.000Z').e, '2026-12-24T12:00:00.000Z')
})

test('a series that has already ended adds nothing; COUNT and UNTIL are respected', () => {
  const b = busy(cal(
    ev('UID:r1\nDTSTART:20261101T020000Z\nDTEND:20261101T030000Z\nRRULE:FREQ=DAILY;COUNT=10'),
    ev('UID:r2\nDTSTART:20261216T020000Z\nDTEND:20261216T030000Z\nRRULE:FREQ=DAILY;UNTIL=20261220T235959Z'),
  ))
  assert.deepEqual(starts(b), ['2026-12-18T02:00:00.000Z', '2026-12-19T02:00:00.000Z', '2026-12-20T02:00:00.000Z'])
})

test('a lone changed copy without its series is treated as a normal event', () => {
  const b = busy(cal(ev('UID:x1\nRECURRENCE-ID:20261220T020000Z\nDTSTART:20261220T030000Z\nDTEND:20261220T040000Z')))
  assert.deepEqual(b, [{ s: '2026-12-20T03:00:00.000Z', e: '2026-12-20T04:00:00.000Z' }])
})

test('garbage is refused instead of silently clearing the busy list', () => {
  assert.throws(() => busy('this is not a calendar'))
})

test('an empty calendar gives an empty list', () => {
  assert.deepEqual(busy(cal()), [])
})

/* ------------------------------- the handler ------------------------------- */

const COACH = '00000000-0000-0000-0000-0000000000c1'
const ALICE = '00000000-0000-0000-0000-00000000a11c'
const URL1 = 'https://calendar.google.com/calendar/ical/iqbal%40example.com/private-abc123/basic.ics'
const FEED = cal(ev('UID:a1\nDTSTART:20261220T020000Z\nDTEND:20261220T030000Z'))

// A fake database: answers the three queries the function makes and records what was applied.
function world({ links = [], claim = { st: 'claimed', url: URL1, zone: TZ }, feed = FEED, feedError = null } = {}) {
  const log = { applied: [], claims: [], fetched: [] }
  const sql = (strings, ...v) => {
    const q = strings.join('?')
    if (q.includes('from public.coach_links')) return Promise.resolve(links.some((l) => l[0] === v[0] && l[1] === v[1]) ? [{ '?column?': 1 }] : [])
    if (q.includes('calendar_claim')) { log.claims.push(v[1]); return Promise.resolve([claim]) }
    if (q.includes('calendar_apply')) { log.applied.push({ rows: v[2] === null ? null : JSON.parse(v[2]), error: v[3] }); return Promise.resolve([{ n: v[2] ? JSON.parse(v[2]).length : 0 }]) }
    throw new Error('unexpected query ' + q)
  }
  const deps = {
    sql,
    getUserId: async (t) => ({ coach: COACH, alice: ALICE, stranger: '00000000-0000-0000-0000-0000000000ee' })[t] ?? null,
    fetchIcs: async (u) => { log.fetched.push(u); if (feedError) throw feedError; return feed },
    now: () => NOW,
  }
  return { deps, log }
}
const call = (deps, token, body, method = 'POST') => handle(new Request('https://x/functions/v1/sync-calendar', { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined }), deps)

test('handler: signed-out and unknown tokens are refused', async () => {
  const { deps, log } = world()
  assert.equal((await call(deps, null, { coachId: COACH })).status, 401)
  assert.equal((await call(deps, 'nonsense', { coachId: COACH })).status, 401)
  assert.equal(log.fetched.length, 0)
})

test('handler: bad input is refused', async () => {
  const { deps } = world()
  assert.equal((await call(deps, 'coach', { coachId: 'not-a-uuid' })).status, 400)
  assert.equal((await call(deps, 'coach', {})).status, 400)
  assert.equal((await call(deps, 'coach', undefined, 'GET')).status, 405)
  assert.equal((await call(deps, 'coach', undefined, 'OPTIONS')).status, 200)
})

test('handler: a stranger or an unapproved student cannot trigger a read', async () => {
  const { deps, log } = world({ links: [] })
  const r = await call(deps, 'stranger', { coachId: COACH })
  assert.equal(r.status, 403)
  assert.equal((await call(deps, 'alice', { coachId: COACH })).status, 403)
  assert.equal(log.claims.length, 0)
  assert.equal(log.fetched.length, 0)
})

test('handler: the coach reads their calendar and the busy times are applied', async () => {
  const { deps, log } = world()
  const r = await call(deps, 'coach', { coachId: COACH })
  assert.deepEqual(await r.json(), { state: 'synced', busy: 1 })
  assert.deepEqual(log.fetched, [URL1])
  assert.deepEqual(log.applied[0].rows, [{ s: '2026-12-20T02:00:00.000Z', e: '2026-12-20T03:00:00.000Z' }])
  assert.equal(log.applied[0].error, null)
})

test('handler: an approved student may trigger a read (5 minute limit), the coach button uses 20 seconds', async () => {
  const w = world({ links: [[COACH, ALICE]] })
  assert.equal((await call(w.deps, 'alice', { coachId: COACH, force: true })).status, 200)
  assert.equal(w.log.claims[0], '5 minutes') // a student cannot force
  await call(w.deps, 'coach', { coachId: COACH, force: true })
  assert.equal(w.log.claims[1], '20 seconds')
  await call(w.deps, 'coach', { coachId: COACH })
  assert.equal(w.log.claims[2], '5 minutes')
})

test('handler: "fresh" and "none" do not touch Google', async () => {
  const fresh = world({ claim: { st: 'fresh' } })
  assert.deepEqual(await (await call(fresh.deps, 'coach', { coachId: COACH })).json(), { state: 'fresh' })
  assert.equal(fresh.log.fetched.length, 0)
  const none = world({ claim: { st: 'none' } })
  assert.deepEqual(await (await call(none.deps, 'coach', { coachId: COACH })).json(), { state: 'none' })
  assert.equal(none.log.fetched.length, 0)
})

test('handler: a link that is not Google Calendar is never fetched', async () => {
  for (const bad of ['http://calendar.google.com/calendar/ical/a%40b.com/private-abc/basic.ics', 'https://evil.example.com/calendar/ical/a%40b.com/private-abc/basic.ics', 'https://calendar.google.com.evil.com/calendar/ical/a%40b.com/private-abc/basic.ics', 'https://calendar.google.com/calendar/ical/a%40b.com/private-abc/basic.ics?x=1', 'http://169.254.169.254/latest/meta-data']) {
    const { deps, log } = world({ claim: { st: 'claimed', url: bad, zone: TZ } })
    const j = await (await call(deps, 'coach', { coachId: COACH })).json()
    assert.equal(j.state, 'error', bad)
    assert.equal(log.fetched.length, 0, bad)
    assert.equal(log.applied[0].rows, null)
  }
})

test('handler: when Google fails the reason is recorded, old busy times are kept, and the link is never echoed', async () => {
  const { deps, log } = world({ feedError: new Error(`boom ${URL1}`) })
  const r = await call(deps, 'coach', { coachId: COACH })
  const text = await r.text()
  assert.ok(!text.includes('private-abc123'))
  assert.equal(JSON.parse(text).state, 'error')
  assert.equal(log.applied.length, 1)
  assert.equal(log.applied[0].rows, null) // rows null means "keep what is stored"
  assert.ok(!String(log.applied[0].error).includes('private-abc123'))
})

test('handler: a feed that is not a calendar is an error, not an empty list', async () => {
  const { deps, log } = world({ feed: 'BEGIN:VCALENDAR\nGARBAGE' })
  const j = await (await call(deps, 'coach', { coachId: COACH })).json()
  assert.equal(j.state, 'error')
  assert.equal(log.applied[0].rows, null)
})
