import { holeGir, playerStats, roundTotals } from './stats'
import type { HoleScore, Round } from './types'

/** Plain sentences about a round or a set of rounds. Every one is counted from the scorecard, never guessed. */
export interface Insight {
  id: string
  tone: 'good' | 'work' | 'info'
  title: string
  body: string
  /** Bigger = more worth reading; roughly strokes. */
  weight: number
}

const scored = (hs: HoleScore[]) => hs.filter(h => h.strokes != null)
const s = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export interface Leaks {
  holes: number
  birdies: number
  pars: number
  /** Holes at double bogey or worse, and the strokes they cost beyond a bogey. */
  doubles: number
  blowUp: number
  threePutts: number
  /** Putts beyond two. */
  extraPutts: number
  /** Missed greens where par or better was still saved, out of missed greens. */
  scramble: { saved: number; of: number }
  penalties: number
  /** Holes where penalties were recorded at all. */
  penaltyHoles: number
  fairway: { hit: number; left: number; right: number; short: number; of: number }
}

export function leaks(holes: HoleScore[]): Leaks {
  const out: Leaks = { holes: 0, birdies: 0, pars: 0, doubles: 0, blowUp: 0, threePutts: 0, extraPutts: 0, scramble: { saved: 0, of: 0 }, penalties: 0, penaltyHoles: 0, fairway: { hit: 0, left: 0, right: 0, short: 0, of: 0 } }
  for (const h of scored(holes)) {
    const d = h.strokes! - h.par
    out.holes++
    if (d <= -1) out.birdies++
    if (d === 0) out.pars++
    if (d >= 2) {
      out.doubles++
      out.blowUp += d - 1
    }
    if (h.putts != null && h.putts >= 3) {
      out.threePutts++
      out.extraPutts += h.putts - 2
    }
    if (holeGir(h) === false) {
      out.scramble.of++
      if (d <= 0) out.scramble.saved++
    }
    if (h.pen) {
      out.penalties += h.pen
      out.penaltyHoles++
    }
    if (h.par > 3 && h.fairway && h.fairway !== 'na') {
      out.fairway.of++
      out.fairway[h.fairway]++
    }
  }
  return out
}

