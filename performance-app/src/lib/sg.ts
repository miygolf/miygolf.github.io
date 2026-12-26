import type { HoleScore, Lie, Round, TrackedShot } from './types'

/**
 * Strokes gained: how many strokes a golfer needs from where the ball was, minus how many from where it
 * finished, minus the stroke itself and any penalty. The same sum for every shot, so a shot is never worth
 * more or less because of what came after it: moving the ball nowhere always costs exactly 1.
 *
 * BASE is the tour table: average strokes a PGA Tour player needs to hole out from each lie and distance
 * (yards off the green, feet on it), approximate, after Mark Broadie. The /practice/ app uses the same one.
 * GAP is what a typical 8–16 handicapper needs on top of that.
 */
const BASE: Record<Lie, [number, number][]> = {
  T: [[100, 2.92], [120, 2.99], [140, 2.97], [160, 2.99], [180, 3.05], [200, 3.12], [220, 3.17], [240, 3.25], [260, 3.45], [280, 3.65], [300, 3.71], [320, 3.79], [340, 3.86], [360, 3.92], [380, 3.96], [400, 3.99], [420, 4.02], [440, 4.08], [460, 4.17], [480, 4.28], [500, 4.41], [520, 4.54], [540, 4.65], [560, 4.74], [580, 4.79], [600, 4.82]],
  F: [[5, 2.10], [10, 2.18], [20, 2.40], [40, 2.60], [60, 2.70], [80, 2.75], [100, 2.80], [120, 2.85], [140, 2.91], [160, 2.98], [180, 3.08], [200, 3.19], [220, 3.32], [240, 3.45], [260, 3.58], [280, 3.69], [300, 3.78], [320, 3.84], [340, 3.88], [360, 3.95], [380, 4.03], [400, 4.11], [420, 4.15], [440, 4.20], [460, 4.29], [480, 4.40], [500, 4.53], [520, 4.66], [540, 4.78], [560, 4.86], [580, 4.94], [600, 5.01]],
  R: [[5, 2.30], [10, 2.40], [20, 2.59], [40, 2.78], [60, 2.91], [80, 2.96], [100, 3.02], [120, 3.08], [140, 3.15], [160, 3.23], [180, 3.31], [200, 3.42], [220, 3.53], [240, 3.64], [260, 3.74], [280, 3.83], [300, 3.90], [320, 3.95], [340, 4.02], [360, 4.11], [380, 4.21], [400, 4.30], [420, 4.34], [440, 4.39], [460, 4.48], [480, 4.59], [500, 4.70], [520, 4.81], [540, 4.92], [560, 5.02], [580, 5.10], [600, 5.18]],
  S: [[5, 2.40], [10, 2.43], [20, 2.53], [40, 2.82], [60, 3.15], [80, 3.24], [100, 3.23], [120, 3.21], [140, 3.22], [160, 3.28], [180, 3.40], [200, 3.55], [220, 3.70], [240, 3.84], [260, 3.93], [280, 4.00], [300, 4.04], [320, 4.12], [340, 4.26], [360, 4.41], [380, 4.55], [400, 4.69], [420, 4.73], [440, 4.78], [460, 4.87], [480, 4.98], [500, 5.09], [520, 5.20], [540, 5.30], [560, 5.40], [580, 5.48], [600, 5.56]],
  X: [[20, 3.20], [60, 3.50], [100, 3.80], [120, 3.78], [140, 3.80], [160, 3.81], [180, 3.82], [200, 3.87], [220, 3.92], [240, 3.97], [260, 4.03], [280, 4.10], [300, 4.20], [320, 4.31], [340, 4.44], [360, 4.56], [380, 4.66], [400, 4.75], [420, 4.84], [440, 4.94], [460, 5.03], [480, 5.13], [500, 5.22], [520, 5.32], [540, 5.41], [560, 5.51], [580, 5.60], [600, 5.70]],
  G: [[1, 1.00], [2, 1.01], [3, 1.04], [4, 1.13], [5, 1.23], [6, 1.34], [7, 1.42], [8, 1.50], [9, 1.56], [10, 1.61], [15, 1.78], [20, 1.87], [30, 1.98], [40, 2.06], [50, 2.14], [60, 2.21], [90, 2.40]],
}

/** Who strokes gained is measured against. */
export type Bench = 'hcp' | 'tour'
export const BENCHES: { value: Bench; label: string }[] = [
  { value: 'hcp', label: '8–16 handicap' },
  { value: 'tour', label: 'PGA Tour' },
]
export const benchNote = (b: Bench) =>
  b === 'hcp'
    ? 'Compared with a typical 8–16 handicap golfer. Plus means better than that golfer, 0 means you played like one.'
    : 'Compared with the average PGA Tour player (approximate, after Mark Broadie). Plus means better than a tour player, so most club golfers are below 0.'
