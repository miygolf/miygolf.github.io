import type { HoleScore, Round } from './types'

/** GIR: on the green in (par − 2) strokes or fewer. */
export function holeGir(h: HoleScore): boolean | null {
  if (h.gir !== null) return h.gir
  if (h.strokes == null || h.putts == null) return null
  return h.strokes - h.putts <= h.par - 2
}

export function roundTotals(r: Round) {
  const played = r.holes.filter(h => h.strokes != null)
  const strokes = played.reduce((s, h) => s + (h.strokes ?? 0), 0)
  const par = played.reduce((s, h) => s + h.par, 0)
  const puttHoles = played.filter(h => h.putts != null)
  const putts = puttHoles.reduce((s, h) => s + (h.putts ?? 0), 0)
  const fwHoles = played.filter(h => h.par > 3 && h.fairway && h.fairway !== 'na')
  const fwHit = fwHoles.filter(h => h.fairway === 'hit').length
  const girHoles = played.map(holeGir).filter((g): g is boolean => g !== null)
  const gir = girHoles.filter(Boolean).length
  return {
    holesPlayed: played.length,
    strokes,
    par,
    toPar: strokes - par,
    putts: puttHoles.length ? putts : null,
    fairways: { hit: fwHit, of: fwHoles.length },
    gir: { hit: gir, of: girHoles.length },
  }
}

export interface PlayerStats {
  rounds: number
  scoringAvg: number | null
  bestScore: number | null
  avgToPar: number | null
  fairwayPct: number | null
  girPct: number | null
  puttsPerRound: number | null
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/**
 * Stats from completed rounds. Scoring average and putts are given per
 * 18 holes (9-hole rounds count as half a round) so both can be mixed.
 */
export function playerStats(rounds: Round[]): PlayerStats {
  const done = rounds.filter(r => r.status === 'complete')
  const t = done.map(r => ({ r, t: roundTotals(r) })).filter(x => x.t.holesPlayed === x.r.holesCount)
  const per18 = (n: number, holes: number) => (n * 18) / holes
  const fw = t.reduce((a, x) => ({ hit: a.hit + x.t.fairways.hit, of: a.of + x.t.fairways.of }), { hit: 0, of: 0 })
  const gir = t.reduce((a, x) => ({ hit: a.hit + x.t.gir.hit, of: a.of + x.t.gir.of }), { hit: 0, of: 0 })
  const full = t.filter(x => x.r.holesCount === 18)
  return {
    rounds: t.length,
    scoringAvg: avg(t.map(x => per18(x.t.strokes, x.r.holesCount))),
    bestScore: full.length ? Math.min(...full.map(x => x.t.strokes)) : null,
    avgToPar: avg(t.map(x => per18(x.t.toPar, x.r.holesCount))),
    fairwayPct: fw.of ? (fw.hit / fw.of) * 100 : null,
    girPct: gir.of ? (gir.hit / gir.of) * 100 : null,
    puttsPerRound: avg(t.filter(x => x.t.putts != null).map(x => per18(x.t.putts!, x.r.holesCount))),
  }
}

export const fmt = {
  num: (n: number | null, d = 1) => (n == null ? '—' : n.toFixed(d)),
  pct: (n: number | null) => (n == null ? '—' : `${Math.round(n)}%`),
  toPar: (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`),
}

/** Plus handicaps are stored as negative numbers and shown with a "+". */
export const formatHandicap = (h: number | null) => (h == null ? '' : h < 0 ? `+${Math.abs(h).toFixed(1)}` : h.toFixed(1))
