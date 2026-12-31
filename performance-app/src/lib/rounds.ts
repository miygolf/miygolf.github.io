import { db, mutateCourse, mutateRound, putCourse, putRound, uid } from './db'
import { holeDone } from './stats'
import { distanceToLine, nearestHole } from './geo'
import { loadOsmCourse, type CourseResult } from './osm'
import { same as alike } from './same'
import { firstGap, greenSet, shotsOf } from './shots'
import type { Course, CourseHole, GameId, GreenGeo, HoleScore, LatLng, Partner, Round } from './types'

/** Standard par-72 layout used for a quick round with no course. */
export const DEFAULT_PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5]

/** One way to play a course: which loop(s) and which holes, in order. */
export interface Plan {
  label: string
  holesCount: 9 | 18
  parts: { loop: string; from: number; to: number }[]
}

export function planOptions(course: Course, holesCount: 9 | 18): Plan[] {
  const loops = course.loops.filter(l => l.holes.length > 0)
  const nineLoops = loops.filter(l => maxRef(l.holes) <= 9 && l.holes.length >= 1)
  const bigLoops = loops.filter(l => maxRef(l.holes) > 9)
  const out: Plan[] = []
  const nm = (l: string) => (l === 'Main' ? '' : l + ' ')
  const main = (label: string, from: number, to: number): Plan => ({ label, holesCount, parts: [{ loop: 'Main', from, to }] })
  // Only the outline is on the map: the course is still there to be played, on holes without a par yet.
  if (!loops.length) return holesCount === 18 ? [main('18 holes', 1, 18)] : [main('Front 9', 1, 9), main('Back 9', 10, 18)]
  if (holesCount === 18) {
    for (const l of bigLoops) out.push({ label: `${nm(l.name)}18 holes`.trim(), holesCount: 18, parts: [{ loop: l.name, from: 1, to: 18 }] })
    for (const a of nineLoops) for (const b of nineLoops) if (a !== b) out.push({ label: `${a.name} + ${b.name}`, holesCount: 18, parts: [{ loop: a.name, from: 1, to: 9 }, { loop: b.name, from: 1, to: 9 }] })
    for (const a of nineLoops) out.push({ label: a.name === 'Main' ? '9 holes, played twice' : `${a.name} twice`, holesCount: 18, parts: [{ loop: a.name, from: 1, to: 9 }, { loop: a.name, from: 1, to: 9 }] })
    // Perhaps an 18-hole course with only some of its holes on the map.
    if (loops.length === 1 && nineLoops[0]?.name === 'Main') out.splice(loops[0].holes.length < 9 ? 0 : 1, 0, main('Holes 1 to 18', 1, 18))
  } else {
    for (const l of bigLoops) {
      out.push({ label: `${nm(l.name)}Front 9`.trim(), holesCount: 9, parts: [{ loop: l.name, from: 1, to: 9 }] })
      out.push({ label: `${nm(l.name)}Back 9`.trim(), holesCount: 9, parts: [{ loop: l.name, from: 10, to: 18 }] })
    }
    for (const l of nineLoops) out.push({ label: l.name === 'Main' ? '9 holes' : l.name, holesCount: 9, parts: [{ loop: l.name, from: 1, to: 9 }] })
  }
  return out
}

const maxRef = (hs: CourseHole[]) => Math.max(0, ...hs.map(h => h.ref))

export function findCourseHole(course: Course | undefined, loop: string | undefined, ref: number | undefined) {
  if (!course || ref == null) return undefined
  const l = course.loops.find(x => x.name === (loop ?? 'Main')) ?? course.loops[0]
  return l?.holes.find(h => h.ref === ref)
}

/** A course found on the map: the copy saved here, else downloaded and saved. */
export async function keepCourse(r: Pick<CourseResult, 'type' | 'id'>): Promise<Course> {
  const existing = (await db.courses.toArray()).find(c => !c.deleted && c.osm?.type === r.type && c.osm.id === r.id)
  if (existing) return existing
  const { nextDoor: _, ...course } = await loadOsmCourse(r)
  return putCourse(course)
}

/** Adds the holes being played that the map does not have, with no par, so pars and greens can be kept on them. */
export function fillHoles(course: Course, parts: Plan['parts']): Course {
  let loops = course.loops
  for (const { loop, from, to } of parts) {
    if (!loops.some(l => l.name === loop)) loops = [...loops, { name: loop, holes: [] }]
    loops = loops.map(l => {
      if (l.name !== loop) return l
      const add: CourseHole[] = []
      for (let ref = from; ref <= to; ref++) if (!l.holes.some(h => h.ref === ref)) add.push({ ref, par: 0 })
      return add.length ? { ...l, holes: [...l.holes, ...add].sort((a, b) => a.ref - b.ref) } : l
    })
  }
  return loops.every((l, i) => l === course.loops[i]) ? course : { ...course, loops }
}

