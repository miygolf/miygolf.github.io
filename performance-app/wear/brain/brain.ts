import { answer, tell, wait } from './host'
import { all, onChange, wipe } from './dexie'
import { cloudConfigured, ended, giveCode, needsCode, session, signIn, signOut } from './supabase'
import { mutateRound, saveProfile } from '../../src/lib/db'
import { face } from '../../src/lib/face'
import { blanks } from '../../src/lib/games'
import { coursesNear, courseHoleCount, type CourseResult } from '../../src/lib/osm'
import { loadPin } from '../../src/lib/pins'
import type { GeoFix } from '../../src/lib/position'
import { checkPar, findCourseHole, finishRound, keepCourse, onlyNine, openHole, openShots, planOptions, playingOrder, rememberHole, saveGreen, startRound } from '../../src/lib/rounds'
import { noScore, pickUp, scoreName, stepPutts, stepScore } from '../../src/lib/score'
import { fmt, holeDone, roundTotals } from '../../src/lib/stats'
import { syncNow } from '../../src/lib/sync'
import type { Course, HoleScore, LatLng, Profile, Round, Units } from '../../src/lib/types'

/**
 * NGShot for Wear OS without the screen: it takes in taps, positions and time, and says what the screen shows.
 * Rounds, courses, scores and the sync are the phone's own files in src/lib. Kotlin (../app) only draws the answer.
 * The screens follow src/pages/Watch.tsx.
 */

/** One line of a list. */
export type Item =
  | { k: 'logo' }
  | { k: 'h1' | 'h2' | 'p' | 'warn' | 'total'; t: string }
  | { k: 'pill'; t: string; act: string; note?: string; main?: boolean; off?: boolean }
  | { k: 'cells'; cells: { t: string; sub: string; act: string; on: boolean }[] }
  | { k: 'input'; id: string; label: string; as: 'email' | 'password' | 'number'; value: string }
interface Edge { t: string; act: string; quiet: boolean }
export type Screen =
  /** `key` changes when it is another screen, so the list starts at the top again. */
  | { is: 'list'; key: string; items: Item[] }
  | { is: 'face'; hole: string; par: string; say: string; calm: boolean; lost: boolean; main: string; spoken: string; faint: boolean; front: string | null; back: string | null; button: { t: string; act: string; off: boolean; warn: boolean } | null; prev: boolean; next: boolean; edge: Edge }
  | { is: 'pars'; hole: string; edge: Edge }
  | { is: 'score'; hole: string; par: string; score: string; faint: boolean; name: string; putts: string; less: boolean; more: boolean; lessPutts: boolean; morePutts: boolean; edge: Edge }

/** A round started longer ago than this is offered, not opened by itself (hours). */
const TODAY = 12
/** How long a change waits, so a run of taps goes out together. */
const SOON = 6000
/** Without any position after this long the screen says so. */
const PATIENCE = 25_000

type View = null | 'menu' | 'score' | 'finish' | 'signin' | 'out'
const nav: { round: string | null; course: string | null; loop: string | null; hole: number | null; view: View; pick: string | null } = { round: null, course: null, loop: null, hole: null, view: null, pick: null }
const ui: { near: CourseResult[] | null; busy: string | null; error: string | null; armed: boolean } = { near: null, busy: null, error: null, armed: false }
const gps: { fix: GeoFix | null; status: string; asked: number } = { fix: null, status: 'idle', asked: 0 }
let visible = false

const text = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')
const rounds = () => all<Round>('rounds').filter(r => !r.deleted)
const active = () => rounds().filter(r => r.status === 'in_progress').sort((a, b) => b.playedAt.localeCompare(a.playedAt))[0]
const courses = () => all<Course>('courses').filter(c => !c.deleted && c.source !== 'sample').sort((a, b) => a.name.localeCompare(b.name))
const round = () => rounds().find(r => r.id === nav.round)
const course = () => {
  const id = round()?.courseId ?? nav.course
  return all<Course>('courses').find(c => c.id === id && !c.deleted)
}
const units = (): Units => all<Profile>('profile')[0]?.units ?? 'yards'
const loopNow = (c: Course) => c.loops.find(l => l.name === nav.loop && l.holes.length) ?? c.loops.find(l => l.holes.length)
const waitingCount = () => all('outbox').length
const thru = (r: Round) => {
  const t = roundTotals(r)
  return t.holesPlayed + t.picked ? `Thru ${t.holesPlayed + t.picked}${t.holesPlayed ? ` · ${t.strokes} (${fmt.toPar(t.toPar)})` : ''}` : 'No scores yet'
}

