import { distance } from './geo'
import type { Club, ClubType, Round } from './types'

/** Every common club. The ones marked `true` start in a new player's bag (14 clubs). */
const CATALOG: [string, string, ClubType, boolean][] = [
  ['D', 'Driver', 'driver', true],
  ['3W', '3 wood', 'wood', true],
  ['4W', '4 wood', 'wood', false],
  ['5W', '5 wood', 'wood', true],
  ['7W', '7 wood', 'wood', false],
  ['9W', '9 wood', 'wood', false],
  ['2H', '2 hybrid', 'hybrid', false],
  ['3H', '3 hybrid', 'hybrid', false],
  ['4H', '4 hybrid', 'hybrid', true],
  ['5H', '5 hybrid', 'hybrid', false],
  ['6H', '6 hybrid', 'hybrid', false],
  ['2i', '2 iron', 'iron', false],
  ['3i', '3 iron', 'iron', false],
  ['4i', '4 iron', 'iron', false],
  ['5i', '5 iron', 'iron', true],
  ['6i', '6 iron', 'iron', true],
  ['7i', '7 iron', 'iron', true],
  ['8i', '8 iron', 'iron', true],
  ['9i', '9 iron', 'iron', true],
  ['PW', 'Pitching wedge', 'wedge', true],
  ['GW', 'Gap wedge', 'wedge', true],
  ['AW', 'Approach wedge', 'wedge', false],
  ['SW', 'Sand wedge', 'wedge', true],
  ['LW', 'Lob wedge', 'wedge', true],
  ['PT', 'Putter', 'putter', true],
]

export const TYPE_ORDER: ClubType[] = ['driver', 'wood', 'hybrid', 'iron', 'wedge', 'putter']
export const TYPE_LABEL: Record<ClubType, string> = { driver: 'Driver', wood: 'Woods', hybrid: 'Hybrids', iron: 'Irons', wedge: 'Wedges', putter: 'Putter' }

export const defaultBag = (): Club[] => CATALOG.map(([id, name, type, inBag]) => ({ id, name, type, inBag, distance: null }))

/** The saved bag, plus any catalog clubs added to the app since it was saved. */
export function bagOf(saved: Club[] | undefined): Club[] {
  if (!saved) return defaultBag()
  const have = new Set(saved.map(c => c.id))
  return [...saved, ...defaultBag().filter(c => !have.has(c.id)).map(c => ({ ...c, inBag: false }))]
}

export const sortClubs = (cs: Club[]) => {
  const pos = new Map(CATALOG.map(([id], i) => [id, i]))
  return [...cs].sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || (pos.get(a.id) ?? 99) - (pos.get(b.id) ?? 99) || a.name.localeCompare(b.name))
}

/** Short label for chips, e.g. "7i", "PW", "52°". */
export const clubShort = (c: Club) => (c.id.startsWith('c-') ? c.name.slice(0, 6) : c.id === 'PT' ? 'Putt' : c.id)

/** A GPS mark worse than this is left out of club averages. */
export const MAX_ACCURACY = 20

export interface MeasuredShot {
  club: string
  metres: number
  roundId: string
  playedAt: string
  hole: number
  par: number
  /** 1 = the tee shot. */
  shot: number
  /** False when either GPS mark was weaker than MAX_ACCURACY — shown, not averaged. */
  reliable: boolean
}

/**
 * A shot's distance is from where it was hit (its mark) to the next mark on
 * the same hole — both real GPS positions. The last shot on a hole has no
 * next mark, so it has no distance.
 */
export function measuredShots(rounds: Round[]): MeasuredShot[] {
  const out: MeasuredShot[] = []
  for (const r of rounds) {
    if (r.deleted) continue
    for (const h of r.holes) {
      const shots = h.shots ?? []
      for (let i = 0; i < shots.length - 1; i++) {
        const a = shots[i]
        const b = shots[i + 1]
        if (!a.club) continue
        const m = distance(a, b)
        if (m < 1) continue
        out.push({ club: a.club, metres: m, roundId: r.id, playedAt: r.playedAt, hole: h.number, par: h.par, shot: i + 1, reliable: a.accuracy <= MAX_ACCURACY && b.accuracy <= MAX_ACCURACY })
      }
    }
  }
  return out
}

export interface ClubStat {
  club: string
  count: number
  median: number
  average: number
  longest: number
  shortest: number
  /** Middle half of shots (25th–75th percentile): how consistent the club is. */
  low: number
  high: number
}

const pct = (xs: number[], p: number) => {
  const i = (xs.length - 1) * p
  const lo = Math.floor(i)
  return xs[lo] + (xs[Math.ceil(i)] - xs[lo]) * (i - lo)
}

export function clubStats(shots: MeasuredShot[]): Map<string, ClubStat> {
  const by = new Map<string, number[]>()
  for (const s of shots) if (s.reliable) by.set(s.club, [...(by.get(s.club) ?? []), s.metres])
  const out = new Map<string, ClubStat>()
  for (const [club, ds] of by) {
    const xs = [...ds].sort((a, b) => a - b)
    out.set(club, {
      club,
      count: xs.length,
      median: pct(xs, 0.5),
      average: xs.reduce((a, b) => a + b, 0) / xs.length,
      longest: xs[xs.length - 1],
      shortest: xs[0],
      low: pct(xs, 0.25),
      high: pct(xs, 0.75),
    })
  }
  return out
}

/** The distance used for a club: typed in, else the typical tracked one (from 3 good shots). */
export const clubDistance = (c: Club, stats: Map<string, ClubStat>) => {
  const t = stats.get(c.id)
  return c.distance ?? (t && t.count >= 3 ? t.median : null)
}

/** Clubs in the bag from longest to shortest, with the step down to the next one (metres). */
export function gapping(bag: Club[], stats: Map<string, ClubStat>) {
  const list = bag
    .filter(c => c.inBag && c.type !== 'putter')
    .flatMap(c => {
      const d = clubDistance(c, stats)
      return d == null ? [] : [{ club: c, d }]
    })
    .sort((a, b) => b.d - a.d)
  return list.map((x, i) => ({ ...x, gap: i < list.length - 1 ? x.d - list[i + 1].d : null }))
}

/**
 * Suggests the shortest club in the bag that reaches the target, give or take a few metres.
 * The driver is only for the tee, and a chip or pitch well inside the shortest club gets no advice.
 * Uses only the player's own distances (typed in, or tracked); returns null when there are none.
 */
export function suggestClub(bag: Club[], stats: Map<string, ClubStat>, metres: number, onTee = true) {
  const known = bag
    .filter(c => c.inBag && c.type !== 'putter' && (onTee || c.type !== 'driver'))
    .map(c => ({ club: c, d: clubDistance(c, stats) }))
    .filter((x): x is { club: Club; d: number } => x.d != null)
    .sort((a, b) => a.d - b.d)
  if (!known.length || metres < known[0].d * 0.6) return null
  return known.find(x => x.d >= metres - 3) ?? known[known.length - 1]
}
