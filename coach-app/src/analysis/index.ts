import { detectView, fillPositions, measurePutt, measureSwing } from './engine.ts'
import { findFaults } from './faults.ts'
import { ROUGH } from './measures.ts'
import { scoreMeasures, scorePhases } from './score.ts'
import type { Anchors, Club, Frame, Player, Positions, Report, View } from './types.ts'

export const ENGINE_VERSION = 1

/** Everything after the body points are known: used for a new swing, and again when somebody corrects a position. */
export function buildReport(fr: Frame[], anchors: Anchors, view: View, club: Club, player: Player, heard: boolean): { pos: Positions; report: Report } {
  const pos = fillPositions(fr, anchors), putt = club === 'putter'
  const raw = putt ? measurePutt(fr, anchors) : measureSwing(fr, pos, view)
  const { measures, unread, fps } = scoreMeasures(raw, club, player, fr, pos, heard)
  const { phases, score, confidence } = scorePhases(measures, club)
  const notes: string[] = []
  if (!putt && detectView(fr[pos.address].p) !== view) notes.push(`This looks like a ${view === 'face' ? 'down-the-line' : 'face-on'} video. Check the camera angle you chose.`)
  if (!putt && pos.impact - pos.top < 7) notes.push('Few frames in the downswing. Film in slow motion for a surer result.')
  if (!heard) notes.push('No clear ball strike in the sound, so impact comes from the picture alone.')
  const rough = Object.fromEntries(Object.keys(raw).filter(k => k in ROUGH && raw[k].sure > 0.6).map(k => [k, Math.round(raw[k].value / 5) * 5]))
  return {
    pos,
    report: {
      v: ENGINE_VERSION, view, club, player, measures, unread, phases, score, confidence, rough,
      faults: findFaults(measures, player), strengths: measures.filter(m => m.score >= 95 && m.confidence >= 0.6).map(m => m.key),
      quality: { fps, heard, notes },
    },
  }
}
