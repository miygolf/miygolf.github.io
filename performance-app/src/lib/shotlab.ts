import { findHole, readHole } from './shots'
import { holeSg, trackStrokes, type Bench, type SgCat } from './sg'
import { fullSwings, MAX_ACCURACY } from './clubs'
import type { Course, Lie, Round, Units } from './types'

/** One shot with everything known about it, ready to be counted. */
export interface LabShot {
  roundId: string
  playedAt: string
  courseName: string
  hole: number
  par: number
  /** 1 = the tee shot. */
  n: number
  lie: Lie
  dist: number
  club: string | null
  cat: SgCat
  sg: number | null
  pen: number
  /** Distance to the hole afterwards; 0 = holed. Null when not known. */
  left: number | null
  endLie: Lie | 'hole' | null
  /** The app assumed where the ball finished, and the player has not checked it. */
  endGuess: boolean
  /** Strokes from here until the ball was in the hole, this one included. Null on holes that don't add up. */
  toGo: number | null
  /** First shot of its part of the game on this hole (first putt, first chip). */
  first: boolean
  length: number | null
  reliable: boolean
  side: number | null
  deep: number | null
  strike?: string
}

const YD = 0.9144
const FT = 0.3048

export interface Lab {
  shots: LabShot[]
  /** Holes whose shots add up to the score: only these have strokes gained. */
  holes: number
  rounds: number
}

/** `courses` tells which way a hole goes, so shots can be left or right of it. */
export function collect(rounds: Round[], bench: Bench, courses: Course[] = []): Lab {
  const byId = new Map(courses.map(c => [c.id, c]))
  const shots: LabShot[] = []
  let holes = 0
  let used = 0
  for (const r of rounds) {
    let any = false
    for (const h of r.holes) {
      if (!h.track?.length && !h.shots?.length) continue
      const rows = readHole(h, r.courseId ? findHole(byId.get(r.courseId), h) : undefined, bench)
      const track = rows.map(x => x.shot)
      const full = !!holeSg({ ...h, track }, bench)
      if (full) holes++
      const seen = new Set<SgCat>()
      rows.forEach((x, i) => {
        if (x.shot.dist == null) return
        // Holes that are not finished still say where each shot ended, just not what it was worth.
        if (!full && x.left == null) return
        any = true
        const cat: SgCat = x.cat ?? (x.shot.lie === 'G' ? 'putt' : x.shot.lie === 'T' && h.par >= 4 ? 'ott' : x.shot.dist / YD <= 30 ? 'arg' : 'app')
        const next = track[i + 1]
        shots.push({
          roundId: r.id, playedAt: r.playedAt, courseName: r.courseName, hole: h.number, par: h.par, n: i + 1,
          lie: x.shot.lie, dist: x.shot.dist, club: x.shot.club ?? null, cat, sg: x.sg, pen: x.shot.pen ?? 0,
          left: x.left, endLie: x.holed ? 'hole' : (next?.lie ?? null), endGuess: !!next?.guess,
          toGo: full ? trackStrokes(track.slice(i)) : null,
          first: !seen.has(cat),
          length: x.leg?.length ?? null, reliable: !!x.leg?.reliable && (x.shot.pos?.acc ?? 99) <= MAX_ACCURACY,
          side: x.leg?.side ?? null, deep: x.leg?.deep ?? null, strike: x.shot.strike,
        })
        seen.add(cat)
      })
    }
    if (any) used++
  }
  return { shots, holes, rounds: used }
}

export const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = (s.length - 1) / 2
  return (s[Math.floor(m)] + s[Math.ceil(m)]) / 2
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const known = (ss: LabShot[]) => ss.filter(s => s.sg != null)
const avgSg = (ss: LabShot[]) => (known(ss).length ? sum(known(ss).map(s => s.sg!)) / known(ss).length : null)
/** From further than this nobody expects to hit the green: the job is to move the ball up and keep it in play. */
const LONG: Record<Units, number> = { yards: 200, metres: 183 }
/** A long shot that is not a tee shot, usually the second on a par 5. */
const isLong = (s: LabShot, units: Units) => s.cat === 'app' && s.lie !== 'T' && s.dist / (units === 'yards' ? YD : 1) > LONG[units]
const onGreen = (s: LabShot) => (s.endLie === 'G' || s.endLie === 'hole') && !s.pen