const h1 = (t: string): Item => ({ k: 'h1', t })
const h2 = (t: string): Item => ({ k: 'h2', t })
const p = (t: string): Item => ({ k: 'p', t })
const warn = (t: string): Item => ({ k: 'warn', t })
const pill = (t: string, act: string, more: { note?: string; main?: boolean; off?: boolean } = {}): Item => ({ k: 'pill', t, act, ...more })

// ---------------------------------------------------------------- The screens

/** What is on screen: the round or the distances of a course, and which hole. */
function here() {
  const r = round()
  const c = course()
  const loop = r || !c ? undefined : loopNow(c)
  const count = r ? r.holes.length : (loop?.holes.length ?? 0)
  const idx = Math.max(0, Math.min(count, nav.hole ?? 1) - 1)
  const h: HoleScore | undefined = r?.holes[idx]
  const ch = r ? findCourseHole(c, h?.loop, h?.ref) : loop?.holes[idx]
  const no = (i: number) => (r ? r.holes[i].number : loop!.holes[i].ref)
  return { r, c, loop, count, idx, h, ch, no, last: idx === count - 1 }
}
type Here = ReturnType<typeof here>

/** Playing or looking at distances: the GPS runs, also with the arm down. */
const onCourse = (o: Here) => !!o.c && (o.r ? o.r.status === 'in_progress' : !!o.loop)

function screen(): Screen {
  if (nav.view === 'signin') return signInList()
  if (nav.view === 'out') return outList()
  const o = here()
  if (o.r?.status === 'complete') return doneList(o.r)
  if (!o.r && !nav.course) return startList()
  if (!o.r && !o.loop) return { is: 'list', key: 'bare', items: [h1(o.c?.name ?? 'NGShot'), p('No holes on the map for this course.'), pill('Other courses', 'start')] }
  if (nav.view === 'menu') return menuList(o)
  if (nav.view === 'finish' && o.r) return finishList(o.r)
  const hole = `Hole ${o.no(o.idx)}`
  const par = o.h?.par ?? o.ch?.par
  const parText = par && !o.h?.guess ? `Par ${par}` : ''
  if (nav.view === 'score' && o.h) {
    const h = o.h
    const s = h.strokes
    const edge = { t: o.last ? 'Finish' : `Hole ${o.no(o.idx + 1)}`, act: o.last ? 'finish' : `hole ${o.idx + 2}`, quiet: !holeDone(h) }
    if (h.guess) return { is: 'pars', hole, edge }
    return {
      is: 'score', hole, par: parText, edge,
      score: String(s ?? (h.picked ? 'PU' : '–')),
      faint: s == null,
      name: s != null ? scoreName(s, h.par) : h.picked ? 'Picked up' : 'Score',
      putts: h.putts == null ? 'Putts' : `${h.putts} putt${h.putts === 1 ? '' : 's'}`,
      less: !(s != null && s <= 1),
      more: !(s != null && s >= 15),
      lessPutts: h.putts !== 0 && !h.picked,
      morePutts: !h.picked && !(h.putts != null && h.putts >= Math.min(6, s ?? 6)),
    }
  }
  const f = faceNow(o)
  const bare = !!o.c && !!o.ch && !f.goal
  return {
    is: 'face', hole, par: parText, say: f.say, calm: f.calm, lost: f.lost, main: f.main, spoken: f.spoken, faint: f.faint,
    front: o.c && !bare ? f.front : null,
    back: o.c && !bare ? f.back : null,
    button: f.jump != null ? { t: `On hole ${o.no(f.jump)}?`, act: `hole ${f.jump + 1}`, off: false, warn: true } : bare ? { t: ui.armed ? 'Tap again to save' : 'I’m on the green', act: 'green', off: !f.canSave, warn: false } : null,
    prev: o.idx > 0,
    next: !o.last,
    edge: o.h ? { t: o.h.strokes != null ? `Score ${o.h.strokes}` : o.h.picked ? 'Picked up' : 'Score', act: 'score', quiet: holeDone(o.h) } : { t: `Hole ${o.no(o.last ? 0 : o.idx + 1)}`, act: `hole ${o.last ? 1 : o.idx + 2}`, quiet: false },
  }
}

