import type { HoleScore } from './types'

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** "Birdie", "Bogey"… for a score on a par. */
export function scoreName(strokes: number, par: number) {
  if (strokes === 1) return 'Hole in one'
  const d = strokes - par
  if (d <= -3) return 'Albatross'
  return { '-2': 'Eagle', '-1': 'Birdie', '0': 'Par', '1': 'Bogey', '2': 'Double', '3': 'Triple' }[String(d)] ?? `+${d}`
}

/** A score, with no more putts than strokes. */
export const putScore = (h: HoleScore, strokes: number): Partial<HoleScore> => ({ strokes, picked: undefined, putts: h.putts != null && h.putts > strokes ? strokes : h.putts })

/** One up or down. The first tap gives par, or a birdie on the way down. */
export const stepScore = (h: HoleScore, d: 1 | -1) => putScore(h, h.strokes == null ? (d === 1 ? h.par : Math.max(1, h.par - 1)) : clamp(h.strokes + d, 1, 15))

/** One putt up or down (watch). The first tap gives two putts, or one on the way down. */
export const stepPutts = (h: HoleScore, d: 1 | -1): Partial<HoleScore> => ({ putts: clamp(h.putts == null ? (d === 1 ? 2 : 1) : h.putts + d, 0, Math.min(6, h.strokes ?? 6)) })

export const noScore = (): Partial<HoleScore> => ({ strokes: null, picked: undefined, putts: null })
export const pickUp = (): Partial<HoleScore> => ({ strokes: null, picked: true, putts: null })