export interface Band {
  id: string
  label: string
  count: number
  /** Average strokes gained per shot. Null when no shot in the band counts. */
  sg: number | null
  shots: LabShot[]
}
export interface ApproachBand extends Band {
  greens: number
  /** Typical distance left, in metres. */
  leave: number | null
}
export interface PuttBand extends Band {
  made: number
  /** Putts from holes that add up, where in or out is certain. */
  of: number
  /** Typical distance left when missed. */
  leave: number | null
}

const APP_STEPS = [75, 100, 125, 150, 175, 200]
/** Upper ends of the putting bands. */
const PUTT_STEPS: Record<Units, number[]> = { yards: [3, 6, 10, 20, 30], metres: [1, 2, 3, 6, 9] }

function bands(steps: number[], unit: string, low?: string) {
  return [...steps.map((hi, i) => ({ lo: i ? steps[i - 1] : 0, hi, label: i ? `${steps[i - 1]}–${hi} ${unit}` : (low ?? `Up to ${hi} ${unit}`) })), { lo: steps[steps.length - 1], hi: Infinity, label: `Over ${steps[steps.length - 1]} ${unit}` }]
}

/** Long second shots and the like. Null when there are none. */
export function longShots(shots: LabShot[], units: Units) {
  const ss = shots.filter(s => isLong(s, units))
  if (!ss.length) return null
  return { id: 'long', label: `Long shots, over ${LONG[units]} ${units === 'yards' ? 'yd' : 'm'}`, count: ss.length, sg: avgSg(ss), shots: ss, leave: median(ss.filter(s => s.left != null && !s.pen).map(s => s.left!)), penalties: sum(ss.map(s => s.pen)) }
}

/** Shots at a green, by distance. Long shots that cannot reach it are not counted as missed greens. */
export function approachBands(shots: LabShot[], units: Units): ApproachBand[] {
  const k = units === 'yards' ? YD : 1
  const app = shots.filter(s => s.cat === 'app' && !isLong(s, units))
  return bands(APP_STEPS, units === 'yards' ? 'yd' : 'm').map(b => {
    const ss = app.filter(s => s.dist / k > b.lo && s.dist / k <= b.hi)
    return { id: `app-${b.hi}`, label: b.label, count: ss.length, sg: avgSg(ss), shots: ss, greens: ss.filter(onGreen).length, leave: median(ss.filter(s => s.left != null && !s.pen).map(s => s.left!)) }
  })
}

export function puttBands(shots: LabShot[], units: Units): PuttBand[] {
  const k = units === 'yards' ? FT : 1
  const putts = shots.filter(s => s.cat === 'putt')
  return bands(PUTT_STEPS[units], units === 'yards' ? 'ft' : 'm').map(b => {
    // Half a unit of rounding: a 3 ft putt saved in metres is still a 3 ft putt.
    const ss = putts.filter(s => Math.round((s.dist / k) * 10) / 10 > b.lo + 0.04 && Math.round((s.dist / k) * 10) / 10 <= b.hi + 0.04)
    const sure = ss.filter(s => s.toGo != null || s.left != null)
    return { id: `putt-${b.hi}`, label: b.label, count: ss.length, sg: avgSg(ss), shots: ss, made: sure.filter(s => s.endLie === 'hole').length, of: sure.length, leave: median(ss.filter(s => s.left != null && s.left > 0).map(s => s.left!)) }
  })
}

export interface ShortGame extends Band {
  leave: number | null
  /** Down in two or better, of the first chips on holes that add up. */
  saved: number
  of: number
}
export function shortGame(shots: LabShot[]): ShortGame[] {
  const arg = shots.filter(s => s.cat === 'arg')
  const row = (id: string, label: string, test: (s: LabShot) => boolean): ShortGame => {
    const ss = arg.filter(test)
    const first = ss.filter(s => s.first && s.toGo != null)
    return { id, label, count: ss.length, sg: avgSg(ss), shots: ss, leave: median(ss.filter(s => s.left != null && !s.pen).map(s => s.left!)), saved: first.filter(s => s.toGo! <= 2).length, of: first.length }
  }
  return [row('arg-F', 'Fairway or fringe', s => s.lie === 'F' || s.lie === 'T'), row('arg-R', 'Rough', s => s.lie === 'R'), row('arg-S', 'Sand', s => s.lie === 'S'), row('arg-X', 'Trouble', s => s.lie === 'X')].filter(r => r.count)
}

