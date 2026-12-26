import { db, uid } from './db'
import type { FairwayResult, HoleScore, Lie, Round, TrackedShot } from './types'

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

const YD = 0.9144
const FT = 0.3048

/** The club a mid-handicapper would take for the distance (yards), for the sample shots. */
const CLUBS: [number, string][] = [[70, 'SW'], [95, 'GW'], [112, 'PW'], [125, '9i'], [137, '8i'], [149, '7i'], [161, '6i'], [172, '5i'], [185, '4H'], [205, '5W']]
const sampleClub = (yd: number, tee: boolean) => CLUBS.find(c => yd <= c[0])?.[1] ?? (tee ? 'D' : '3W')

/** Made-up shot-by-shot entries that add up to the sample hole's score, so strokes gained can be tried. */
function sampleTrack(seed: number, par: number, strokes: number, putts: number): TrackedShot[] {
  const r = rng(seed)
  const toGreen = strokes - putts
  let d = par === 3 ? 140 + r() * 60 : par === 4 ? 340 + r() * 100 : 480 + r() * 80
  const out: TrackedShot[] = []
  for (let k = 0; k < toGreen; k++) {
    const lie: Lie = k === 0 ? 'T' : d <= 40 && r() < 0.35 ? 'S' : r() < 0.6 ? 'F' : d > 120 && r() < 0.1 ? 'X' : 'R'
    out.push({ lie, dist: Math.round(d * YD * 10) / 10, club: sampleClub(d, k === 0) })
    const left = toGreen - k - 1
    if (left === 0) break
    d = d > 300 ? d - (200 + r() * 60) : left === 1 ? 8 + r() * 25 : d * (0.15 + r() * 0.25)
    d = Math.max(6, d)
  }
  const first = putts === 1 ? 3 + r() * 12 : putts === 2 ? 15 + r() * 30 : 30 + r() * 30
  for (let k = 0; k < putts; k++) {
    const ft = k === 0 ? first : k === putts - 1 ? 1 + r() * 5 : 4 + r() * 6
    out.push({ lie: 'G', dist: Math.round(ft * FT * 10) / 10, club: 'PT' })
  }
  return out
}

export function makeSampleRound(seed: number, daysAgo: number, holesCount: 9 | 18): Round {
  const r = rng(seed)
  const holes: HoleScore[] = PARS.slice(0, holesCount).map((par, i) => {
    const putts = r() < 0.18 ? 1 : r() < 0.85 ? 2 : 3
    const girHit = r() < 0.42
    const toGreen = girHit ? par - 2 : par - 2 + (r() < 0.8 ? 1 : 2)
    const fairway: FairwayResult | null = par === 3 ? 'na' : (['hit', 'hit', 'hit', 'left', 'right'] as const)[Math.floor(r() * 5)]
    return { number: i + 1, par, strokes: toGreen + putts, putts, fairway, gir: null }
  })
  // Most sample rounds also have every hole entered shot by shot; a few don't, like real use.
  if (seed % 4 !== 1) for (const h of holes) h.track = sampleTrack(seed * 7919 + h.number, h.par, h.strokes!, h.putts!)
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
    makeSampleRound(11, 2, 18),
    makeSampleRound(23, 6, 9),
    makeSampleRound(37, 11, 18),
    makeSampleRound(41, 19, 18),
    makeSampleRound(53, 27, 18),
    makeSampleRound(67, 34, 18),
    makeSampleRound(71, 41, 18),
    makeSampleRound(83, 48, 9),
    makeSampleRound(97, 56, 18),
    makeSampleRound(101, 63, 18),
    makeSampleRound(113, 71, 18),
    makeSampleRound(127, 80, 18),
  ])
}

export async function clearSampleRounds() {
  const ids = (await db.rounds.toArray()).filter(r => r.sample).map(r => r.id)
  await db.rounds.bulkDelete(ids)
}