export async function startRound(opts: { course?: Course; plan?: Plan; holesCount: 9 | 18; name?: string; playedAt?: string; tee?: Round['tee']; playing?: number | null; game?: GameId; partners?: Omit<Partner, 'strokes'>[] }): Promise<Round> {
  const holes: HoleScore[] = []
  if (opts.course && opts.plan) {
    const { parts } = opts.plan
    if (fillHoles(opts.course, parts) !== opts.course) await mutateCourse(opts.course.id, c => fillHoles(c, parts))
    for (const part of opts.plan.parts) {
      for (let ref = part.from; ref <= part.to; ref++) {
        const ch = findCourseHole(opts.course, part.loop, ref)
        holes.push({
          number: holes.length + 1,
          par: ch?.par || DEFAULT_PARS[(ref - 1) % 18],
          strokes: null,
          putts: null,
          fairway: null,
          gir: null,
          ...(ch?.par ? {} : { guess: true }),
          loop: part.loop,
          ref,
          ...(ch?.handicap ? { si: ch.handicap } : {}),
          shots: [],
        })
      }
    }
  } else {
    for (let i = 0; i < opts.holesCount; i++) holes.push({ number: i + 1, par: DEFAULT_PARS[i], guess: true, strokes: null, putts: null, fairway: null, gir: null, shots: [] })
  }
  const planLabel = opts.plan && opts.plan.parts.length > 1 ? ` (${opts.plan.label})` : opts.plan && opts.plan.parts[0].loop !== 'Main' ? ` (${opts.plan.label})` : ''
  const round: Round = {
    id: uid(),
    courseName: opts.course ? opts.course.name + planLabel : opts.name?.trim() || 'Quick round',
    courseId: opts.course?.id ?? null,
    holesCount: opts.holesCount,
    playedAt: opts.playedAt ?? new Date().toISOString(),
    status: 'in_progress',
    holes,
    ...(opts.tee ? { tee: opts.tee } : {}),
    ...(opts.playing != null ? { playing: opts.playing } : {}),
    ...(opts.game && opts.game !== 'stroke' ? { game: opts.game } : {}),
    ...(opts.partners?.length ? { partners: opts.partners.map(p => ({ ...p, strokes: holes.map(() => null) })) } : {}),
    updatedAt: new Date().toISOString(),
  }
  return putRound(round)
}

export async function activeRound() {
  const all = await db.rounds.where('status').equals('in_progress').toArray()
  return all.filter(r => !r.deleted).sort((a, b) => b.playedAt.localeCompare(a.playedAt))[0]
}

/** First hole that is not done yet, looking on from `start` and then from hole 1 (or the last hole). */
export const nextHoleIndex = (r: Round, start = 0) => {
  const n = r.holes.length
  for (let k = 0; k < n; k++) if (!holeDone(r.holes[(start + k) % n])) return (start + k) % n
  return n - 1
}

const HOLE = 'ng.hole'
const RECENT = 45 * 60_000

/** Notes the hole on screen, so the scorecard and the GPS page always open on the same one. */
export function rememberHole(roundId: string, idx: number) {
  localStorage.setItem(HOLE, JSON.stringify({ id: roundId, idx, at: Date.now() }))
}
/** Where to open a round: the hole that was on screen a moment ago, else the next one to score. */
export function openHole(r: Round) {
  try {
    const s = JSON.parse(localStorage.getItem(HOLE) ?? 'null') as { id: string; idx: number; at: number } | null
    if (s?.id === r.id && s.idx >= 0 && s.idx < r.holes.length) return Date.now() - s.at < RECENT ? s.idx : nextHoleIndex(r, s.idx)
  } catch {
    // Unreadable: start from the scores.
  }
  return nextHoleIndex(r)
}

/** The course holes of a round in playing order, seen from the hole on screen, for finding where the player is. */
export function playingOrder(r: Round, course: Course | undefined, idx: number): (CourseHole | undefined)[] {
  // Nine holes played twice: only the nearest of the two in playing order counts, or they would hide each other.
  return r.holes.map((h, i) => (r.holes.some((x, j) => j !== i && x.ref === h.ref && x.loop === h.loop && Math.abs(j - idx) < Math.abs(i - idx)) ? undefined : findCourseHole(course, h.loop, h.ref)))
}
/** The hole the player is clearly on when that is not the one on screen, else null. */
export function otherHole(live: LatLng | null, order: (CourseHole | undefined)[], idx: number): number | null {
  if (!live) return null
  const i = nearestHole(live, order.map(h => ({ line: h?.line })))
  const line = order[idx]?.line
  return i != null && i !== idx && (!line || distanceToLine(live, line) > 60) ? i : null
}

/** Saves where a green is. `null` removes the player's own points. Shots that were waiting for it get their distance. */
export async function saveGreen(course: Course, loop: string | undefined, ref: number | undefined, patch: Partial<GreenGeo> | null, round?: Round) {
  const own = course.loops.find(l => l.name === (loop ?? 'Main')) ?? course.loops[0]
  const saved = await mutateCourse(course.id, c => ({
    ...c,
    loops: c.loops.map(l => (l.name !== own?.name ? l : { ...l, holes: l.holes.map(h => (h.ref !== ref ? h : { ...h, green: patch === null ? (h.green?.polygon ? { polygon: h.green.polygon } : undefined) : { ...h.green, ...patch } })) })),
  }))
  if (!saved) return
  await greenMoved(saved, own.name, ref, round?.id)
}