/** What stood out in one round. `earlier` = the player's other finished rounds, for comparison. */
export function roundInsights(r: Round, earlier: Round[] = []): Insight[] {
  const out: Insight[] = []
  const t = roundTotals(r)
  if (t.holesPlayed < 6) return out
  const k = 18 / t.holesPlayed
  const l = leaks(r.holes)
  const before = earlier.filter(x => x.id !== r.id && x.playedAt < r.playedAt && !!x.sample === !!r.sample)
  const past = playerStats(before.slice().sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 10))
  const full = t.holesPlayed === r.holesCount

  const sameLength = before.filter(x => x.holesCount === r.holesCount && x.status === 'complete' && roundTotals(x).holesPlayed === x.holesCount)
  const isBest = full && sameLength.length >= 2 && t.strokes < Math.min(...sameLength.map(x => roundTotals(x).strokes))
  if (isBest) out.push({ id: 'best', tone: 'good', title: `Your best ${r.holesCount}-hole score`, body: `${t.strokes}, better than your last ${sameLength.length} rounds of ${r.holesCount} holes.`, weight: 20 })
  else if (full && past.rounds >= 3 && past.avgToPar != null) {
    const diff = past.avgToPar - t.toPar * k
    if (Math.abs(diff) >= 1.5)
      out.push({
        id: 'avg',
        tone: diff > 0 ? 'good' : 'info',
        title: `${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'better' : 'higher'} than usual`,
        body: `Compared with your last ${past.rounds} rounds, per 18 holes.`,
        weight: diff > 0 ? 9 : 2,
      })
  }

  if (l.birdies) out.push({ id: 'birdies', tone: 'good', title: s(l.birdies, 'birdie or better', 'birdies or better'), body: `On ${holeList(r.holes, h => h.strokes! < h.par)}.`, weight: 3 + l.birdies })
  if (l.scramble.of >= 4 && l.scramble.saved / l.scramble.of >= 0.4) out.push({ id: 'scramble', tone: 'good', title: `Saved par on ${l.scramble.saved} of ${l.scramble.of} missed greens`, body: 'Your short game kept the score together.', weight: 4 })
  if (t.gir.of >= 6 && past.girPct != null && (t.gir.hit / t.gir.of) * 100 - past.girPct >= 12) out.push({ id: 'gir', tone: 'good', title: `${t.gir.hit} of ${t.gir.of} greens hit`, body: `Your recent average is ${Math.round(past.girPct)}%.`, weight: 5 })
  if (t.putts != null && past.puttsPerRound != null && r.holes.every(h => h.putts != null) && past.puttsPerRound - t.putts * k >= 2) out.push({ id: 'putts', tone: 'good', title: `${t.putts} putts`, body: `Your recent average is ${past.puttsPerRound.toFixed(1)} per 18 holes.`, weight: 4 })

  if (l.blowUp >= 2) out.push({ id: 'blowup', tone: 'work', title: `${s(l.doubles, 'hole')} at double bogey or worse`, body: `${holeList(r.holes, h => h.strokes! - h.par >= 2, true)} cost ${s(l.blowUp, 'stroke')} more than a bogey would have.`, weight: l.blowUp })
  if (l.extraPutts >= 2) out.push({ id: 'threeputt', tone: 'work', title: s(l.threePutts, 'three-putt'), body: `${s(l.extraPutts, 'stroke')} lost against two-putting. Practise long putts: leave the first one within a metre.`, weight: l.extraPutts })
  if (l.penalties >= 1) out.push({ id: 'pen', tone: 'work', title: `${s(l.penalties, 'penalty stroke')}`, body: `On ${holeList(r.holes, h => !!h.pen)}.`, weight: l.penalties + 0.5 })
  const f = l.fairway
  const missed = f.left + f.right
  if (missed >= 4 && Math.max(f.left, f.right) / missed >= 0.75) {
    const side = f.left > f.right ? 'left' : 'right'
    out.push({ id: 'miss', tone: 'work', title: `Missing ${side} off the tee`, body: `${Math.max(f.left, f.right)} of your ${missed} sideways misses went ${side}. Aim or start line is worth a look.`, weight: 3 })
  }
  if (l.scramble.of >= 5 && l.scramble.saved / l.scramble.of <= 0.15) out.push({ id: 'updown', tone: 'work', title: `${l.scramble.saved} of ${l.scramble.of} saved from off the green`, body: 'Chips and pitches that finish close would save the most here.', weight: 2.5 })
  if (r.holesCount === 18 && full) {
    const over = (hs: HoleScore[]) => hs.reduce((n, h) => n + h.strokes! - h.par, 0)
    const d = over(r.holes.slice(9)) - over(r.holes.slice(0, 9))
    if (Math.abs(d) >= 5) out.push({ id: 'nines', tone: 'info', title: `${d > 0 ? 'Back' : 'Front'} nine was ${Math.abs(d)} strokes harder`, body: `Out ${sum(r.holes.slice(0, 9))}, in ${sum(r.holes.slice(9))}.`, weight: 2 })
  }
  const good = out.filter(i => i.tone === 'good').sort((a, b) => b.weight - a.weight).slice(0, 2)
  const rest = out.filter(i => i.tone !== 'good').sort((a, b) => b.weight - a.weight).slice(0, 3)
  return [...good, ...rest]
}

const sum = (hs: HoleScore[]) => hs.reduce((n, h) => n + (h.strokes ?? 0), 0)

function holeList(hs: HoleScore[], test: (h: HoleScore) => boolean, start = false) {
  const n = scored(hs).filter(test).map(h => h.number)
  const text = n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : String(n[0])
  return `${start ? 'Hole' : 'hole'}${n.length === 1 ? '' : 's'} ${text}`
}

/** Scores golfers want to break. */
const GOALS = [120, 110, 100, 95, 90, 85, 80, 75, 72, 70]

export interface Goal {
  /** "Break 90" */
  target: number
  average: number
  best: number | null
  /** Strokes to take off the average. */
  gap: number
  /** Rounds under the target already. */
  done: number
  rounds: number
  leaks: { label: string; perRound: number; hint: string }[]
}

