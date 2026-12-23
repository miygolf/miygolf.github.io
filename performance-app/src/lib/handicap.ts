import { cardDone, holeDone, roundTotals } from './stats'
import type { HoleScore, Round } from './types'

/**
 * A handicap index worked out the World Handicap System way, from the rounds in the app.
 * It is not an official index: only a golf association or club can give one.
 *
 *   differential = (113 / slope) × (adjusted gross score − course rating)
 *   index        = average of the best 8 of the last 20 differentials (fewer with fewer rounds)
 *
 * Adjusted gross: each hole counts for at most a net double bogey (par + 2 + strokes received),
 * or par + 5 until there is an index. Two 9-hole rounds are joined, in order, into one 18-hole
 * score. Caps, exceptional-score cuts and the daily playing-conditions adjustment are left out.
 */

/** Rank used when a course has no stroke index: a common odd/even spread. */
const SPREAD = [7, 13, 3, 17, 5, 11, 1, 15, 9, 8, 14, 4, 18, 6, 12, 2, 16, 10]

export const hasStrokeIndex = (holes: HoleScore[]) => holes.length > 0 && holes.every(h => !!h.si)

/**
 * Strokes received on each hole for a course handicap over these holes, hardest hole first.
 * Two nines that both use 1–9 (or odd numbers) work too: holes are ranked, not matched by number.
 * A plus handicap gives strokes back, starting at the easiest hole.
 */
export function strokesReceived(holes: HoleScore[], hcp: number | null | undefined): number[] {
  const n = holes.length
  if (!hcp || !n) return holes.map(() => 0)
  const known = hasStrokeIndex(holes)
  const order = holes.map((h, i) => ({ i, si: known ? h.si! : SPREAD[i % 18] })).sort((a, b) => a.si - b.si || a.i - b.i)
  const give = hcp < 0
  const total = Math.round(Math.abs(hcp))
  const each = Math.floor(total / n)
  const extra = total % n
  const out = new Array<number>(n).fill(0)
  order.forEach((o, rank) => {
    const s = each + ((give ? n - 1 - rank : rank) < extra ? 1 : 0)
    out[o.i] = s === 0 ? 0 : give ? -s : s
  })
  return out
}

/** Strokes the player gets on this course. Rating is the 18-hole rating; for 9 holes, half of everything is used. */
export function courseHandicap(index: number, tee: { rating: number; slope: number } | null | undefined, par: number, holes: number) {
  const k = holes / 18
  if (!tee) return Math.round(index * k)
  return Math.round(index * k * (tee.slope / 113) + (tee.rating * k - par))
}

/** The score for handicap purposes: every hole capped at a net double bogey, which is also what a picked-up hole counts as. */
export function adjustedGross(holes: HoleScore[], hcp: number | null) {
  const got = strokesReceived(holes, hcp)
  return holes.reduce((s, h, i) => {
    const cap = hcp == null ? h.par + 5 : h.par + 2 + got[i]
    return s + (h.strokes == null ? (h.picked ? cap : 0) : Math.min(h.strokes, cap))
  }, 0)
}

/** How many of the latest differentials count, and the adjustment, by number of scores (WHS Rule 5.2a). */
export function countsFor(n: number): { use: number; adjust: number } | null {
  if (n < 3) return null
  if (n === 3) return { use: 1, adjust: -2 }
  if (n === 4) return { use: 1, adjust: -1 }
  if (n === 5) return { use: 1, adjust: 0 }
  if (n === 6) return { use: 2, adjust: -1 }
  if (n <= 8) return { use: 2, adjust: 0 }
  if (n <= 11) return { use: 3, adjust: 0 }
  if (n <= 14) return { use: 4, adjust: 0 }
  if (n <= 16) return { use: 5, adjust: 0 }
  if (n <= 18) return { use: 6, adjust: 0 }
  if (n === 19) return { use: 7, adjust: 0 }
  return { use: 8, adjust: 0 }
}

const r1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10

