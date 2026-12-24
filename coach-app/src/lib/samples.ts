/* Sample data for demo mode. The figure is an illustration, but its movement goes through the same analysis as a real swing. Nothing here is a real golfer. */
import { locate } from '../analysis/engine.ts'
import { buildReport } from '../analysis/index.ts'
import type { Club, Player, View } from '../analysis/types.ts'
import { drawFigure } from '../figure/draw.ts'
import { at, framesOf, joints, swing, TIMES, type Mods } from '../figure/rig.ts'
import type { Saved } from './db.ts'
import type { Assignment, Golfer, Me, Practice, Programme, Review } from './rows.ts'
import type { State } from './store.ts'

const AR = 0.625, H = 480, DAY = 864e5
export async function sampleSwing(id: string, daysAgo: number, view: View, club: Club, mods: Mods, player: Player, owner?: string): Promise<Saved> {
  const track = swing(mods), frames = framesOf(track, view, AR, 0.0012), anchors = locate(frames, TIMES.impact)!
  const cv = document.createElement('canvas'); cv.height = H; cv.width = H * AR
  const c = cv.getContext('2d')!
  for (const f of frames) {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#20262b'); g.addColorStop(0.9, '#12171a'); g.addColorStop(0.9, '#1d2a1f'); g.addColorStop(1, '#141d16')
    c.fillStyle = g; c.fillRect(0, 0, cv.width, H)
    drawFigure(c, joints(at(track, f.t)), cv.width, H, { view, tall: 2.2, ground: false })
    f.b = await new Promise<Blob>(r => cv.toBlob(b => r(b!), 'image/jpeg', 0.8))
  }
  const { pos, report } = buildReport(frames, anchors, view, club, player, true)
  return { id, at: Date.now() - daysAgo * DAY, view, club, ar: AR, anchors, pos, frames, heard: true, report, demo: true, note: '', shared: true, upload: 'local', owner }
}
const day = (ago: number) => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10)
const ME: Me = { level: 'intermediate', mobility: 'normal', miss: 'fat', goal: 'Stop hitting it fat with my irons', name: 'Sample player' }
const P: Player = { level: 'intermediate', mobility: 'normal', miss: 'fat' }
const task = (id: string, drill: string, note: string, programme: string | null, who = 'demo'): Assignment => ({ id, student_id: who, programme_id: programme, analysis_id: 'demo-4', drill, note, reps: '', per_week: 4, status: 'active' })
const prog = (who = 'demo'): Programme => ({ id: 'p1', student_id: who, title: 'Get to the lead foot', goal: 'Ball first, then ground, 7 out of 10 with an 8 iron.', weeks: 4, starts_on: day(12), status: 'active' })
const review = (): Review => ({ analysis_id: 'demo-4', student_id: 'demo', published: true, verdict: 'agree', focus: 'hanging_back', hidden_faults: ['sequence'], advice: { hanging_back: 'Step first, then hit. Do ten without a ball before you hit one.' }, comment: 'This is a sample of a coach review. Better than last week: the hips are starting to move. Keep the same ball position.', drawings: [], coach_name: 'Your coach' })
const practice = (): Practice[] => [1, 2, 4, 6, 7, 9, 11, 14].map((d, i) => ({ id: 'dp' + i, drill: i % 3 ? 'step' : 'load', assignment_id: null, done_on: day(d), feel: 3 + i % 3, note: '' }))

export async function samplePlayer(): Promise<Partial<State>> {
  const swings: Saved[] = []
  for (const [i, [ago, view, club, m]] of ([[34, 'face', 'iron', { hang: 1.05, sway: 0.7 }], [27, 'line', 'iron', { extend: 0.8, stand: 0.4 }], [20, 'face', 'iron', { hang: 0.95, sway: 0.45 }], [12, 'face', 'iron', { hang: 0.85, sway: 0.4 }], [5, 'line', 'iron', { extend: 0.38 }], [1, 'face', 'iron', { hang: 0.75, sway: 0.2 }]] as [number, View, Club, Mods][]).entries())
    swings.unshift(await sampleSwing('demo-' + (i + 1), ago, view, club, m, P))
  return { swings, me: ME, practice: practice(), reviews: [review()], assignments: [task('a1', 'step', 'Feet together to start.', 'p1'), task('a2', 'load', '', 'p1')], programmes: [prog()], coaches: [] }
}
export interface CoachSample { golfers: Golfer[]; swings: Saved[]; reviews: Review[]; programmes: Programme[]; assignments: Assignment[]; practice: Record<string, Practice[]>; profiles: Record<string, Me> }
export async function sampleCoach(): Promise<CoachSample> {
  const g = (id: string, n: string, status: Golfer['status'] = 'approved'): Golfer => ({ student_id: id, full_name: n, status, requested_at: day(status === 'pending' ? 0 : 40) })
  const p = await samplePlayer(), a = p.swings!.map(s => ({ ...s, owner: 'demo', asked: s.id === 'demo-6' ? s.at : undefined, reviewed: s.id === 'demo-4' ? s.at + DAY : undefined }))
  const b = [await sampleSwing('demo-b1', 9, 'line', 'driver', { over: 1.3, wobble: 0.4 }, { ...P, miss: 'slice' }, 'demo-b'), await sampleSwing('demo-b2', 0.2, 'line', 'driver', { over: 1.1 }, { ...P, miss: 'slice' }, 'demo-b')]
  b[1].asked = b[1].at
  return { golfers: [g('demo-c', 'Sample golfer C', 'pending'), g('demo', 'Sample golfer A'), g('demo-b', 'Sample golfer B')], swings: [...a, ...b].sort((x, y) => y.at - x.at), reviews: [review()], programmes: [prog()], assignments: p.assignments!, practice: { demo: p.practice! }, profiles: { demo: ME, 'demo-b': { ...ME, miss: 'slice', goal: 'Find the fairway' } } }
}