function faceNow(o: Here) {
  const now = Date.now()
  const age = gps.fix ? Math.max(0, Math.round((now - gps.fix.at) / 1000)) : 0
  const flag: LatLng | null = o.h ? (o.h.pin ?? null) : o.c && o.loop && o.ch ? loadPin(o.c.id, o.loop.name, o.ch.ref) : null
  return face({
    gps: { fix: gps.fix, status: gps.status === 'asking' && now - gps.asked > PATIENCE ? 'timeout' : gps.status, age, stale: age > 30 },
    mapped: !!o.c, ch: o.ch, flag, units: units(), order: o.r ? playingOrder(o.r, o.c, o.idx) : (o.loop?.holes ?? []), idx: o.idx,
  })
}

function startList(): Screen {
  const picked = courses().find(c => c.id === nav.pick)
  if (picked) {
    const plans = [...planOptions(picked, 18), ...planOptions(picked, 9)]
    return { is: 'list', key: `plans ${picked.id}`, items: [h1(picked.name), h2('Start a round'), ...plans.map((x, i) => pill(x.label, `plan ${i}`)), ...(courseHoleCount(picked) ? [h2('No score'), pill('Distances only', `course ${picked.id}`)] : [])] }
  }
  const items: Item[] = [{ k: 'logo' }, h1('NGShot')]
  const r = active()
  if (r) items.push(pill(r.courseName, `round ${r.id}`, { main: true, note: thru(r) }))
  if (ui.error) items.push(warn(ui.error))
  if (ui.busy) items.push(p(ui.busy))
  else {
    if (ui.near) items.push(h2(ui.near.length ? 'Near you' : 'No golf course found within 25 km'), ...ui.near.slice(0, 8).map((c, i) => pill(c.name, `near ${i}`, { note: `${(c.distance! / 1000).toFixed(1)} km` })))
    else items.push(pill('Courses near me', 'find', { main: !r }))
    const mine = courses()
    if (mine.length) items.push(h2('My courses'), ...mine.map(c => pill(c.name, `pick ${c.id}`, { note: courseHoleCount(c) ? `${courseHoleCount(c)} holes` : 'No holes on the map' })))
  }
  items.push(h2('Settings'))
  items.push(pill(`Distances in ${units()}`, 'units'))
  const s = session()
  if (s && !needsCode()) items.push(...account(), pill('Sign out', 'out', { note: s.user.email }))
  else items.push(pill(s ? 'Type your code' : ended() ? 'Sign in again' : 'Sign in', 'signin', { note: s ? 'To finish signing in' : 'Same rounds as on your phone' }))
  return { is: 'list', key: ui.near ? 'near' : 'start', items }
}

function menuList(o: Here): Screen {
  const { r, c, idx, h, loop } = o
  const cells = r
    ? r.holes.map(x => ({ t: x.number, sub: String(x.strokes ?? (x.picked ? 'PU' : '·')) }))
    : loop!.holes.map(x => ({ t: x.ref, sub: x.par ? `Par ${x.par}` : '·' }))
  const other = r ? [] : c!.loops.filter(l => l.holes.length && l !== loop)
  return {
    is: 'list', key: 'menu',
    items: [
      h1(r?.courseName ?? c!.name),
      ...(r ? [p(thru(r))] : []),
      pill(`Back to hole ${o.no(idx)}`, 'back', { main: true }),
      ...other.map(l => pill(l.name, `loop ${l.name}`)),
      h2('Go to hole'),
      { k: 'cells', cells: cells.map((x, i) => ({ t: String(x.t), sub: x.sub, act: `hole ${i + 1}`, on: i === idx })) },
      h2('This hole'),
      ...(h ? [holeDone(h) ? pill('Clear the score', 'clear') : pill('Pick up', 'pickup')] : []),
      pill(`Screen stays on: ${keepOn() ? 'yes' : 'no'}`, 'keepon', { note: 'Uses more battery' }),
      ...(r ? [pill('Finish round', 'finish')] : []),
      pill('Other course', 'start'),
      ...account(),
    ],
  }
}

