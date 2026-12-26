import { bearing, distance, distanceToLine, greenCenter, lieAt } from './geo'
import { holeSg, trackPutts, trackStrokes, type Bench, type SgCat } from './sg'
import type { Course, CourseHole, FairwayResult, HoleScore, LatLng, Lie, Round, ShotPos, TrackedShot } from './types'

/**
 * One list of shots per hole, whatever way they came in: a GPS mark, a tap on the map, or typed.
 * A shot is where the ball was before it was hit; where it finished is the next shot's place.
 * Distances and lies are measured or asked. What the app only assumes is flagged (`guess`).
 */

const round1 = (m: number) => Math.round(m * 10) / 10
/** A spot tapped on the map is good to about this many metres. */
export const TAP_ACC = 5

/** The course's own hole for a hole of a round. */
export function findHole(course: Course | undefined, h: Pick<HoleScore, 'loop' | 'ref'>): CourseHole | undefined {
  if (!course || h.ref == null) return undefined
  return (course.loops.find(l => l.name === (h.loop ?? 'Main')) ?? course.loops[0])?.holes.find(x => x.ref === h.ref)
}

/** What distances are measured to: the flag of the day, else the middle of the green. */
export const holeTarget = (h: Pick<HoleScore, 'pin'>, ch?: CourseHole): LatLng | null => h.pin ?? greenCenter(ch?.green)

/** A position worse than this (metres) may be lying in something else than the map says there. */
const LIE_ACC = 10
/** Half a normal fairway, in metres: further from the middle of the hole it is more likely rough. */
const HALF_FAIRWAY = 16
/** A position may be this far out (metres), or a tenth of the distance, before it says nothing about the distance. */
const MEASURE_ACC = 20
const goodFor = (pos: ShotPos, metres: number) => pos.acc <= Math.max(MEASURE_ACC, metres * 0.1)

/** This close to the mapped tee, a player is on it (metres). */
export const ON_TEE = 40
/** How much longer a hole is to play than straight from its tee to its green: a dogleg goes round the bends. */
function detour(ch?: CourseHole) {
  const end = greenCenter(ch?.green)
  if (!end || !ch?.line || ch.line.length < 3) return 0
  const path = [...ch.line.slice(0, -1), end]
  return path.slice(1).reduce((n, p, i) => n + distance(path[i], p), 0) - distance(path[0], end)
}

/** Distance from a place to the hole, or null when it cannot be measured honestly. */
function measured(pos: ShotPos, lie: Lie, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): number | null {
  const target = holeTarget(h, ch)
  // On the green the middle is not the flag, and a phone is metres out: a putt's length is asked.
  if (!target || (lie === 'G' && !(h.pin && pos.by === 'map'))) return null
  const d = distance(pos, target) + (lie === 'T' && ch?.line && distance(pos, ch.line[0]) <= ON_TEE ? detour(ch) : 0)
  return goodFor(pos, d) ? round1(d) : null
}

/** Lie and distance for a position, as far as the map can tell. */
export function readSpot(pos: ShotPos, index: number, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): Pick<TrackedShot, 'lie' | 'guess' | 'dist' | 'auto'> {
  const seen = lieAt(pos, ch?.green, ch?.features)
  const mapped = ch?.features?.some(f => f.kind === 'fairway')
  const wide = !!ch?.line && ch.line.length > 1 && distanceToLine(pos, ch.line) > HALF_FAIRWAY
  const lie: Lie = index === 0 ? 'T' : seen && seen !== 'T' ? seen : mapped || wide ? 'R' : 'F'
  const guess = index > 0 && (!seen || seen === 'T' || pos.acc > LIE_ACC)
  const dist = measured(pos, lie, h, ch)
  return { lie, ...(guess ? { guess } : {}), dist, ...(dist != null ? { auto: true } : {}) }
}

/** A shot whose distance comes by itself: its place is known, only the green is not on the map yet. */
export const waits = (s: TrackedShot, h: Pick<HoleScore, 'pin'>, ch?: CourseHole) => s.dist == null && !!s.pos && s.lie !== 'G' && !holeTarget(h, ch)

/**
 * Fills distances that were waiting for the green. Without a green or flag, the first putt's place will do for
 * shots from further out: it is off by no more than the length of the putt.
 */
