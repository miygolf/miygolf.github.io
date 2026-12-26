import { bagOf } from './clubs'
import { toNine } from './rounds'
import { same } from './same'
import type { Clash, Club, Course, CourseHole, CourseLoop, HoleScore, Partner, Profile, Round } from './types'

/**
 * Two devices changed the same record without seeing each other. `base` is the version both started from, so it
 * shows who changed what: a change made on one side only is always kept. Nothing here reads the clock or the
 * network, and without a `base` (data from before version 1.4) the newest entry counts.
 */

const none = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length)
type Side = 'mine' | 'theirs' | 'both'

/** Which side's value stands. 'both' = each side entered something else. */
function who(known: boolean, base: unknown, mine: unknown, theirs: unknown): Side {
  if (same(mine, theirs)) return 'mine'
  if (known && same(mine, base)) return 'theirs'
  if (known && same(theirs, base)) return 'mine'
  // Taken away on one side and changed on the other: what was entered stays.
  if (none(theirs)) return 'mine'
  if (none(mine)) return 'theirs'
  return 'both'
}

/** How two copies are put together: is there a version both started from, and which side is the newer one. */
interface Way {
  known: boolean
  mine: boolean
}
const take = <T>(w: Way, base: T | undefined, mine: T, theirs: T): T => {
  const s = who(w.known, base, mine, theirs)
  return s === 'mine' || (s === 'both' && w.mine) ? mine : theirs
}

/** Field by field, with its own rule for the fields in `rules`. Fields nobody has are left out. */
function fields<T extends object>(w: Way, base: T | undefined, mine: T, theirs: T, rules: { [K in keyof T]?: (b: T[K] | undefined, m: T[K], t: T[K]) => T[K] } = {}): T {
  const out = {} as Record<string, unknown>
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const key = k as keyof T
    const v = rules[key] ? rules[key](base?.[key], mine[key], theirs[key]) : take(w, base?.[key], mine[key], theirs[key])
    if (v !== undefined) out[k] = v
  }
  return out as T
}

/** Lists of things with an id. Added on one side: kept. Removed on one side: gone, unless the other side changed it. */
function list<T extends object>(w: Way, base: T[] | undefined, mine: T[], theirs: T[], id: (x: T) => unknown, one: (b: T | undefined, m: T, t: T) => T): T[] {
  const find = (l: T[] | undefined, x: T) => l?.find(y => id(y) === id(x))
  const stays = (x: T) => !w.known || !find(base, x) || !same(find(base, x), x)
  return [...mine.flatMap(m => (find(theirs, m) ? [one(find(base, m), m, find(theirs, m)!)] : stays(m) ? [m] : [])), ...theirs.filter(t => !find(mine, t) && stays(t))]
}

const time = (iso: string | undefined) => Date.parse(iso ?? '') || 0

// ---------------------------------------------------------------- Rounds

/** What was played on a hole. The rest of a hole (par, stroke index, which hole) is about the course. */
const CARD = ['strokes', 'picked', 'holed', 'putts', 'fairway', 'gir', 'pen', 'track', 'shots', 'pin'] as const
export type Card = Pick<HoleScore, 'strokes' | 'putts' | 'fairway' | 'gir'> & Partial<Pick<HoleScore, (typeof CARD)[number]>>
export const cardOf = (h: HoleScore) => Object.fromEntries(CARD.filter(k => h[k] != null).map(k => [k, h[k]])) as Partial<Card>

const result = (h: { strokes: number | null; picked?: boolean } | undefined) => h?.strokes ?? (h?.picked ? 'up' : null)
const shotsIn = (h: HoleScore | undefined) => (h && (h.track?.length || h.shots?.length || h.pin) ? { track: h.track?.length ? h.track : null, shots: h.shots?.length ? h.shots : null, pin: h.pin } : null)