export interface TeeGame {
  count: number
  sg: number | null
  fairways: number
  of: number
  /** Drives whose finish the app only assumed. They are not in the fairway count. */
  unchecked: number
  penalties: number
  /** Measured drives that finished left or right of the line, and typical distance off it. */
  left: number
  right: number
  offLine: number | null
}
export function teeGame(shots: LabShot[]): TeeGame {
  const tee = shots.filter(s => s.cat === 'ott')
  const placed = tee.filter(s => s.endLie && s.endLie !== 'T' && !s.endGuess)
  const sides = tee.filter(s => s.side != null && s.reliable).map(s => s.side!)
  return {
    count: tee.length, sg: avgSg(tee), fairways: placed.filter(s => (s.endLie === 'F' || s.endLie === 'G' || s.endLie === 'hole') && !s.pen).length, of: placed.length, unchecked: tee.filter(s => s.endGuess).length,
    penalties: sum(tee.map(s => s.pen)), left: sides.filter(x => x < 0).length, right: sides.filter(x => x > 0).length, offLine: median(sides.map(Math.abs)),
  }
}

export interface ClubRow {
  club: string
  count: number
  sg: number | null
  greens: number
  /** Shots at a green with this club. */
  at: number
  /** Chips and part swings, left out of the length and direction below. */
  part: number
  /** Measured full shots: metres long, metres off line. */
  spread: { length: number; side: number; shot: LabShot }[]
  /** Average metres right (+) or left (−) of the line. */
  bias: number | null
  /** The middle two thirds of shots finish within this many metres of the club's own middle. */
  wide: number | null
}
export function clubRows(shots: LabShot[]): ClubRow[] {
  const by = new Map<string, LabShot[]>()
  for (const s of shots) if (s.club && s.cat !== 'putt') by.set(s.club, [...(by.get(s.club) ?? []), s])
  return [...by].map(([club, ss]) => {
    const measured = ss.filter(s => s.reliable && s.length != null && s.side != null)
    const full = fullSwings(measured, s => s.length!, s => s.dist)
    const spread = full.map(s => ({ length: s.length!, side: s.side!, shot: s }))
    const bias = spread.length ? sum(spread.map(x => x.side)) / spread.length : null
    const wide = spread.length >= 5 ? Math.sqrt(sum(spread.map(x => (x.side - bias!) ** 2)) / (spread.length - 1)) : null
    const app = ss.filter(s => s.cat === 'app' && !isLong(s, 'yards'))
    return { club, part: measured.length - full.length, count: ss.length, sg: avgSg(ss), greens: app.filter(onGreen).length, at: app.length, spread, bias, wide }
  })
}

export interface Focus {
  id: string
  title: string
  /** Strokes gained or lost per 18 holes. */
  per18: number
  count: number
  /** What the shots show. */
  facts: string
  /** What to do about it. */
  idea: string
}

/** Fewer shots than this say too little. */
export const FOCUS_MIN = 5