export function measure(h: Pick<HoleScore, 'pin'>, track: TrackedShot[], ch?: CourseHole): TrackedShot[] {
  const putt = holeTarget(h, ch) ? undefined : track.find(s => s.lie === 'G' && s.pos && s.pos.acc <= MEASURE_ACC)?.pos
  return track.map(s => {
    if (s.dist != null || !s.pos || s.lie === 'G') return s
    const d = putt ? distance(s.pos, putt) : 0
    const dist = putt ? (d > 40 && goodFor(s.pos, d) ? round1(d) : null) : measured(s.pos, s.lie, h, ch)
    return dist == null ? s : { ...s, dist, auto: true }
  })
}

/** The green has just been put on the map: distances that were measured, or waiting for it, follow. */
export function greenSet(h: HoleScore, ch?: CourseHole): HoleScore {
  const track = movePin(h, h.pin ?? null, ch).track
  return track ? { ...h, ...withShots(h, track, ch) } : h
}

/**
 * The phone's own position, taken along with a shot that was typed in. Only when it fits what was typed: the
 * player really is at the ball. On the green the ball may be a putt's length away, which is added to the error.
 */
export function placeFor(live: { lat: number; lng: number; accuracy: number } | null, lie: Lie, metres: number | null, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): ShotPos | null {
  const target = holeTarget(h, ch)
  if (!live || !target || metres == null || live.accuracy > MEASURE_ACC) return null
  const d = distance(live, target)
  const fits = lie === 'G' ? d <= 25 : Math.abs(d - metres) <= Math.max(10, metres * 0.08)
  return fits ? { lat: live.lat, lng: live.lng, acc: Math.round(live.accuracy + (lie === 'G' ? Math.min(metres, 30) : 0)), by: 'gps' } : null
}

export function shotAt(pos: ShotPos, index: number, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): TrackedShot {
  const spot = readSpot(pos, index, h, ch)
  return { ...spot, pos, ...(spot.lie === 'G' ? { club: 'PT' } : {}), at: new Date().toISOString() }
}

/** The hole's shots, with GPS marks from older versions of the app read in. */
export function shotsOf(h: HoleScore, ch?: CourseHole): TrackedShot[] {
  const track = h.track ?? []
  const marks = h.shots ?? []
  if (!marks.length) return track
  return Array.from({ length: Math.max(track.length, marks.length) }, (_, i) => {
    const s = track[i]
    const m = marks[i]
    if (!m) return s
    const pos: ShotPos = { lat: m.lat, lng: m.lng, acc: m.accuracy, by: 'gps' }
    if (s) return { ...s, pos: s.pos ?? pos, ...(s.club || m.club ? { club: s.club ?? m.club } : {}) }
    const spot = readSpot(pos, i, h, ch)
    return { ...spot, pos, ...(m.club ? { club: m.club } : {}), at: m.at }
  })
}

/** What the shots say about the rest of the card, once the ball is in the hole. */
export function cardFrom(h: HoleScore, track: TrackedShot[], ch?: CourseHole): Partial<HoleScore> {
  const pen = track.reduce((n, s) => n + (s.pen ?? 0), 0)
  return { strokes: trackStrokes(track), putts: trackPutts(track), pen, picked: undefined, gir: null, fairway: fairwayOf(h, track, ch) }
}

/** Fairway hit or missed, from where the second shot was played. The side only when the map shows it. */
function fairwayOf(h: HoleScore, track: TrackedShot[], ch?: CourseHole): FairwayResult | null {
  if (h.par <= 3) return h.fairway
  const next = track[1]
  if (!next || next.guess || next.lie === 'T') return h.fairway
  if (next.lie === 'F' || next.lie === 'G') return 'hit'
  const side = legOf(track, 0, h, ch)?.side
  if (side != null && Math.abs(side) >= 5) return side < 0 ? 'left' : 'right'
  return h.fairway === 'hit' ? null : h.fairway
}

/**
 * Saves a changed list of shots. Old marks move into it, and a score that came from the shots
 * follows them; a score the player tapped in is left alone.
 */
export function withShots(h: HoleScore, shots: TrackedShot[], ch?: CourseHole): Partial<HoleScore> {
  const track = measure(h, shots, ch)
  const follows = !!h.holed && h.strokes === trackStrokes(shotsOf(h, ch))
  return {
    track,
    shots: [],
    ...(follows && track.length ? cardFrom(h, track, ch) : {}),
    ...(follows && !track.length ? { strokes: null, putts: null, pen: undefined, holed: undefined } : {}),
    ...(h.holed && !follows ? { holed: undefined } : {}),
  }
}

