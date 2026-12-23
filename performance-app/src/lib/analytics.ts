import { clubStats, measuredShots, type ClubStat } from './clubs'
import { holeGir, playerStats, roundTotals, type PlayerStats } from './stats'
import type { Round } from './types'
import { per18, roundSg, type Bench, type SgSplit } from './sg'

export type RangeKey = '5' | '10' | '20' | 'all'
export type HolesKey = 'all' | '18' | '9'
export interface PerfFilter {
  range: RangeKey
  holes: HolesKey
  /** 'all', or a course key from `courseKey`. */
  course: string
}
export const DEFAULT_FILTER: PerfFilter = { range: '10', holes: 'all', course: 'all' }

/** Rounds on a downloaded or own course share its id; quick rounds are grouped by name. */
export const courseKey = (r: Round) => r.courseId ?? `name:${r.courseName.trim().toLowerCase()}`

/** Only finished rounds with every hole scored are analysed. */
export function eligibleRounds(rounds: Round[]) {
  return rounds
    .filter(r => !r.deleted && r.status === 'complete')
    .filter(r => roundTotals(r).holesPlayed === r.holesCount)
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt))
}

export function courseOptions(rounds: Round[]) {
  const by = new Map<string, { key: string; name: string; count: number }>()
  for (const r of eligibleRounds(rounds)) {
    const key = courseKey(r)
    const c = by.get(key) ?? { key, name: r.courseName, count: 0 }
    c.count++
    by.set(key, c)
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export interface RoundPoint {
  id: string
  playedAt: string
  courseName: string
  holes: number
  strokes: number
  toPar: number
  /** To par scaled to 18 holes (a 9-hole round counts double). */
  toPar18: number
  putts: number | null
  putts18: number | null
  fairwayPct: number | null
  fairways: { hit: number; of: number }
  girPct: number | null
  gir: { hit: number; of: number }
  sample: boolean
  /** Strokes gained per 18 holes, from rounds with at least SG_MIN_HOLES holes entered shot by shot. */
  sg18: number | null
  /** Holes in this round that count for strokes gained. */
  sgHoles: number
}

/** A round needs this many holes entered shot by shot to get its own strokes gained point on the chart. */
export const SG_MIN_HOLES = 6

export interface MixRow {
  label: string
  count: number
  pct: number
}

export interface ParRow {
  par: number
  holes: number
  average: number
  toPar: number
}

export interface Analysis {
  /** Rounds in the chosen set, oldest first. */
  points: RoundPoint[]
  stats: PlayerStats
  /** The same number of rounds just before the chosen set (for "last N" ranges). */
  previous: { stats: PlayerStats; rounds: number } | null
  /** True when the set mixes 9- and 18-hole rounds, so per-round charts scale to 18. */
  mixed: boolean
  matchingRounds: number
  mix: MixRow[]
  byPar: ParRow[]
  putting: { holes: number; onePutt: number | null; threePutt: number | null; perGir: number | null }
  /** Tee shots with the Driver on par 4s and 5s, measured from GPS marks. */
  driving: { stat: ClubStat | null; weak: number }
  /** Strokes gained over every hole entered shot by shot in these rounds, scaled to 18 holes. */
  sg: { holes: number; rounds: number; avg18: SgSplit | null; total: SgSplit | null }
}

const pct = (hit: number, of: number) => (of ? (hit / of) * 100 : null)

function toPoint(r: Round, bench: Bench): RoundPoint {
  const t = roundTotals(r)
  const sg = roundSg(r, bench)
  const k = 18 / r.holesCount
  return {
    id: r.id,
    playedAt: r.playedAt,
    courseName: r.courseName,
    holes: r.holesCount,
    strokes: t.strokes,
    toPar: t.toPar,
    toPar18: t.toPar * k,
    putts: t.putts,
    putts18: t.putts == null ? null : (t.putts * 18) / t.puttHoles,
    fairwayPct: pct(t.fairways.hit, t.fairways.of),
    fairways: t.fairways,
    girPct: pct(t.gir.hit, t.gir.of),
    gir: t.gir,
    sample: !!r.sample,
    sg18: sg.holes >= SG_MIN_HOLES ? per18(sg.split, sg.holes).total : null,
    sgHoles: sg.holes,
  }
}

function sgOver(rounds: Round[], bench: Bench): Analysis['sg'] {
  const total: SgSplit = { ott: 0, app: 0, arg: 0, putt: 0, total: 0 }
  let holes = 0
  let n = 0
  for (const r of rounds) {
    const s = roundSg(r, bench)
    if (!s.holes) continue
    n++
    holes += s.holes
    for (const k of Object.keys(total) as (keyof SgSplit)[]) total[k] += s.split[k]
  }
  return { holes, rounds: n, avg18: holes ? per18(total, holes) : null, total: holes ? total : null }
}

const MIX: [string, (d: number) => boolean][] = [
  ['Eagle or better', d => d <= -2],
  ['Birdie', d => d === -1],
  ['Par', d => d === 0],
  ['Bogey', d => d === 1],
  ['Double bogey', d => d === 2],
  ['Triple or worse', d => d >= 3],
]

/** `bench`: who strokes gained is measured against (8–16 handicap by default). */
export function analyse(rounds: Round[], f: PerfFilter, bench: Bench = 'hcp'): Analysis {
  const pool = eligibleRounds(rounds).filter(r => (f.holes === 'all' || r.holesCount === Number(f.holes)) && (f.course === 'all' || courseKey(r) === f.course))
  const n = f.range === 'all' ? pool.length : Number(f.range)
  const current = pool.slice(-n)
  const before = f.range === 'all' ? [] : pool.slice(Math.max(0, pool.length - 2 * n), pool.length - n)

  const holes = current.flatMap(r => r.holes.filter(h => h.strokes != null))
  const mix = MIX.map(([label, test]) => {
    const count = holes.filter(h => test(h.strokes! - h.par)).length
    return { label, count, pct: holes.length ? (count / holes.length) * 100 : 0 }
  })

  const byPar = [3, 4, 5]
    .map(par => {
      const hs = holes.filter(h => h.par === par)
      const average = hs.length ? hs.reduce((s, h) => s + h.strokes!, 0) / hs.length : 0
      return { par, holes: hs.length, average, toPar: average - par }
    })
    .filter(p => p.holes > 0)

  const putted = holes.filter(h => h.putts != null)
  const girHoles = putted.filter(h => holeGir(h) === true)
  const putting = {
    holes: putted.length,
    onePutt: putted.length ? pct(putted.filter(h => h.putts! <= 1).length, putted.length) : null,
    threePutt: putted.length ? pct(putted.filter(h => h.putts! >= 3).length, putted.length) : null,
    perGir: girHoles.length ? girHoles.reduce((s, h) => s + h.putts!, 0) / girHoles.length : null,
  }

  const drives = measuredShots(current).filter(s => s.club === 'D' && s.shot === 1 && s.par >= 4)
  const driving = { stat: clubStats(drives).get('D') ?? null, weak: drives.filter(s => !s.reliable).length }

  return {
    points: current.map(r => toPoint(r, bench)),
    stats: playerStats(current),
    previous: before.length >= Math.min(3, n) && before.length > 0 ? { stats: playerStats(before), rounds: before.length } : null,
    mixed: new Set(current.map(r => r.holesCount)).size > 1,
    matchingRounds: pool.length,
    mix,
    byPar,
    putting,
    driving,
    sg: sgOver(current, bench),
  }
}

/** Change from the earlier set, signed so that positive always means "better". */
export function improvement(now: number | null, before: number | null, better: 'lower' | 'higher') {
  if (now == null || before == null) return null
  return better === 'lower' ? before - now : now - before
}

/** Rounded "nice" axis ticks that cover [min, max]. */
export function niceTicks(min: number, max: number, count = 4) {
  if (min === max) {
    min -= 1
    max += 1
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? 10 * mag
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return ticks
}
