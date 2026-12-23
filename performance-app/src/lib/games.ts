import { strokesReceived } from './handicap'
import type { GameId, HoleScore, Round } from './types'

export const GAMES: { value: GameId; label: string; note: string }[] = [
  { value: 'stroke', label: 'Stroke', note: 'Lowest total wins. Net = score minus handicap.' },
  { value: 'stableford', label: 'Stableford', note: 'Points per hole after handicap strokes: bogey 1, par 2, birdie 3. Most points wins.' },
  { value: 'match', label: 'Match', note: 'Two players, hole by hole. The higher handicap gets the difference in strokes.' },
  { value: 'skins', label: 'Skins', note: 'Win a hole outright to take the skin. A tied hole carries over to the next.' },
]
export const gameName = (g: GameId | undefined) => GAMES.find(x => x.value === (g ?? 'stroke'))!.label

export interface Player {
  id: string
  name: string
  hcp: number | null
  strokes: (number | null)[]
}

/** Everyone in the flight, the app's owner first. */
export const playersOf = (r: Round, me = 'You'): Player[] => [
  { id: 'me', name: me, hcp: r.playing ?? null, strokes: r.holes.map(h => h.strokes) },
  ...(r.partners ?? []).map(p => ({ ...p, strokes: r.holes.map((_, i) => p.strokes[i] ?? null) })),
]

/** Stableford points for one hole: net par 2, net birdie 3, net bogey 1, worse 0. */
export const stableford = (strokes: number, par: number, received: number) => Math.max(0, 2 + par + received - strokes)

export interface Line extends Player {
  thru: number
  gross: number
  toPar: number
  /** Gross minus the strokes received on the holes played so far. */
  net: number
  netToPar: number
  points: number
}

export function lines(r: Round, me?: string): Line[] {
  return playersOf(r, me).map(p => {
    const got = strokesReceived(r.holes, p.hcp)
    const l: Line = { ...p, thru: 0, gross: 0, toPar: 0, net: 0, netToPar: 0, points: 0 }
    p.strokes.forEach((s, i) => {
      if (s == null) return
      const par = r.holes[i].par
      l.thru++
      l.gross += s
      l.toPar += s - par
      l.net += s - got[i]
      l.netToPar += s - got[i] - par
      l.points += stableford(s, par, got[i])
    })
    return l
  })
}

/** Strokes given in match play and skins: everyone plays off the lowest handicap in the flight. */
export function offLowest(holes: HoleScore[], ps: Player[]): number[][] {
  const low = Math.min(...ps.map(p => p.hcp ?? 0))
  return ps.map(p => strokesReceived(holes, (p.hcp ?? 0) - low))
}

export interface SkinsResult {
  /** Skins per player, in player order. */
  won: number[]
  /** Skins waiting to be won. */
  carry: number
  /** Winner index per decided hole: a player, or null when tied. */
  holes: { hole: number; winner: number | null; worth: number }[]
}

export function skins(r: Round): SkinsResult {
  const ps = playersOf(r)
  const got = offLowest(r.holes, ps)
  const out: SkinsResult = { won: ps.map(() => 0), carry: 0, holes: [] }
  for (let i = 0; i < r.holes.length; i++) {
    if (ps.some(p => p.strokes[i] == null)) break // holes are settled in order
    const net = ps.map((p, k) => p.strokes[i]! - got[k][i])
    const best = Math.min(...net)
    const winners = net.flatMap((n, k) => (n === best ? [k] : []))
    out.carry++
    if (winners.length === 1) {
      out.won[winners[0]] += out.carry
      out.holes.push({ hole: r.holes[i].number, winner: winners[0], worth: out.carry })
      out.carry = 0
    } else out.holes.push({ hole: r.holes[i].number, winner: null, worth: out.carry })
  }
  return out
}

export interface MatchResult {
  /** Holes the first player is up (negative: down). */
  up: number
  thru: number
  left: number
  over: boolean
  /** "3 & 2", "2 up", "All square"… from the leader's side. */
  text: string
}

export function match(r: Round): MatchResult | null {
  const ps = playersOf(r).slice(0, 2)
  if (ps.length < 2) return null
  const got = offLowest(r.holes, ps)
  const n = r.holes.length
  let up = 0
  let thru = 0
  for (let i = 0; i < n; i++) {
    if (ps[0].strokes[i] == null || ps[1].strokes[i] == null) continue
    const a = ps[0].strokes[i]! - got[0][i]
    const b = ps[1].strokes[i]! - got[1][i]
    up += a < b ? 1 : a > b ? -1 : 0
    thru++
    if (Math.abs(up) > n - thru) break // decided: later holes don't change the result
  }
  const left = n - thru
  const over = Math.abs(up) > left || left === 0
  const lead = Math.abs(up)
  const text = lead === 0 ? 'All square' : over && left > 0 ? `${lead} & ${left}` : `${lead} up`
  return { up, thru, left, over, text }
}

/**
 * System 36, used at many company golf days in Malaysia: par or better earns 2 points, a bogey 1,
 * anything else 0. Handicap = 36 − points; net = gross − handicap. Needs all 18 holes.
 */
export function system36(holes: HoleScore[]) {
  if (holes.length !== 18 || holes.some(h => h.strokes == null)) return null
  const points = holes.reduce((s, h) => s + (h.strokes! <= h.par ? 2 : h.strokes! === h.par + 1 ? 1 : 0), 0)
  const gross = holes.reduce((s, h) => s + h.strokes!, 0)
  return { points, handicap: 36 - points, net: gross - (36 - points) }
}

/** One line for the top of the scorecard: who is winning right now. */
export function standing(r: Round, me = 'You'): string | null {
  const ls = lines(r, me)
  const g = r.game ?? 'stroke'
  const played = ls.filter(l => l.thru > 0)
  if (!played.length) return null
  if (g === 'match' && ls.length > 1) {
    const m = match(r)!
    if (!m.thru) return null
    if (m.up === 0) return m.over ? 'Match halved' : `All square thru ${m.thru}`
    const who = m.up > 0 ? ls[0].name : ls[1].name
    return m.over ? `${who} won ${m.text}` : `${who} ${m.text} thru ${m.thru}`
  }
  if (g === 'skins' && ls.length > 1) {
    const s = skins(r)
    if (!s.holes.length) return null
    const top = Math.max(...s.won)
    const who = ls.filter((_, i) => s.won[i] === top).map(l => l.name)
    return `${top ? `${who.join(', ')}: ${top} skin${top === 1 ? '' : 's'}` : 'No skins won yet'}${s.carry ? ` · ${s.carry} carried over` : ''}`
  }
  if (ls.length === 1) return g === 'stableford' ? `${ls[0].points} points` : null
  const key = (l: Line) => (g === 'stableford' ? -(l.points - 2 * l.thru) : l.netToPar)
  const best = Math.min(...played.map(key))
  const who = played.filter(l => key(l) === best)
  const names = who.map(l => l.name).join(', ')
  if (g === 'stableford') return `${names} lead${who.length === 1 && names !== 'You' ? 's' : ''} · ${who[0].points} pts`
  return `${names} lead${who.length === 1 && names !== 'You' ? 's' : ''} · net ${who[0].netToPar === 0 ? 'E' : who[0].netToPar > 0 ? '+' + who[0].netToPar : who[0].netToPar}`
}