/** Whether the phone gets what is typed here. */
function account(): Item[] {
  if (!session() || needsCode()) return [p('Saved on this watch only. Sign in to have it on your phone too.'), pill(session() ? 'Type your code' : 'Sign in', 'signin')]
  return [p(!waitingCount() ? 'Your phone has everything.' : navigator.onLine ? 'Sending to your phone…' : 'No internet. It is sent to your phone later.')]
}

/** What needs reading and choosing, such as a partner's missing score, is left to the phone. */
function finishList(r: Round): Screen {
  const nine = onlyNine(r)
  const open = openShots(r)
  const mine = r.holes.flatMap((h, i) => (holeDone(h) ? [] : [i]))
  const flight = blanks(r).some(b => b.id !== 'me')
  const t = roundTotals(r)
  const items: Item[] = [h1('Finish?'), { k: 'total', t: t.holesPlayed ? String(t.strokes) : '–' }, p(thru(r))]
  if (open.length || flight) items.push(warn(`${flight ? 'Someone in your flight has no score yet.' : `Hole ${open[0].number} has shots but no score.`} Finish this round on your phone.`))
  else if (nine != null) items.push(pill('Finish as 9 holes', `end ${nine}`, { main: true }), pill('Keep 18 holes', 'end'))
  else if (mine.length) {
    items.push(warn(`${mine.length === 1 ? `Hole ${r.holes[mine[0]].number} has` : `${mine.length} holes have`} no score, so this round will not count for your handicap.`))
    items.push(pill(`Score hole ${r.holes[mine[0]].number}`, `score ${mine[0] + 1}`, { main: true }), pill('Finish anyway', 'end'))
  } else items.push(pill('Finish round', 'end', { main: true }))
  return { is: 'list', key: 'finish', items: [...items, pill('Keep playing', 'back')] }
}

function doneList(r: Round): Screen {
  const t = roundTotals(r)
  return { is: 'list', key: 'done', items: [h1(r.courseName), { k: 'total', t: t.holesPlayed ? String(t.strokes) : '–' }, p(t.holesPlayed ? `${fmt.toPar(t.toPar)}${t.putts != null ? ` · ${t.putts} putts` : ''}` : 'No scores'), p('Round saved.'), ...account(), pill('Done', 'start', { main: true })] }
}

function signInList(): Screen {
  const code = needsCode()
  if (session() && !code) return { is: 'list', key: 'signed', items: [h1('Signed in'), p('Your rounds and courses come to this watch now, and scores typed here go to your phone.'), pill('Continue', 'back', { main: true })] }
  const items: Item[] = [h1(code ? 'Your code' : 'Sign in'), p(code ? '6 digits from your authenticator app.' : 'Once. The watch remembers it.')]
  if (ui.error) items.push(warn(ui.error))
  if (code) items.push({ k: 'input', id: 'code', label: 'Code', as: 'number', value: '' })
  else items.push({ k: 'input', id: 'email', label: 'Email', as: 'email', value: ended() ?? '' }, { k: 'input', id: 'password', label: 'Password', as: 'password', value: '' })
  return { is: 'list', key: code ? 'code' : 'signin', items: [...items, pill(ui.busy ?? (code ? 'Continue' : 'Sign in'), 'submit', { main: true, off: !!ui.busy }), pill('Not now', 'back')] }
}