/** The last shot went in: the score, putts, penalties, fairway and green come from the shots. */
export function holeOut(h: HoleScore, ch?: CourseHole): Partial<HoleScore> {
  const track = measure(h, shotsOf(h, ch), ch)
  return { track, shots: [], ...cardFrom(h, track, ch), holed: true }
}

/** A new flag position: every measured distance follows it. */
export function movePin(h: HoleScore, pin: LatLng | null, ch?: CourseHole): Partial<HoleScore> {
  const next = { ...h, pin: pin ?? undefined }
  const track = shotsOf(h, ch).map((s, i) => {
    if (!s.pos || (!s.auto && s.dist != null)) return s
    const spot = readSpot(s.pos, i, next, ch)
    const dist = measured(s.pos, s.lie, next, ch)
    const out: TrackedShot = { ...s, dist, auto: dist != null }
    if (s.guess) Object.assign(out, { lie: spot.lie, guess: spot.guess })
    if (!out.auto) delete out.auto
    return out
  })
  return { pin: pin ?? undefined, ...(track.length ? { track, shots: [] } : {}) }
}

/** A small correction on the map, in metres: not a different spot. */
const NUDGE = 15

/**
 * A ball put somewhere else on the map: lie and distance are read again. What the player said stays when the
 * ball is only nudged: a lie the map did not know there, and a distance that was typed.
 */
export function moveShot(track: TrackedShot[], i: number, pos: ShotPos, h: HoleScore, ch?: CourseHole): TrackedShot[] {
  return track.map((s, k) => {
    if (k !== i) return s
    const { guess: _g, auto: _a, ...rest } = s
    const spot = readSpot(pos, i, h, ch)
    if (!s.pos || distance(s.pos, pos) > NUDGE) return { ...rest, pos, ...spot }
    const was = readSpot(s.pos, i, h, ch)
    const said = !s.guess && (was.guess || was.lie !== s.lie)
    const lie = said ? s.lie : spot.lie
    const typed = s.dist != null && !s.auto && (lie === 'G') === (s.lie === 'G')
    const dist = typed ? s.dist : measured(pos, lie, h, ch)
    return { ...rest, pos, lie, ...(!said && spot.guess ? { guess: true } : {}), dist, ...(!typed && dist != null ? { auto: true } : {}) }
  })
}

/** Another lie for a shot. A length to the green is no putt length and the other way round, so it is read or asked again. */
export function relie(s: TrackedShot, lie: Lie, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): TrackedShot {
  const { guess: _g, ...rest } = s
  if ((lie === 'G') === (s.lie === 'G')) return { ...rest, lie }
  const { auto: _a, club, ...clean } = rest
  const dist = s.pos ? measured(s.pos, lie, h, ch) : null
  const next = lie === 'G' ? 'PT' : club === 'PT' ? undefined : club
  return { ...clean, lie, dist, ...(dist != null ? { auto: true } : {}), ...(next ? { club: next } : {}) }
}

/** Which shot the next tap on the map is for: one already on the card without a place, else a new one. -1 when the hole is done. */
export function toPlace(h: HoleScore, track: TrackedShot[]) {
  if (h.strokes == null || h.strokes !== trackStrokes(track)) return track.length
  return track.findIndex(s => !s.pos && (s.lie !== 'G' || s.dist == null))
}
/** Puts a shot on the map. What the player already said about it stays. */
export function placeShot(track: TrackedShot[], i: number, pos: ShotPos, h: HoleScore, ch?: CourseHole): TrackedShot[] {
  const s = track[i]
  if (!s) return [...track, shotAt(pos, i, h, ch)]
  const spot = readSpot(pos, i, h, ch)
  const { guess, auto, ...rest } = s
  const lie = guess ? spot.lie : s.lie
  const typed = s.dist != null && !auto
  const dist = typed ? s.dist : measured(pos, lie, h, ch)
  return track.map((x, k) => (k === i ? { ...rest, pos, lie, ...(guess && spot.guess ? { guess } : {}), dist, ...(!typed && dist != null ? { auto: true } : {}) } : x))
}

