/* Scores come only from measures, by fixed rules, so the same swing always gets the same score and every score can be explained. */
import { MEASURES, PHASES, ROUGH, rangeFor } from './measures.ts'
import type { Club, Frame, Measured, PhaseKey, PhaseScore, Player, Positions, Raw } from './types.ts'

const FAST: PhaseKey[] = ['transition', 'downswing', 'impact', 'follow']
export const MIN_CONFIDENCE = 0.5
const PHASE_WEIGHT: Record<PhaseKey, number> = { setup: 0.15, backswing: 0.2, transition: 0.12, downswing: 0.15, impact: 0.2, follow: 0.08, balance: 0.1 }
const PUTT_PHASES: PhaseKey[] = ['backswing', 'transition', 'balance']

type Range = [number, number, number, number]
/** How far outside the guide range: 0 = inside, 1 = on the fault line. */
export const outside = (v: number, [a, b, c, d]: Range) => v < b ? (b - v) / (b - a) : v > c ? (v - c) / (d - c) : 0
export const severity = (m: Measured) => outside(m.value, m.range)

/** 100 in the middle of the guide range, 82 at its edge, 55 at the fault line, never below 20. */
export function scoreOf(v: number, r: Range, best?: number): number {
  const off = outside(v, r), [, b, c] = r
  if (off > 0) return Math.round(Math.max(20, 82 - 27 * off))
  let edge: number                                   // 0 = full marks, 1 = at the edge of the range
  if (best !== undefined) edge = c < 900 ? (v - best) / (c - best) : (best - v) / (best - b)
  else { const half = (c - b) / 2; edge = (Math.abs(v - (b + c) / 2) - half / 2) / (half / 2) }
  return Math.round(100 - 18 * Math.max(0, Math.min(1, edge)))
}

/* The weakest part counts extra: a swing is not solid because eight easy things are fine. */
const blend = (items: { score: number; w: number }[], weakest: number) => {
  const sum = items.reduce((s, i) => s + i.w, 0), mean = items.reduce((s, i) => s + i.score * i.w, 0) / sum
  return Math.round(mean * (1 - weakest) + Math.min(...items.map(i => i.score)) * weakest)
}

export function scoreMeasures(raw: Record<string, Raw>, club: Club, player: Player, frames: Frame[], pos: Positions, heard: boolean) {
  const down = pos.impact - pos.top, speed = Math.min(1, 0.45 + down / 22)   // 12 frames in the downswing = full trust
  const measures: Measured[] = [], unread: string[] = []
  for (const key of Object.keys(raw)) {
    const def = MEASURES[key]
    if (!def) { if (!(key in ROUGH)) unread.push(key); continue }
    const { value, sure } = raw[key]
    let confidence = sure * (def.kind === 'estimated' ? 0.75 : 1)
    if (FAST.includes(def.phase) && def.view !== 'putt') confidence *= speed
    if (def.at === 'impact' && !heard) confidence *= 0.88
    if (confidence < MIN_CONFIDENCE) { unread.push(key); continue }
    const range = rangeFor(key, club, player)
    if (outside(value, range) > 4) { unread.push(key); continue }        // this far out is a tracking error, not a swing
    const side = value < range[1] ? 'low' : value > range[2] ? 'high' : null
    measures.push({ key, value, sure, confidence: Math.round(confidence * 100) / 100, score: scoreOf(value, range, def.best), side, range })
  }
  return { measures, unread, fps: Math.round(down / Math.max(frames[pos.impact].t - frames[pos.top].t, 0.05)) }
}

export function scorePhases(ms: Measured[], club: Club): { phases: PhaseScore[]; score: number | null; confidence: number } {
  const keys = club === 'putter' ? PUTT_PHASES : Object.keys(PHASES) as PhaseKey[]
  const phases = keys.map((key): PhaseScore => {
    const mine = ms.filter(m => MEASURES[m.key].phase === key)
    const w = (m: Measured) => MEASURES[m.key].weight * m.confidence, sum = mine.reduce((s, m) => s + w(m), 0)
    if (!mine.length) return { key, score: null, confidence: 0, from: [] }
    return {
      key, score: blend(mine.map(m => ({ score: m.score, w: w(m) })), 0.4),
      confidence: Math.round(mine.reduce((s, m) => s + m.confidence * w(m), 0) / sum * 100) / 100, from: mine.map(m => m.key),
    }
  })
  const have = phases.filter(p => p.score !== null), need = club === 'putter' ? 2 : 5
  if (have.length < need) return { phases, score: null, confidence: 0 }
  const tw = have.reduce((s, p) => s + PHASE_WEIGHT[p.key], 0)
  /* one camera sees only half the story, so the overall confidence never reaches 100% */
  const conf = have.reduce((s, p) => s + p.confidence * PHASE_WEIGHT[p.key], 0) / tw * (have.length / keys.length) * 0.9
  return { phases, score: blend(have.map(p => ({ score: p.score!, w: PHASE_WEIGHT[p.key] })), 0.3), confidence: Math.round(conf * 100) / 100 }
}

export const confWord = (c: number) => c >= 0.8 ? 'High' : c >= 0.62 ? 'Medium' : 'Low'
export const scoreWord = (s: number) => s >= 90 ? 'Very solid' : s >= 78 ? 'Solid' : s >= 65 ? 'Building' : 'Needs work'
