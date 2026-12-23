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
  /** Holes they picked up or conceded. */
  picked: boolean[]
}

/** Everyone in the flight, the app's owner first. */
export const playersOf = (r: Round, me = 'You'): Player[] => [
  { id: 'me', name: me, hcp: r.playing ?? null, strokes: r.holes.map(h => h.strokes), picked: r.holes.map(h => h.strokes == null && !!h.picked) },
  ...(r.partners ?? []).map(p => ({ ...p, strokes: r.holes.map((_, i) => p.strokes[i] ?? null), picked: r.holes.map((_, i) => p.strokes[i] == null && !!p.picked?.includes(i)) })),
]

/** Stableford points for one hole: net par 2, net birdie 3, net bogey 1, worse 0. */
export const stableford = (strokes: number, par: number, received: number) => Math.max(0, 2 + par + received - strokes)

export interface Line extends Player {
  /** Holes done, picked-up ones included. */
  thru: number
  /** Holes picked up. */
  up: number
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
    const l: Line = { ...p, thru: 0, up: 0, gross: 0, toPar: 0, net: 0, netToPar: 0, points: 0 }
    p.strokes.forEach((s, i) => {
      if (p.picked[i]) {
        l.thru++
        l.up++
      }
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

/** Holes with neither a score nor a pick-up, per player. Players with none are left out. */
export const blanks = (r: Round, me?: string) =>
  playersOf(r, me)
    .map(p => ({ id: p.id, name: p.name, holes: r.holes.filter((_, i) => p.strokes[i] == null && !p.picked[i]).map(h => h.number) }))
    .filter(b => b.holes.length)

/** Match play and skins are played level when any handicap is missing: an empty box must not turn someone into a scratch player. */
export const playsLevel = (ps: Player[]) => ps.some(p => p.hcp == null)

/** Strokes given in match play and skins: everyone plays off the lowest handicap in the flight. */
export function offLowest(holes: HoleScore[], ps: Player[]): number[][] {
  if (playsLevel(ps)) return ps.map(() => holes.map(() => 0))
  const low = Math.min(...ps.map(p => p.hcp!))
  return ps.map(p => strokesReceived(holes, p.hcp! - low))
}

/** Someone's score is missing on a hole that others have finished, so the game can't go on. */
export interface Waiting {
  hole: number
  names: string[]
}

/**
 * Net scores that decide one hole. Picking up loses it (Infinity), and so does an empty box once
 * the round is finished. Null = not known yet. Undefined = nobody has played the hole.
 */
function deciding(r: Round, ps: Player[], got: number[][], i: number): (number | null)[] | undefined {
  if (!ps.some(p => p.strokes[i] != null || p.picked[i])) return undefined
  return ps.map((p, k) => (p.strokes[i] != null ? p.strokes[i]! - got[k][i] : p.picked[i] || r.status === 'complete' ? Infinity : null))
}
const waitingAt = (r: Round, ps: Player[], nets: (number | null)[], i: number): Waiting | undefined =>
  // The hole being scored right now is not "missing" yet.
  ps.some(p => p.strokes.some((s, j) => j > i && s != null)) ? { hole: r.holes[i].number, names: ps.filter((_, k) => nets[k] == null).map(p => p.name) } : undefined

export interface SkinsResult {
  /** Skins per player, in player order. */
  won: number[]
  /** Skins waiting to be won. */
  carry: number
  /** Winner index per decided hole: a player, or null when tied. */
  holes: { hole: number; winner: number | null; worth: number }[]
  waiting?: Waiting
}

export function skins(r: Round, me?: string): SkinsResult {
  const ps = playersOf(r, me)
  const got = offLowest(r.holes, ps)
  const out: SkinsResult = { won: ps.map(() => 0), carry: 0, holes: [] }
  for (let i = 0; i < r.holes.length; i++) {
    const net = deciding(r, ps, got, i)
    if (!net) continue
    if (net.includes(null)) {
      out.waiting = waitingAt(r, ps, net, i)
      break // holes are settled in order
    }
    const best = Math.min(...(net as number[]))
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
  waiting?: Waiting
}

export function match(r: Round, me?: string): MatchResult | null {
  const ps = playersOf(r, me).slice(0, 2)
  if (ps.length < 2) return null
  const got = offLowest(r.holes, ps)
  const n = r.holes.length
  let up = 0
  let thru = 0
  let waiting: Waiting | undefined
  for (let i = 0; i < n; i++) {
    const net = deciding(r, ps, got, i)
    if (!net) continue
    const [a, b] = net
    if (a == null || b == null) {
      waiting ??= waitingAt(r, ps, net, i)
      continue
    }
    up += a < b ? 1 : a > b ? -1 : 0
    thru++
    if (Math.abs(up) > n - thru) break // decided: later holes don't change the result
  }
  const left = n - thru
  const lead = Math.abs(up)
  const over = lead > left || left === 0 || (r.status === 'complete' && thru > 0)
  const text = lead === 0 ? 'All square' : lead > left && left > 0 ? `${lead} & ${left}` : `${lead} up`
  return { up, thru, left, over, text, ...(waiting ? { waiting } : {}) }
}

/**
 * System 36, used at many company golf days in Malaysia: par or better earns 2 points, a bogey 1,
 * anything else 0. Handicap = 36 − points; net = gross − handicap. Needs a score on all 18 holes.
 */
export function system36(holes: HoleScore[], strokes = holes.map(h => h.strokes)) {
  if (holes.length !== 18 || strokes.length !== 18 || strokes.some(s => s == null)) return null
  const points = holes.reduce((s, h, i) => s + (strokes[i]! <= h.par ? 2 : strokes[i]! === h.par + 1 ? 1 : 0), 0)
  const gross = strokes.reduce<number>((s, x) => s + x!, 0)
  return { points, handicap: 36 - points, net: gross - (36 - points) }
}

export interface Ranked {
  l: Line
  /** Position in the flight as entered (0 = the app's owner). */
  i: number
  /** Stroke play: no full card, so no result. */
  nr: boolean
}

/** Best first, by the game being played. While the round is on, players are compared over the holes each has done. */
export function ranking(r: Round, me?: string): Ranked[] {
  const g = r.game ?? 'stroke'
  const done = r.status === 'complete'
  const ls = lines(r, me)
  const most = Math.max(...ls.map(l => l.thru))
  const sk = g === 'skins' && ls.length > 1 ? skins(r) : null
  const m = g === 'match' && ls.length > 1 ? match(r) : null
  const nr = (l: Line) => (g === 'stroke' || ls.length === 1) && (l.up > 0 || (done && l.thru < most))
  const key = (l: Line, i: number) => (sk ? -sk.won[i] : m ? (i === 0 ? -m.up : i === 1 ? m.up : 99) : g === 'stableford' ? -(done ? l.points : l.points - 2 * l.thru) : l.netToPar + (nr(l) ? 1000 : 0))
  return ls.map((l, i) => ({ l, i, nr: nr(l) })).sort((a, b) => Number(!a.l.thru) - Number(!b.l.thru) || key(a.l, a.i) - key(b.l, b.i))
}

const plus = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n))

/** One line for the top of the scorecard: who is winning right now, or who won. */
export function standing(r: Round, me = 'You'): string | null {
  const g = r.game ?? 'stroke'
  const done = r.status === 'complete'
  const order = ranking(r, me).filter(x => x.l.thru > 0)
  if (!order.length) return null
  const ls = lines(r, me)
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
    return `${top ? `${who.join(', ')}: ${top} skin${top === 1 ? '' : 's'}` : 'No skins won yet'}${s.carry ? ` · ${s.carry} ${done ? 'not won' : 'carried over'}` : ''}`
  }
  if (ls.length === 1) return g === 'stableford' ? `${ls[0].points} points` : null
  const pts = g === 'stableford'
  const able = order.filter(x => !x.nr)
  if (!able.length) return 'Nobody has a full card'
  const key = (l: Line) => (pts ? (done ? l.points : l.points - 2 * l.thru) : l.netToPar)
  const who = able.filter(x => key(x.l) === key(able[0].l)).map(x => x.l.name)
  const net = ls.some(l => l.hcp != null) ? 'net ' : ''
  const score = pts ? `${able[0].l.points} pts` : net + plus(able[0].l.netToPar)
  if (done) return `${who.length > 1 ? 'Tied' : 'Winner'}: ${who.join(', ')} · ${score}`
  return `${who.join(', ')} lead${who.length === 1 && who[0] !== 'You' ? 's' : ''} · ${score}`
}
