import { bearing, distance, greenCenter, lieAt } from './geo'
import { holeSg, trackPutts, trackStrokes, type Bench, type SgCat } from './sg'
import type { Course, CourseHole, FairwayResult, HoleScore, LatLng, Lie, ShotPos, TrackedShot } from './types'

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

/** Lie and distance for a position, as far as the map can tell. */
export function readSpot(pos: ShotPos, index: number, h: Pick<HoleScore, 'pin'>, ch?: CourseHole): Pick<TrackedShot, 'lie' | 'guess' | 'dist' | 'auto'> {
  const seen = lieAt(pos, ch?.green, ch?.features)
  const mapped = ch?.features?.some(f => f.kind === 'fairway')
  const lie: Lie = index === 0 ? 'T' : seen && seen !== 'T' ? seen : mapped ? 'R' : 'F'
  const guess = index > 0 && (!seen || seen === 'T')
  const target = holeTarget(h, ch)
  // On the green the middle is not the flag, and a phone is metres out: a putt's length is asked.
  const known = target && (lie !== 'G' || (h.pin && pos.by === 'map'))
  return { lie, ...(guess ? { guess } : {}), dist: known ? round1(distance(pos, target)) : null, ...(known ? { auto: true } : {}) }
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
export function withShots(h: HoleScore, track: TrackedShot[], ch?: CourseHole): Partial<HoleScore> {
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
  const track = shotsOf(h, ch)
  return { track, shots: [], ...cardFrom(h, track, ch), holed: true }
}

/** A new flag position: every measured distance follows it. */
export function movePin(h: HoleScore, pin: LatLng | null, ch?: CourseHole): Partial<HoleScore> {
  const next = { ...h, pin: pin ?? undefined }
  const track = shotsOf(h, ch).map((s, i) => {
    if (!s.pos || (!s.auto && s.dist != null)) return s
    const spot = readSpot(s.pos, i, next, ch)
    const dist = s.lie === 'G' && !(pin && s.pos.by === 'map') ? null : holeTarget(next, ch) ? round1(distance(s.pos, holeTarget(next, ch)!)) : null
    const out: TrackedShot = { ...s, dist, auto: dist != null }
    if (s.guess) Object.assign(out, { lie: spot.lie, guess: spot.guess })
    if (!out.auto) delete out.auto
    return out
  })
  return { pin: pin ?? undefined, ...(track.length ? { track, shots: [] } : {}) }
}

/** A ball put somewhere else on the map: lie and distance are read again. */
export function moveShot(track: TrackedShot[], i: number, pos: ShotPos, h: HoleScore, ch?: CourseHole): TrackedShot[] {
  return track.map((s, k) => {
    if (k !== i) return s
    const { guess: _g, auto: _a, ...rest } = s
    return { ...rest, pos, ...readSpot(pos, i, h, ch) }
  })
}

/** Out of bounds or lost: a penalty stroke, and the next shot from the same spot. */
export function replayFrom(track: TrackedShot[]): TrackedShot[] {
  const last = track[track.length - 1]
  if (!last) return track
  const { pen: _p, strike: _s, at: _a, ...same } = last
  return [...track.slice(0, -1), { ...last, pen: 1 }, { ...same, at: new Date().toISOString() }]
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
    else if (i === 0) track.push({ lie: 'T', dist: length == null ? null : round1(length), ...(length == null ? {} : { auto: true }) })
    else if (i === 1 && h.par > 3 && h.fairway === 'hit') track.push({ lie: 'F', dist: null })
    else track.push({ lie: i === 1 && (h.fairway === 'left' || h.fairway === 'right') ? 'R' : 'F', dist: null, guess: true })
  }
  return track
}

/** First shot with something still to fill in, or -1. */
export const firstGap = (track: TrackedShot[]) => track.findIndex(s => s.dist == null)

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