/** A typed distance that the shot's own place says is wrong: what it should be, in metres. */
export function wrongDistance(s: TrackedShot, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): number | null {
  // A tee shot is typed from the card, which counts the bends.
  if (!s.pos || s.auto || s.kept || s.dist == null || s.lie === 'G' || s.lie === 'T') return null
  const d = measured(s.pos, s.lie, h, ch)
  return d != null && Math.abs(d - s.dist) > Math.max(15, d * 0.12) ? d : null
}

/** Out of bounds or lost: a penalty stroke, and the next shot from the same spot. */
export function replayFrom(track: TrackedShot[]): TrackedShot[] {
  const last = track[track.length - 1]
  if (!last) return track
  const { pen: _p, strike: _s, at: _a, ...same } = last
  return [...track.slice(0, -1), { ...last, pen: 1 }, { ...same, at: new Date().toISOString() }]
}

/** Takes the last shot back. The shot that follows an OB goes together with its penalty stroke. */
export function dropLast(track: TrackedShot[]): TrackedShot[] {
  const last = track[track.length - 1]
  const prev = track[track.length - 2]
  if (!prev?.pen || !last || prev.lie !== last.lie || prev.dist !== last.dist || prev.pos?.lat !== last.pos?.lat) return track.slice(0, -1)
  const { pen: _p, ...rest } = prev
  return [...track.slice(0, -2), rest]
}

/** Shots logged on the wrong hole: this one and the ones after it move to where they were played. */
export function sendShots(r: Round, from: number, i: number, to: number, course?: Course): Round {
  const a = r.holes[from]
  const b = r.holes[to]
  const cb = findHole(course, b)
  const moved = shotsOf(a, findHole(course, a)).slice(i)
  if (from === to || !moved.length) return r
  const there = shotsOf(b, cb)
  const landed = moved.map((s, k) => {
    const n = there.length + k
    const { auto, guess, ...rest } = s
    // Distances that were measured belonged to the other green. Typed ones were the player's own.
    const dist = auto ? null : s.dist
    if (!s.pos) return { ...rest, lie: n === 0 && s.lie !== 'G' ? ('T' as const) : s.lie, dist, ...(guess && n ? { guess } : {}) }
    const spot = readSpot(s.pos, n, b, cb)
    const lie = n === 0 || guess || auto ? spot.lie : s.lie
    const d = dist ?? measured(s.pos, lie, b, cb)
    return { ...rest, lie, dist: d, ...(dist == null && d != null ? { auto: true } : {}), ...(n && spot.guess && lie === spot.lie ? { guess: true } : {}) }
  })
  return {
    ...r,
    holes: r.holes.map((h, k) => (k === from ? { ...h, ...withShots(h, shotsOf(h, findHole(course, h)).slice(0, i), findHole(course, h)) } : k === to ? { ...h, ...withShots(h, [...there, ...landed], cb) } : h)),
  }
}

/**
 * The shots a score still needs, so only distances have to be filled in. Lies come from the card where
 * it says (fairway, putts) and are flagged where it does not. Null when the card gives nothing to add.
 */
export function fromCard(h: HoleScore, length: number | null, ch?: CourseHole): TrackedShot[] | null {
  if (h.strokes == null || h.strokes < 1) return null
  const track = shotsOf(h, ch).slice()
  const pen = track.reduce((n, s) => n + (s.pen ?? 0), 0)
  const penLeft = Math.max(0, (h.pen ?? 0) - pen)
  const missing = h.strokes - trackStrokes(track) - penLeft
  if (missing <= 0) return null
  const putts = Math.min(missing, Math.max(0, (h.putts ?? 0) - trackPutts(track)))
  for (let k = 0; k < missing; k++) {
    const i = track.length
    if (k >= missing - putts) track.push({ lie: 'G', dist: null, club: 'PT' })
    else if (i === 0) track.push({ lie: 'T', dist: length == null ? null : round1(length), ...(length == null ? {} : { auto: true }), todo: true })
    else if (i === 1 && h.par > 3 && h.fairway === 'hit') track.push({ lie: 'F', dist: null })
    else track.push({ lie: i === 1 && (h.fairway === 'left' || h.fairway === 'right') ? 'R' : 'F', dist: null, guess: true })
  }
  return track
}

/** First shot without a distance, or -1. */
export const firstGap = (track: TrackedShot[]) => track.findIndex(s => s.dist == null)