export function indexFrom(diffs: number[]): number | null {
  const last = diffs.slice(-20)
  const rule = countsFor(last.length)
  if (!rule) return null
  const best = [...last].sort((a, b) => a - b).slice(0, rule.use)
  return Math.min(54, r1(best.reduce((a, b) => a + b, 0) / best.length + rule.adjust))
}

export interface Differential {
  /** One round, or the two 9-hole rounds that were joined. */
  rounds: Round[]
  playedAt: string
  gross: number
  /** Holes picked up, which have no score in `gross`. */
  picked: number
  adjusted: number
  rating: number
  slope: number
  /** True when no course rating was entered, so par and slope 113 were used. */
  estimated: boolean
  value: number
  /** Index after this score (null until there are 3 scores). */
  index: number | null
  /** One of the scores the current index is made of. */
  counting: boolean
}

export interface HandicapResult {
  index: number | null
  list: Differential[]
  /** Scores still needed before the first index. */
  need: number
  /** A 9-hole round waiting for another one to be joined with. */
  waitingNine: Round | null
  /** How many counted scores used par because the course rating is missing. */
  estimated: number
  sample: boolean
  /** Finished rounds left out because holes have no score, latest first. */
  skipped: { round: Round; holes: number[] }[]
}

export function handicapFrom(rounds: Round[]): HandicapResult {
  const done = rounds.filter(r => !r.deleted && r.status === 'complete' && cardDone(r))
  // Demo rounds only count while there are no real ones.
  const real = done.filter(r => !r.sample)
  const pool = (real.length ? real : done).slice().sort((a, b) => a.playedAt.localeCompare(b.playedAt))
  const list: Differential[] = []
  let index: number | null = null
  let nine: { r: Round; adjusted: number; rating: number; slope: number; estimated: boolean } | null = null

  for (const r of pool) {
    const par = r.holes.reduce((s, h) => s + h.par, 0)
    const k = r.holesCount / 18
    const hcp: number | null = index == null ? null : courseHandicap(index, r.tee, par, r.holesCount)
    const part = {
      r,
      adjusted: adjustedGross(r.holes, hcp),
      rating: r.tee ? r.tee.rating * k : par,
      slope: r.tee?.slope ?? 113,
      estimated: !r.tee,
    }
    if (r.holesCount === 9 && !nine) {
      nine = part
      continue
    }
    const both = r.holesCount === 9 && nine ? [nine, part] : [part]
    if (r.holesCount === 9) nine = null
    const adjusted = both.reduce((s, x) => s + x.adjusted, 0)
    const rating = both.reduce((s, x) => s + x.rating, 0)
    const slope = both.reduce((s, x) => s + x.slope, 0) / both.length
    const value = r1((113 / slope) * (adjusted - rating))
    const d: Differential = {
      rounds: both.map(x => x.r),
      playedAt: r.playedAt,
      gross: both.reduce((s, x) => s + roundTotals(x.r).strokes, 0),
      picked: both.reduce((s, x) => s + roundTotals(x.r).picked, 0),
      adjusted,
      rating,
      slope,
      estimated: both.some(x => x.estimated),
      value,
      index: null,
      counting: false,
    }
    list.push(d)
    index = d.index = indexFrom(list.map(x => x.value))
  }

  const recent = list.slice(-20)
  const rule = countsFor(recent.length)
  if (rule) for (const d of [...recent].sort((a, b) => a.value - b.value || b.playedAt.localeCompare(a.playedAt)).slice(0, rule.use)) d.counting = true
  return {
    index,
    list,
    need: Math.max(0, 3 - list.length),
    waitingNine: nine?.r ?? null,
    estimated: list.filter(d => d.counting && d.estimated).length,
    sample: !real.length && done.length > 0,
    skipped: rounds
      .filter(r => !r.deleted && !r.sample && r.status === 'complete' && !cardDone(r) && r.holes.some(holeDone))
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .map(round => ({ round, holes: round.holes.filter(h => !holeDone(h)).map(h => h.number) })),
  }
}