/** One hole. `clash` is what the other device had, when both entered a different score, putts or shots. */
function mergeHole(known: boolean, base: HoleScore | undefined, mine: HoleScore, theirs: HoleScore, newer: boolean): { hole: HoleScore; clash?: Partial<Card> } {
  const score = who(known, result(base), result(mine), result(theirs))
  const putts = who(known, base?.putts, mine.putts, theirs.putts)
  const shots = who(known, shotsIn(base), shotsIn(mine), shotsIn(theirs))
  const card = (w: Way): Card => {
    const of = (s: Side) => (s === 'mine' || (s === 'both' && w.mine) ? mine : theirs)
    const [r, s] = [of(score), of(shots)]
    const c: Card = {
      strokes: r.strokes,
      putts: r.picked ? null : of(putts).putts,
      fairway: take(w, base?.fairway, mine.fairway, theirs.fairway),
      gir: take(w, base?.gir, mine.gir, theirs.gir),
      pen: take(w, base?.pen, mine.pen, theirs.pen),
      ...(r.picked ? { picked: true } : {}),
      // The score only follows the shots when it came from these shots.
      ...([mine, theirs].some(h => h.holed && h.strokes === r.strokes && same(shotsIn(h), shotsIn(s))) ? { holed: true } : {}),
      ...(s.track ? { track: s.track } : {}),
      ...(s.shots ? { shots: s.shots } : {}),
      ...(s.pin ? { pin: s.pin } : {}),
    }
    if (c.putts != null && c.strokes != null && c.putts > c.strokes) c.putts = c.strokes
    if (c.pen === undefined) delete c.pen
    return c
  }
  const way = { known, mine: newer }
  const course = (h: HoleScore) => ({ ...Object.fromEntries(Object.entries(h).filter(([k]) => !(CARD as readonly string[]).includes(k) && k !== 'par' && k !== 'guess' && k !== 'at')), par: { par: h.par, guess: h.guess || undefined } }) as { par: { par: number; guess?: boolean }; number: number }
  const { par, ...rest } = fields(way, base && course(base), course(mine), course(theirs), {
    // A par the player checked beats one that nobody has looked at.
    par: (b, m, t) => (!known && !!m.guess !== !!t.guess ? (m.guess ? t : m) : take(way, b, m, t)),
  })
  const at = [mine.at, theirs.at].filter(Boolean).sort().at(-1)
  const hole = { ...rest, par: par.par, ...(par.guess ? { guess: true } : {}), ...card(way), ...(at ? { at } : {}) } as HoleScore
  const split = known && [score, putts, shots].includes('both')
  return split ? { hole, clash: cardOf(card({ known, mine: !newer }) as HoleScore) } : { hole }
}

const upOn = (p: Partner | undefined, i: number) => ({ strokes: p?.strokes[i] ?? null, picked: p?.picked?.includes(i) || undefined })

function withCell(p: Partner, i: number, v: Pick<Card, 'strokes' | 'picked'>): Partner {
  const picked = [...(p.picked ?? []).filter(x => x !== i), ...(v.picked ? [i] : [])].sort((a, b) => a - b)
  const { picked: _, ...rest } = p
  return { ...rest, strokes: p.strokes.map((s, k) => (k === i ? (v.strokes ?? null) : s)), ...(picked.length ? { picked } : {}) }
}

/** Which nine of `full` the round was cut down to. */
function nineOf(nine: Round, full: Round): 0 | 9 {
  const like = (from: 0 | 9) => nine.holes.filter((h, i) => same({ l: h.loop, r: h.ref, s: result(h) }, { l: full.holes[from + i]?.loop, r: full.holes[from + i]?.ref, s: result(full.holes[from + i]) })).length
  return like(9) > like(0) ? 9 : 0
}

/** What a player entered in a round, so an automatic change (a distance filled in) never counts as one. */
const entered = (r: Round, from = 0, to = r.holes.length) => ({
  holes: r.holes.slice(from, to).map(h => [result(h), h.putts, h.fairway, (h.track?.length ?? 0) || (h.shots?.length ?? 0)]),
  partners: (r.partners ?? []).map(p => [p.id, p.strokes.slice(from, to), (p.picked ?? []).filter(i => i >= from && i < to)]),
})