/** "vs …" wording for short labels. */
export const benchVs = (b: Bench) => (b === 'hcp' ? 'a typical 8–16 handicapper' : 'the PGA Tour average')

/**
 * Extra strokes a golfer of about handicap 12 (the middle of 8–16) needs to hole out, by lie and distance.
 * Source: M. Broadie, "Assessing golfer performance using Golfmetrics" (Science and Golf V, 2008), amateurs
 * scoring 70–83 and 84–97, taken 60% of the way to the second group (an average score of about 85).
 * On the green: read off its chart of putts by distance. Off it: worked out backwards from its greens hit and
 * distance left, from the fairway, the rough and sand. Beyond 60 ft and 200 yards it is an estimate.
 * Check: over a normal par 72 it adds up to about 16 strokes, which is what other tables give handicap 12.
 */
const GAP: Record<Lie, [number, number][]> = {
  G: [[1, 0], [2, 0.03], [3, 0.155], [4, 0.235], [5, 0.26], [6, 0.25], [8, 0.22], [10, 0.19], [15, 0.135], [20, 0.105], [30, 0.09], [40, 0.105], [60, 0.15], [90, 0.22]],
  F: [[5, 0.38], [10, 0.46], [20, 0.48], [40, 0.48], [60, 0.5], [80, 0.54], [100, 0.58], [125, 0.63], [150, 0.68], [175, 0.73], [200, 0.78], [250, 0.84], [300, 0.88], [350, 0.93], [400, 1], [500, 1.13], [600, 1.25]],
  // Thick grass costs amateurs less extra than it costs the Tour.
  R: [[5, 0.32], [10, 0.38], [20, 0.39], [40, 0.4], [60, 0.41], [80, 0.44], [100, 0.48], [125, 0.52], [150, 0.57], [175, 0.62], [200, 0.68], [250, 0.76], [300, 0.82], [350, 0.88], [400, 0.95], [500, 1.08], [600, 1.2]],
  S: [[5, 0.55], [10, 0.62], [20, 0.64], [40, 0.66], [60, 0.68], [100, 0.75], [150, 0.82], [200, 0.9], [300, 1], [400, 1.08], [600, 1.3]],
  X: [[20, 0.5], [60, 0.55], [100, 0.6], [200, 0.75], [300, 0.86], [400, 0.97], [600, 1.22]],
  T: [[100, 0.55], [150, 0.64], [200, 0.76], [250, 0.79], [300, 0.82], [350, 0.88], [400, 0.97], [450, 1.08], [500, 1.14], [600, 1.25]],
}

export const LIES: { id: Lie; name: string; short: string }[] = [
  { id: 'T', name: 'Tee', short: 'Tee' },
  { id: 'F', name: 'Fairway', short: 'Fairway' },
  { id: 'R', name: 'Rough', short: 'Rough' },
  { id: 'S', name: 'Sand', short: 'Sand' },
  { id: 'X', name: 'Trees / trouble', short: 'Trouble' },
  { id: 'G', name: 'Green', short: 'Green' },
]
export const lieName = (l: Lie) => LIES.find(x => x.id === l)?.name ?? l

export type SgCat = 'ott' | 'app' | 'arg' | 'putt'
export const SG_CATS: { id: SgCat; name: string }[] = [
  { id: 'ott', name: 'Off the tee' },
  { id: 'app', name: 'Approach' },
  { id: 'arg', name: 'Around the green' },
  { id: 'putt', name: 'Putting' },
]

const M_PER_YD = 0.9144
const M_PER_FT = 0.3048
/** Benchmark units: yards off the green, feet on it. */
const benchDist = (lie: Lie, m: number) => (lie === 'G' ? m / M_PER_FT : m / M_PER_YD)

/** Straight lines between the points of a table, and on past its last one. */
function read(t: [number, number][], d: number) {
  if (d <= t[0][0]) return t[0][1]
  for (let i = 1; i < t.length; i++) {
    if (d <= t[i][0]) {
      const [x0, y0] = t[i - 1]
      const [x1, y1] = t[i]
      return y0 + ((y1 - y0) * (d - x0)) / (x1 - x0)
    }
  }
  const [x0, y0] = t[t.length - 2]
  const [x1, y1] = t[t.length - 1]
  return y1 + ((y1 - y0) / (x1 - x0)) * (d - x1)
}