/** The next score to break, from the last 10 finished rounds (needs 3), and where strokes go now, per 18 holes. */
export function nextGoal(rounds: Round[]): Goal | null {
  const done = rounds.filter(r => !r.deleted && r.status === 'complete' && roundTotals(r).holesPlayed === r.holesCount)
  const real = done.filter(r => !r.sample)
  const last = (real.length ? real : done).slice().sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 10)
  if (last.length < 3) return null
  const st = playerStats(last)
  const average = st.scoringAvg!
  // Breaking 90 means 89 or less, so the average has to get below the target.
  const target = GOALS.find(g => g <= average)
  if (!target) return null
  const holes = last.flatMap(r => r.holes)
  const l = leaks(holes)
  const k = 18 / l.holes
  const list = [
    { label: 'Double bogeys or worse', perRound: l.blowUp * k, hint: 'strokes beyond a bogey' },
    { label: 'Three-putts', perRound: l.extraPutts * k, hint: 'putts beyond two' },
    { label: 'Penalties', perRound: l.penalties * k, hint: 'penalty strokes' },
    { label: 'Missed greens, no save', perRound: (l.scramble.of - l.scramble.saved) * k, hint: 'holes over par after missing the green' },
  ]
  return {
    target,
    average,
    best: st.bestScore,
    gap: average - (target - 1),
    done: last.filter(r => r.holesCount === 18 && roundTotals(r).strokes < target).length,
    rounds: last.length,
    leaks: list.filter(x => x.perRound >= 0.05).sort((a, b) => b.perRound - a.perRound),
  }
}

export interface RecordRow {
  label: string
  value: string
  roundId: string
  where: string
  at: string
}

/** Personal bests over every finished round. */
export function records(rounds: Round[]): RecordRow[] {
  const all = rounds.filter(r => !r.deleted && r.status === 'complete' && roundTotals(r).holesPlayed === r.holesCount)
  // Demo rounds never beat real ones.
  const done = all.some(r => !r.sample) ? all.filter(r => !r.sample) : all
  const out: RecordRow[] = []
  const pick = (label: string, pool: Round[], score: (r: Round) => number | null, text: (n: number) => string, better: 'low' | 'high', min = -Infinity) => {
    let best: { r: Round; n: number } | null = null
    for (const r of pool) {
      const n = score(r)
      if (n == null || n < min) continue
      if (!best || (better === 'low' ? n < best.n : n > best.n) || (n === best.n && r.playedAt < best.r.playedAt)) best = { r, n }
    }
    if (best) out.push({ label, value: text(best.n), roundId: best.r.id, where: best.r.courseName, at: best.r.playedAt })
  }
  const r18 = done.filter(r => r.holesCount === 18)
  const r9 = done.filter(r => r.holesCount === 9)
  const tp = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n))
  pick('Lowest 18 holes', r18, r => roundTotals(r).strokes, String, 'low')
  pick('Best to par, 18 holes', r18, r => roundTotals(r).toPar, tp, 'low')
  pick('Lowest 9 holes', r9, r => roundTotals(r).strokes, String, 'low')
  pick('Fewest putts, 18 holes', r18, r => (r.holes.every(h => h.putts != null) ? roundTotals(r).putts : null), String, 'low')
  pick('Most greens hit, 18 holes', r18, r => roundTotals(r).gir.hit, String, 'high', 1)
  pick('Most birdies in a round', done, r => leaks(r.holes).birdies, String, 'high', 1)
  pick('Longest run of pars or better', done, parRun, n => `${n} holes`, 'high', 2)
  return out
}

function parRun(r: Round) {
  let best = 0
  let run = 0
  for (const h of r.holes) {
    run = h.strokes != null && h.strokes <= h.par ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}

export interface HoleHistory {
  key: string
  loop: string
  ref: number
  par: number
  times: number
  average: number
  best: number
}

/** How the player has done on each hole of a course before. */
export function holeHistory(rounds: Round[], courseId: string): Map<string, HoleHistory> {
  const by = new Map<string, HoleHistory & { sum: number }>()
  for (const r of rounds) {
    if (r.deleted || r.courseId !== courseId) continue
    for (const h of r.holes) {
      if (h.strokes == null || h.ref == null) continue
      const loop = h.loop ?? 'Main'
      const key = `${loop}#${h.ref}`
      const c = by.get(key) ?? { key, loop, ref: h.ref, par: h.par, times: 0, average: 0, best: Infinity, sum: 0 }
      c.times++
      c.sum += h.strokes
      c.average = c.sum / c.times
      c.best = Math.min(c.best, h.strokes)
      by.set(key, c)
    }
  }
  return by
}