/** The nine put back into its place in the 18, so scores added on the other nine are not lost. */
function toEighteen(nine: Round, full: Round, from: 0 | 9): Round {
  const at = <T>(all: T[], part: T[]) => all.map((x, i) => (i >= from && i < from + 9 ? part[i - from] : x))
  return {
    ...nine,
    holesCount: 18,
    status: full.status,
    holes: at(full.holes, nine.holes).map((h, i) => ({ ...h, number: i + 1 })),
    playing: full.playing,
    ...(nine.partners
      ? {
          partners: nine.partners.map(p => {
            const f = full.partners?.find(x => x.id === p.id)
            const picked = [...(f?.picked ?? []).filter(i => i < from || i >= from + 9), ...(p.picked ?? []).map(i => i + from)].sort((a, b) => a - b)
            return { ...p, hcp: f ? f.hcp : p.hcp, strokes: at(f?.strokes ?? full.holes.map(() => null), p.strokes), picked: picked.length ? picked : undefined }
          }),
        }
      : {}),
    ...(nine.clash ? { clash: nine.clash.map(c => ({ ...c, hole: c.hole + from })) } : {}),
  }
}

export function mergeRound(base: Round | undefined, mine: Round, theirs: Round): Round {
  const known = !!base
  const newer = time(mine.updatedAt) >= time(theirs.updatedAt)
  const way = { known, mine: newer }

  // One side was finished as nine holes. The other nine goes too, unless something was entered there meanwhile.
  if (mine.holes.length !== theirs.holes.length) {
    const [nine, full] = mine.holes.length < theirs.holes.length ? [mine, theirs] : [theirs, mine]
    if (nine.holes.length !== 9 || full.holes.length !== 18) return newer ? mine : theirs
    const whole = base?.holes.length === 18 ? base : undefined
    const from = nineOf(nine, whole ?? full)
    const rest = [9 - from, 18 - from] as const
    const empty = whole ? entered(whole, ...rest) : null
    const added = empty ? !same(entered(full, ...rest), empty) : full.holes.slice(...rest).some(h => result(h) != null)
    const again = (n: Round, f: Round, b: Round | undefined) => (nine === mine ? mergeRound(b, n, f) : mergeRound(b, f, n))
    return added ? again(toEighteen(nine, full, from), full, whole) : again(nine, toNine(full, from), whole ? toNine(whole, from) : base)
  }

  const fresh: Clash[] = []
  const holes = mine.holes.map((m, i) => {
    const t = theirs.holes[i]
    const [x, y] = [time(m.at) || time(mine.updatedAt), time(t.at) || time(theirs.updatedAt)]
    // Noted at the same moment but not the same: an older version of the app changed one without noting when.
    const r = mergeHole(known, base?.holes[i], m, t, x === y ? newer : x > y)
    if (r.clash) fresh.push({ hole: i, card: r.clash })
    return r.hole
  })
  const partner = (b: Partner | undefined, m: Partner, t: Partner): Partner => {
    let p = fields(way, b, { ...m, picked: undefined }, { ...t, picked: undefined }, { strokes: () => holes.map(() => null) })
    holes.forEach((_, i) => {
      const [x, y] = [upOn(m, i), upOn(t, i)]
      const s = who(known, result(upOn(b, i)), result(x), result(y))
      const mineWins = s === 'mine' || (s === 'both' && newer)
      if (s === 'both' && known) fresh.push({ hole: i, who: m.id, card: cardOf((mineWins ? y : x) as HoleScore) })
      p = withCell(p, i, mineWins ? x : y)
    })
    return p
  }
  const key = (c: Clash) => `${c.hole}/${c.who ?? ''}`
  const open = list(way, base?.clash, mine.clash ?? [], theirs.clash ?? [], key, (_, m, t) => (newer ? m : t)).filter(c => !fresh.some(f => key(f) === key(c)))
  const partners = list(way, base?.partners, mine.partners ?? [], theirs.partners ?? [], p => p.id, partner)
  const clash = [...open, ...fresh].filter(c => !c.who || partners.some(p => p.id === c.who)).sort((a, b) => a.hole - b.hole)

  const { holes: _h, partners: _p, clash: _c, ...rest } = fields(way, base, mine, theirs, {
    holes: () => holes,
    // Different notes on each: both are kept.
    notes: (b, m, t) => {
      const s = who(known, b, m, t)
      if (s !== 'both') return s === 'mine' ? m : t
      return m!.includes(t!) ? m : t!.includes(m!) ? t : `${newer ? t : m}\n\n${newer ? m : t}`.slice(0, 2000)
    },
  })
  const out: Round = { ...rest, holes, ...(partners.length ? { partners } : {}), ...(clash.length ? { clash } : {}) }
  if (!!mine.deleted !== !!theirs.deleted && base && !base.deleted) {
    // Deleted on one, played on with the other: it stays. Deleting it again is one tap, scores do not come back.
    out.deleted = same(entered(mine.deleted ? theirs : mine), entered(base))
  }
  return out
}