/** Where strokes go, split finer than the four parts of the game, worst first. */
export function focusList(lab: Lab, units: Units): Focus[] {
  if (!lab.holes) return []
  const k = 18 / lab.holes
  const len = (m: number | null, feet = false) => (m == null ? '' : feet && units === 'yards' ? `${Math.round(m / FT)} ft` : units === 'yards' ? `${Math.round(m / YD)} yd` : `${feet ? m.toFixed(1) : Math.round(m)} m`)
  const out: Focus[] = []
  const add = (id: string, title: string, ss: LabShot[], facts: string, idea: string) => {
    const w = known(ss)
    if (w.length >= FOCUS_MIN) out.push({ id, title, per18: sum(w.map(s => s.sg!)) * k, count: w.length, facts, idea })
  }
  const tee = teeGame(lab.shots)
  const sideWord = tee.left + tee.right >= 5 && Math.max(tee.left, tee.right) / (tee.left + tee.right) >= 0.65 ? `, ${Math.max(tee.left, tee.right)} of ${tee.left + tee.right} measured drives went ${tee.left > tee.right ? 'left' : 'right'}` : ''
  add('ott', 'Tee shots', lab.shots.filter(s => s.cat === 'ott'), `${tee.of ? `${tee.fairways} of ${tee.of} on the fairway` : `${tee.count} tee shots`}${tee.penalties ? `, ${tee.penalties} penalty stroke${tee.penalties === 1 ? '' : 's'}` : ''}${sideWord}.`, 'Pick two markers a fairway apart on the range. Hit 10 and count how many stay between them, then do the same with a shorter club.')
  for (const b of approachBands(lab.shots, units)) add(b.id, `Approaches ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}`, b.shots, `${b.greens} of ${b.count} on the green${b.leave == null ? '' : `, usually ${len(b.leave)} from the hole after`}.`, `Hit 10 balls to a target ${b.label.replace(/^(Up|Over)/, x => x.toLowerCase())} away and count how many would be on a green. Write down the number and beat it next time.`)
  const long = longShots(lab.shots, units)
  if (long) add('long', long.label, long.shots, `${long.leave == null ? `${long.count} shots` : `Usually ${len(long.leave)} left after it`}${long.penalties ? `, ${long.penalties} penalty stroke${long.penalties === 1 ? '' : 's'}` : ''}.`, 'You do not need to reach the green. Pick the club you hit straightest, choose the distance you like for the next shot, and count how many of 10 stay between two markers.')
  for (const g of shortGame(lab.shots)) add(g.id, `Short game from ${g.label.charAt(0).toLowerCase()}${g.label.slice(1)}`, g.shots, `${g.leave == null ? `${g.count} shots` : `Usually ${len(g.leave, true)} left after the shot`}${g.of ? `, down in two ${g.saved} of ${g.of} times` : ''}.`, g.id === 'arg-S' ? 'Hit 10 bunker shots and count how many are out and on the green. Distance control comes after that.' : 'Chip 10 balls from different spots to one hole and putt each one out. Count how many take two strokes.')
  const p = puttBands(lab.shots, units)
  const group = (id: string, title: string, bs: PuttBand[], idea: string, long = false) => {
    const ss = bs.flatMap(b => b.shots)
    const three = ss.filter(s => s.first && s.toGo != null && s.toGo >= 3).length
    add(id, title, ss, long ? `Usually ${len(median(ss.filter(s => s.left).map(s => s.left!)), true) || 'nothing'} left for the next one${three ? `, ${three} three-putt${three === 1 ? '' : 's'}` : ''}.` : `${sum(bs.map(b => b.made))} of ${sum(bs.map(b => b.of))} holed.`, idea)
  }
  const [s, m, l] = units === 'yards' ? ['up to 6 ft', '6 to 20 ft', 'over 20 ft'] : ['up to 2 m', '2 to 6 m', 'over 6 m']
  group('putt-short', `Putts ${s}`, p.slice(0, 2), `Place 5 balls in a circle ${units === 'yards' ? '4 ft' : '1.2 m'} from the hole. Go round until you have holed 20, and count the misses.`)
  group('putt-mid', `Putts ${m}`, p.slice(2, 4), 'Putt 10 balls from three distances. Aim for every miss to finish just past the hole.')
  group('putt-long', `Putts ${l}`, p.slice(4), `Putt from one end of the green to the other. Every ball should stop within ${units === 'yards' ? '4 ft' : '1.2 m'} of the hole.`, true)
  return out.sort((a, b) => a.per18 - b.per18)
}

/** The shots that cost and gained most. Penalties speak for themselves, so they are in as well. */
export function extremes(shots: LabShot[], n = 3) {
  const w = known(shots).slice().sort((a, b) => a.sg! - b.sg!)
  return { worst: w.filter(s => s.sg! < -0.3).slice(0, n), best: w.filter(s => s.sg! > 0.3).slice(-n).reverse() }
}
