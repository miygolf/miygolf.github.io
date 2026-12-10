import { db, uid } from './db'
import type { FairwayResult, HoleScore, Round } from './types'

/**
 * Demo rounds so the dashboard can be tried before real rounds exist.
 * They use a made-up "Sample Course" (pars only, no map coordinates),
 * carry `sample: true`, show a "Sample" badge and are never synced.
 */
const PARS = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4]

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

function makeRound(seed: number, daysAgo: number, holesCount: 9 | 18): Round {
  const r = rng(seed)
  const holes: HoleScore[] = PARS.slice(0, holesCount).map((par, i) => {
    const putts = r() < 0.18 ? 1 : r() < 0.85 ? 2 : 3
    const girHit = r() < 0.42
    const toGreen = girHit ? par - 2 : par - 2 + (r() < 0.8 ? 1 : 2)
    const fairway: FairwayResult | null = par === 3 ? 'na' : (['hit', 'hit', 'hit', 'left', 'right'] as const)[Math.floor(r() * 5)]
    return { number: i + 1, par, strokes: toGreen + putts, putts, fairway, gir: null }
  })
  const played = new Date(Date.now() - daysAgo * 86400000)
  played.setHours(8, 0, 0, 0)
  return {
    id: uid(),
    courseName: holesCount === 9 ? 'Sample Course (Front 9)' : 'Sample Course',
    courseId: null,
    holesCount,
    playedAt: played.toISOString(),
    status: 'complete',
    holes,
    sample: true,
    updatedAt: new Date().toISOString(),
  }
}

export async function loadSampleRounds() {
  await clearSampleRounds()
  await db.rounds.bulkAdd([
    makeRound(11, 2, 18),
    makeRound(23, 6, 9),
    makeRound(37, 11, 18),
    makeRound(41, 19, 18),
    makeRound(53, 27, 18),
    makeRound(67, 34, 18),
    makeRound(71, 41, 18),
    makeRound(83, 48, 9),
    makeRound(97, 56, 18),
    makeRound(101, 63, 18),
    makeRound(113, 71, 18),
    makeRound(127, 80, 18),
  ])
}

export async function clearSampleRounds() {
  const ids = (await db.rounds.toArray()).filter(r => r.sample).map(r => r.id)
  await db.rounds.bulkDelete(ids)
}