/**
 * The shot to ask about next, or -1. A shot that only waits for the green to be on the map never holds up
 * the next one: it is asked last, once the score says that the hole is over.
 */
export function nextGap(h: HoleScore, track: TrackedShot[], ch?: CourseHole) {
  const ask = track.findIndex(s => (s.dist == null && !waits(s, h, ch)) || (s.todo && !s.club))
  return ask >= 0 || h.strokes == null || trackStrokes(track) !== h.strokes ? ask : firstGap(track)
}

export interface Leg {
  /** Metres from this ball to the next, measured on the ground. Null unless both places are known. */
  length: number | null
  /** Both places are good enough for club averages, and no drop came in between. */
  reliable: boolean
  /** Metres right (+) or left (−) of the line the shot should have started on. */
  side: number | null
  /** Metres past (+) or short (−) of the target. Only for shots at the green. */
  deep: number | null
}

/** Length and direction of one shot. */
export function legOf(track: TrackedShot[], i: number, h: Pick<HoleScore, 'pin' | 'par'>, ch?: CourseHole, maxAcc = 20): Leg | null {
  const a = track[i]?.pos
  const target = holeTarget(h, ch)
  const next = track[i + 1]
  const b = next ? next.pos : i === track.length - 1 && h.pin ? h.pin : undefined
  if (!a || !b) return null
  const length = distance(a, b)
  if (length < 0.3) return null
  const dropped = !!track[i].pen
  const accB = next?.pos?.acc ?? TAP_ACC
  const out: Leg = { length, reliable: !dropped && a.acc <= maxAcc && accB <= maxAcc, side: null, deep: null }
  if (!target || track[i].lie === 'G' || dropped) return out
  const togo = distance(a, target)
  const aim = aimPoint(a, length, target, ch?.line)
  const off = ((bearing(a, b) - bearing(a, aim)) * Math.PI) / 180
  out.side = length * Math.sin(off)
  // Reaching for the green: how far past or short of it the ball finished.
  if (length > togo * 0.6 && distance(aim, target) < 1) out.deep = length * Math.cos(off) - togo
  return out
}

/** Where a shot of this length should finish: along the hole, round the bends still ahead, never past the target. */
export function aimPoint(from: LatLng, length: number, target: LatLng, line?: LatLng[]): LatLng {
  const togo = distance(from, target)
  if (length >= togo * 0.8) return target
  const bends = (line ?? []).slice(1, -1).filter(p => distance(from, p) > 30 && distance(p, target) < togo - 15)
  let at = from
  let left = length
  for (const p of [...bends, target]) {
    const d = distance(at, p)
    if (left <= d) return { lat: at.lat + ((p.lat - at.lat) * left) / d, lng: at.lng + ((p.lng - at.lng) * left) / d }
    left -= d
    at = p
  }
  return target
}

export interface ShotRow {
  i: number
  shot: TrackedShot
  leg: Leg | null
  /** Distance to the hole after the shot; 0 when it went in, null when not known. */
  left: number | null
  holed: boolean
  sg: number | null
  cat: SgCat | null
}

/** Everything there is to say about each shot of a hole. */
export function readHole(h: HoleScore, ch?: CourseHole, bench: Bench = 'hcp'): ShotRow[] {
  const track = shotsOf(h, ch)
  const sg = holeSg({ ...h, track }, bench)
  const done = h.strokes != null && trackStrokes(track) === h.strokes
  return track.map((shot, i) => {
    const next = track[i + 1]
    const holed = done && !next
    return { i, shot, leg: legOf(track, i, h, ch), left: next ? next.dist : holed ? 0 : null, holed, sg: sg?.perShot[i].sg ?? null, cat: sg?.perShot[i].cat ?? null }
  })
}

export const STRIKES: { id: Strike; name: string }[] = [
  { id: 'pure', name: 'Pure' },
  { id: 'thin', name: 'Thin' },
  { id: 'fat', name: 'Fat' },
  { id: 'left', name: 'Went left' },
  { id: 'right', name: 'Went right' },
]
type Strike = NonNullable<TrackedShot['strike']>

/** The hole asked for, or the first one with shots when that has none. */
export const loggedHole = (holes: HoleScore[], want: number) => (holes[want] && shotsOf(holes[want]).length ? want : Math.max(0, holes.findIndex(h => shotsOf(h).length)))