/** A watch is lent and sold: signing out leaves nothing behind. */
function outList(): Screen {
  const left = waitingCount()
  return {
    is: 'list', key: 'out',
    items: [
      h1('Sign out?'),
      p('Rounds and courses are taken off this watch. They stay in your account.'),
      ...(left ? [warn('Some changes are not in your account yet and would be lost. Wait until the watch has internet.')] : []),
      pill('Stay signed in', 'back', { main: true }),
      pill(left ? 'Sign out anyway' : 'Sign out', 'signout'),
    ],
  }
}

// ---------------------------------------------------------------- What a tap does

const KEEP = 'ng.watchOn'
/** Off by itself: the app stays on the dimmed screen too, so the battery is not spent on light. */
const keepOn = () => localStorage.getItem(KEEP) === '1'

async function run(busy: string, fn: () => Promise<unknown>) {
  if (ui.busy) return
  ui.busy = busy
  ui.error = null
  draw()
  await fn().catch(e => (ui.error = text(e)))
  ui.busy = null
}

function open(id: string) {
  const r = rounds().find(x => x.id === id)
  if (r) Object.assign(nav, { round: id, course: null, loop: null, hole: openHole(r) + 1, view: null, pick: null })
}
const home = () => void ((ui.near = null), Object.assign(nav, { round: null, course: null, loop: null, hole: null, view: null, pick: null }))
function change(fn: (h: HoleScore) => Partial<HoleScore>) {
  const { r, idx } = here()
  if (!r) return
  tell('tick')
  return mutateRound(r.id, x => ({ ...x, holes: x.holes.map((h, i) => (i === idx ? { ...h, ...fn(h) } : h)) }))
}

function back() {
  ui.error = null
  if (nav.view) nav.view = null
  else if (nav.round || nav.course) home()
  else if (nav.pick) nav.pick = null
  else if (ui.near) ui.near = null
  else tell('exit')
}

async function act(what: string, typed: Record<string, string>) {
  const [verb, ...rest] = what.split(' ')
  const arg = rest.join(' ')
  const n = Number(arg)
  const o = here()
  if (verb !== 'green') ui.armed = false
  switch (verb) {
    case 'back': return back()
    case 'start': return home()
    case 'find':
      return run('Looking for courses around you…', async () => {
        const at = await wait<LatLng & { error?: string }>('where')
        if (at.error) throw new Error(at.error)
        ui.near = await coursesNear(at)
      })
    case 'near': {
      const c = ui.near?.[n]
      return c && run(`Getting ${c.name}…`, async () => void (nav.pick = (await keepCourse(c)).id))
    }
    case 'pick': return void (nav.pick = arg)
    case 'plan': {
      const c = courses().find(x => x.id === nav.pick)
      const plan = c && [...planOptions(c, 18), ...planOptions(c, 9)][n]
      return c && plan && run('Starting…', async () => open((await startRound({ course: c, plan, holesCount: plan.holesCount })).id))
    }
    case 'course': return void Object.assign(nav, { course: arg, round: null, loop: null, hole: 1, view: null, pick: null })
    case 'loop': return void Object.assign(nav, { loop: arg, hole: 1, view: null })
    case 'round': return open(arg)
    case 'menu': return void (nav.view = 'menu')
    case 'finish': return void (nav.view = 'finish')
    case 'signin': case 'out': return void ((ui.error = null), (nav.view = verb))
    case 'score': return void Object.assign(nav, { view: 'score', hole: n || nav.hole })
    case 'previous': case 'next': return act(`hole ${Math.max(1, Math.min(o.count, o.idx + (verb === 'next' ? 2 : 0)))}`, {})
    case 'hole':
      if (o.r) rememberHole(o.r.id, n - 1)
      return void Object.assign(nav, { view: null, hole: n })
    case 'step': return void (await change(h => stepScore(h, n as 1 | -1)))
    case 'putt': return void (await change(h => stepPutts(h, n as 1 | -1)))
    case 'par': return void (o.r && (tell('tick'), await checkPar(o.r, o.idx, n, o.c)))
    case 'clear': case 'pickup': await change(verb === 'clear' ? noScore : pickUp); return void (nav.view = null)
    case 'keepon': return localStorage.setItem(KEEP, keepOn() ? '0' : '1')
    case 'units': return void (await saveProfile({ units: units() === 'yards' ? 'metres' : 'yards' }))
    case 'gps': return void (Object.assign(gps, { status: 'asking', asked: Date.now() }), tell('gps', 'again'))
    case 'green': {
      const { live, canSave } = faceNow(o)
      if (!canSave || !o.c || !o.ch) return
      ui.armed = !ui.armed
      if (ui.armed) return void setTimeout(() => ((ui.armed = false), draw()), 5000)
      tell('tick')
      return saveGreen(o.c, o.h?.loop ?? o.loop?.name, o.ch.ref, { middle: { lat: live!.lat, lng: live!.lng } }, o.r)
    }
    case 'end': {
      if (!o.r) return
      await finishRound(o.r.id, o.c, arg === '' ? undefined : (n as 0 | 9))
      nav.view = null
      return sync()
    }
    case 'submit': {
      const code = (typed.code ?? '').replace(/\D/g, '')
      const email = (typed.email ?? '').trim()
      if (needsCode() ? code.length !== 6 : !email || !typed.password) return void (ui.error = needsCode() ? 'The code has 6 digits.' : 'Type your email and password.')
      await run('One moment…', () => (needsCode() ? giveCode(code) : signIn(email, typed.password)))
      return sync()
    }
    case 'signout': {
      await signOut()
      wipe()
      return home()
    }
  }
}