/** Average strokes to hole out from this lie and distance (metres), for a tour player or a typical 8–16 handicapper. */
export function expected(lie: Lie, metres: number, bench: Bench = 'tour') {
  const d = benchDist(lie, metres)
  if (lie === 'T' && d < 100) lie = 'F'
  const tour = read(BASE[lie] ?? BASE.F, d)
  return bench === 'tour' ? tour : tour + read(GAP[lie] ?? GAP.F, d)
}

/** Same rule as /practice/: on the green = putting, tee shot on a par 4/5 = off the tee, within 30 yd = around the green. */
export function category(s: TrackedShot, par: number): SgCat {
  if (s.lie === 'G') return 'putt'
  if (s.lie === 'T' && par >= 4) return 'ott'
  return (s.dist ?? Infinity) / M_PER_YD <= 30 ? 'arg' : 'app'
}

export const trackStrokes = (track: TrackedShot[]) => track.reduce((n, s) => n + 1 + (s.pen ?? 0), 0)
export const trackPutts = (track: TrackedShot[]) => track.filter(s => s.lie === 'G').length

export type SgSplit = Record<SgCat, number> & { total: number }
const zero = (): SgSplit => ({ ott: 0, app: 0, arg: 0, putt: 0, total: 0 })

export interface HoleSg {
  split: SgSplit
  /** Strokes gained for each shot, in order. */
  perShot: { cat: SgCat; sg: number }[]
}

/** Strokes gained for one hole, or null unless the shots entered add up to the hole's score. */
export function holeSg(h: HoleScore, bench: Bench = 'hcp'): HoleSg | null {
  const track = h.track
  if (!track?.length || h.strokes == null || trackStrokes(track) !== h.strokes || track.some(s => s.dist == null)) return null
  const split = zero()
  const perShot = track.map((s, i) => {
    const next = track[i + 1]
    const end = next ? expected(next.lie, next.dist!, bench) : 0
    const cat = category(s, h.par)
    const sg = expected(s.lie, s.dist!, bench) - end - 1 - (s.pen ?? 0)
    split[cat] += sg
    split.total += sg
    return { cat, sg }
  })
  return { split, perShot }
}

/** The sum behind one shot's strokes gained, for showing how it works. */
export interface SgWhy {
  bench: Bench
  /** Average strokes that golfer needs from where the ball was, and from where it finished. */
  before: number
  after: number
  pen: number
  sg: number
}
export function sgWhy(h: HoleScore, i: number, bench: Bench): SgWhy | null {
  const sg = holeSg(h, bench)
  const s = h.track?.[i]
  if (!sg || !s) return null
  const next = h.track![i + 1]
  return { bench, before: expected(s.lie, s.dist!, bench), after: next ? expected(next.lie, next.dist!, bench) : 0, pen: s.pen ?? 0, sg: sg.perShot[i].sg }
}

export interface RoundSg {
  /** Holes that count (shots match the score). */
  holes: number
  split: SgSplit
  /** Holes with shots entered that don't add up to the score yet, or miss a distance. */
  unmatched: number
}

export function roundSg(r: Round, bench: Bench = 'hcp'): RoundSg {
  const split = zero()
  let holes = 0
  let unmatched = 0
  for (const h of r.holes) {
    if (!h.track?.length) continue
    const sg = holeSg(h, bench)
    if (!sg) {
      unmatched++
      continue
    }
    holes++
    for (const k of Object.keys(split) as (keyof SgSplit)[]) split[k] += sg.split[k]
  }
  return { holes, split, unmatched }
}

/** Scale a total over `holes` holes to 18 holes. */
export function per18(split: SgSplit, holes: number): SgSplit {
  const k = holes ? 18 / holes : 0
  return { ott: split.ott * k, app: split.app * k, arg: split.arg * k, putt: split.putt * k, total: split.total * k }
}

/** Strokes gained, signed, with a real minus sign: "+0.4", "−1.2", "0.0". */
export function fmtSg(v: number, digits = 1) {
  const r = Number(v.toFixed(digits))
  return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(digits)
}

/** Short distance for the green: feet for yards users, metres otherwise. */
export const greenUnit = (units: 'yards' | 'metres') => (units === 'yards' ? 'ft' : 'm')
export const toGreenUnit = (m: number, units: 'yards' | 'metres') => (units === 'yards' ? m / M_PER_FT : m)
export const fromGreenUnit = (v: number, units: 'yards' | 'metres') => (units === 'yards' ? v * M_PER_FT : v)