/** The player's answer to "which one is right?". */
export function settle(r: Round, c: Clash, other: boolean): Round {
  const clash = (r.clash ?? []).filter(x => x.hole !== c.hole || x.who !== c.who)
  const { clash: _, ...rest } = r
  const next: Round = clash.length ? { ...rest, clash } : rest
  if (!other) return next
  if (c.who) return { ...next, partners: next.partners?.map(p => (p.id === c.who ? withCell(p, c.hole, { strokes: c.card.strokes ?? null, picked: c.card.picked }) : p)) }
  const clear = Object.fromEntries(CARD.map(k => [k, undefined]))
  return { ...next, holes: next.holes.map((h, i) => (i === c.hole ? { ...h, ...clear, strokes: null, putts: null, fairway: null, gir: null, ...c.card } : h)) }
}

/** Questions that still matter: the hole was not changed by hand to the other device's score since. */
export const openClashes = (r: Round) =>
  (r.clash ?? []).filter(c => {
    const now = c.who ? upOn(r.partners?.find(p => p.id === c.who), c.hole) : r.holes[c.hole]
    return !!now && !same(cardOf(now as HoleScore), c.card)
  })

// ---------------------------------------------------------------- Courses and profile

export function mergeCourse(base: Course | undefined, mine: Course, theirs: Course): Course {
  const way = { known: !!base, mine: time(mine.updatedAt) >= time(theirs.updatedAt) }
  const hole = (b: CourseHole | undefined, m: CourseHole, t: CourseHole) =>
    fields(way, b, m, t, {
      par: (x, y, z) => (y && z ? take(way, x, y, z) : y || z),
      green: (x, y, z) => (y && z ? fields(way, x, y, z) : take(way, x, y, z)),
    })
  const loop = (b: CourseLoop | undefined, m: CourseLoop, t: CourseLoop) => fields(way, b, m, t, { holes: (x, y, z) => list(way, x, y, z, h => h.ref, hole).sort((p, q) => p.ref - q.ref) })
  const out = fields(way, base, mine, theirs, {
    loops: (b, m, t) => list(way, b, m, t, l => l.name, loop),
    tees: (b, m, t) => (m || t ? list(way, b, m ?? [], t ?? [], x => x.id, (x, y, z) => fields(way, x, y, z)) : undefined),
  })
  if (!!mine.deleted !== !!theirs.deleted && base && !base.deleted) {
    const kept = mine.deleted ? theirs : mine
    out.deleted = same([kept.loops, kept.tees], [base.loops, base.tees])
  }
  return out
}

/** `base` is the empty profile on a phone that never synced, so its blank name never replaces a real one. */
export function mergeProfile(base: Profile, mine: Profile, theirs: Profile): Profile {
  const way = { known: true, mine: time(mine.updatedAt) >= time(theirs.updatedAt) }
  return fields(way, base, mine, theirs, {
    bag: (b, m, t) => (m && t ? list<Club>(way, bagOf(b), m, t, c => c.id, (x, y, z) => fields(way, x, y, z)) : (m ?? t)),
  })
}