/** The round being played follows the green. Older rounds only get the distances they never had. */
async function greenMoved(saved: Course, loop: string, ref: number | undefined, playing?: string) {
  const same = (h: HoleScore) => h.ref === ref && findCourseHole(saved, h.loop, h.ref) === findCourseHole(saved, loop, ref)
  const waiting = (h: HoleScore) => same(h) && firstGap(shotsOf(h).filter(s => s.pos && s.lie !== 'G')) >= 0
  const rounds = await db.rounds.filter(r => r.courseId === saved.id && !r.deleted && r.holes.some(r.id === playing ? h => same(h) && shotsOf(h).length > 0 : waiting)).toArray()
  for (const r of rounds) await mutateRound(r.id, x => ({ ...x, holes: x.holes.map(h => ((x.id === playing ? same(h) : waiting(h)) ? greenSet(h, findCourseHole(saved, h.loop, h.ref)) : h)) }))
}

/** Changes the map of a course (drawn by hand, or a newer one from the internet). Rounds follow the greens that moved. */
export async function changeMap(id: string, fn: (c: Course) => Course) {
  let before: Course | undefined
  const saved = await mutateCourse(id, c => fn((before = c)))
  if (!saved || !before) return null
  const playing = (await activeRound())?.id
  for (const l of saved.loops)
    for (const h of l.holes) {
      const was = findCourseHole({ ...before, loops: before.loops.filter(x => x.name === l.name) }, l.name, h.ref)
      if (h.green && !alike(was?.green, h.green)) await greenMoved(saved, l.name, h.ref, playing)
    }
  return { before, after: saved }
}

/** Holes that have shots but no score: played, and not finished on the card. */
export const openShots = (r: Round) => r.holes.flatMap((h, i) => (!holeDone(h) && shotsOf(h).length ? [{ i, number: h.number, shots: shotsOf(h).length }] : []))

/** Which nine holds every score when the other nine has none, or null. The other nine may still have shots: see openShots. */
export function onlyNine(r: Round): 0 | 9 | null {
  if (r.holesCount !== 18) return null
  const used = (from: number) => r.holes.slice(from, from + 9).some((h, i) => holeDone(h) || (r.partners ?? []).some(p => p.strokes[from + i] != null || p.picked?.includes(from + i)))
  const full = (from: number) => r.holes.slice(from, from + 9).every(holeDone)
  return full(0) && !used(9) ? 0 : full(9) && !used(0) ? 9 : null
}

/** Keeps one nine of an 18-hole round, so a round stopped after nine holes still counts. Handicaps are halved. */
export function toNine(r: Round, from: 0 | 9): Round {
  const half = (n: number | null | undefined) => (n == null ? n : Math.round(n / 2))
  return {
    ...r,
    holesCount: 9,
    holes: r.holes.slice(from, from + 9).map((h, i) => ({ ...h, number: i + 1 })),
    ...(r.playing != null ? { playing: half(r.playing) } : {}),
    ...(r.partners ? { partners: r.partners.map(p => ({ ...p, hcp: half(p.hcp) ?? null, strokes: p.strokes.slice(from, from + 9), ...(p.picked ? { picked: p.picked.filter(i => i >= from && i < from + 9).map(i => i - from) } : {}) })) } : {}),
    ...(r.clash ? { clash: r.clash.filter(c => c.hole >= from && c.hole < from + 9).map(c => ({ ...c, hole: c.hole - from })) } : {}),
  }
}

/** The round is over. `nine` keeps only that nine of an 18-hole round. */
export const finishRound = (id: string, course: Course | undefined, nine?: 0 | 9) =>
  mutateRound(id, r => {
    const next = { ...withStrokeIndex(r, course), status: 'complete' as const }
    return nine == null ? next : toNine(next, nine)
  })

/** Keeps the par of a round's hole in the saved course. */
export const parToCourse = (course: Course, hole: HoleScore, par: number) =>
  mutateCourse(course.id, c => ({ ...c, loops: c.loops.map(l => (l.name !== hole.loop ? l : { ...l, holes: l.holes.map(h => (h.ref === hole.ref ? { ...h, par } : h)) })) }))

/** The player checked a par the map did not have: keep it for this round and for the course. */
export async function checkPar(round: Round, idx: number, par: number, course: Course | undefined) {
  const hole = round.holes[idx]
  await mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx || (h.guess && hole.ref != null && h.ref === hole.ref && h.loop === hole.loop) ? { ...h, par, guess: undefined } : h)) }))
  const ch = findCourseHole(course, hole.loop, hole.ref)
  if (course && ch && !ch.par) await parToCourse(course, hole, par)
}

/** Rounds started before stroke indexes were saved in the round: take them from the course. */
export function withStrokeIndex(r: Round, course: Course | undefined): Round {
  if (!course || r.holes.every(h => h.si)) return r
  return { ...r, holes: r.holes.map(h => (h.si ? h : { ...h, si: findCourseHole(course, h.loop, h.ref)?.handicap })) }
}