// ---------------------------------------------------------------- The sync, the clock and the drawing

function sync() {
  // Not awaited by anything on screen: a tap never waits for the internet.
  if (session() && !needsCode()) void syncNow().catch(() => undefined).then(draw)
}
let soon = 0
onChange(table => {
  if (table !== 'outbox' || soon || !waitingCount()) return
  soon = setTimeout(() => ((soon = 0), sync()), SOON) as unknown as number
})

let shown = ''
function draw() {
  const o = here()
  const track = onCourse(o)
  if (track && gps.status === 'idle') Object.assign(gps, { status: 'asking', asked: Date.now() })
  if (!track && gps.status !== 'idle') Object.assign(gps, { status: 'idle', fix: null })
  const s = screen()
  const out = JSON.stringify({ screen: s, track, keepOn: track && keepOn(), title: track ? `Hole ${o.no(o.idx)} · ${o.r?.courseName ?? o.c!.name}` : '' })
  if (out === shown) return
  shown = out
  tell('show', JSON.parse(out))
}

/** While someone looks: "20 s ago" keeps counting, and the phone's changes come in. */
let beat = 0
function tickTock(n = 1) {
  const mine = ++beat
  setTimeout(() => {
    if (mine !== beat || !visible) return
    if (n % 60 === 0) sync()
    draw()
    tickTock(n + 1)
  }, 5000)
}

/** Everything that happens on the watch comes in here. */
function event(kind: string, data: never) {
  const d = data as Record<string, unknown>
  switch (kind) {
    case 'answer': answer(d.id as number, d.value); break
    case 'act': void act(d.what as string, (d.typed as Record<string, string>) ?? {}).catch(e => (ui.error = text(e))).then(draw); break
    case 'fix':
      gps.fix = d as unknown as GeoFix
      gps.status = 'active'
      break
    case 'nofix': gps.status = d.why as string; break
    case 'looking': Object.assign(gps, { status: 'asking', asked: Date.now() }); break
    case 'visible':
      visible = !!d.on
      if (visible) tickTock()
      // Coming or going: get what the phone has, send what is waiting.
      sync()
      break
    // The dimmed screen wakes up once a minute.
    case 'minute': break
  }
  draw()
}
;(globalThis as unknown as Record<string, unknown>).__event = (kind: string, json: string) => event(kind, JSON.parse(json) as never)

// Opened in the middle of a round: straight to the hole.
const r = active()
if (r && Date.now() - Date.parse(r.playedAt) < TODAY * 3600_000) open(r.id)
void cloudConfigured
draw()
