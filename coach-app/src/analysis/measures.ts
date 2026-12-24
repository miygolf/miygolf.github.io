/* COACH: guide ranges live here. Change a number, nothing else needs to change.
   range: [fault line below, good from, good to, fault line above]
   These are starting values for amateur golfers, checked on a handful of real clips. They are guides, not tour averages. */
import type { Club, Level, Miss, PhaseKey, Player, PosKey, View } from './types.ts'

type Range = [number, number, number, number]
export interface Measure {
  label: string; unit: string; phase: PhaseKey; at: PosKey; view: View | 'both' | 'putt'
  kind: 'observed' | 'estimated'; weight: number; noise: number
  range: Range | ((c: Club) => Range); low?: string; high?: string
  best?: number         // one-sided measures: full marks from here
  turn?: boolean        // limited mobility gets extra room
}
const X = 999
const long = (c: Club) => c === 'driver' || c === 'wood'

export const MEASURES: Record<string, Measure> = {
  /* setup */
  stance: { label: 'Stance width', unit: '% of shoulder width', phase: 'setup', at: 'address', view: 'face', kind: 'observed', weight: 0.7, noise: 8,
    range: c => c === 'driver' ? [80, 98, 190, 230] : long(c) || c === 'hybrid' ? [72, 88, 180, 215] : c === 'wedge' ? [50, 66, 150, 185] : [62, 78, 165, 200],
    low: 'feet close together for this club', high: 'feet very wide for this club' },
  tiltSetup: { label: 'Body tilt at setup', unit: '° away from target', phase: 'setup', at: 'address', view: 'face', kind: 'observed', weight: 0.7, noise: 3,
    range: c => c === 'driver' ? [-4, 2, 16, 22] : [-6, -1, 13, 19], low: 'upper body leaning towards the target', high: 'upper body leaning far back' },
  bend: { label: 'Forward bend', unit: '°', phase: 'setup', at: 'address', view: 'line', kind: 'observed', weight: 1, noise: 4, range: [14, 24, 48, 58], low: 'standing quite upright', high: 'bent far over the ball' },
  knee: { label: 'Knee bend', unit: '°', phase: 'setup', at: 'address', view: 'line', kind: 'observed', weight: 0.7, noise: 5, range: [-5, 7, 36, 48], low: 'trail leg almost straight', high: 'knees bent a lot' },
  /* backswing */
  sway: { label: 'Hip move going back', unit: '% of stance, away from target', phase: 'backswing', at: 'top', view: 'face', kind: 'observed', weight: 1.1, noise: 5, range: [-25, -8, 16, 27], low: 'hips move towards the target', high: 'hips slide away from the target' },
  headBack: { label: 'Head move going back', unit: '% of shoulder width, away from target', phase: 'backswing', at: 'top', view: 'face', kind: 'observed', weight: 1, noise: 6, range: [-30, -10, 26, 46], low: 'head drifts towards the target', high: 'head drifts away from the target' },
  tiltTop: { label: 'Body tilt at the top', unit: '° away from target', phase: 'backswing', at: 'top', view: 'face', kind: 'observed', weight: 1.2, noise: 3, range: [-11, -4, 18, 28], low: 'upper body tips towards the target', high: 'upper body tips far back' },
  leadArmTop: { label: 'Lead arm bend at the top', unit: '°', phase: 'backswing', at: 'top', view: 'face', kind: 'estimated', weight: 0.5, noise: 10, best: 25, range: [-X, -X, 52, 85], high: 'lead arm folds a lot', turn: true },
  bendTop: { label: 'Posture change going back', unit: '° more bend', phase: 'backswing', at: 'top', view: 'line', kind: 'observed', weight: 1, noise: 4, range: [-28, -19, 9, 16], low: 'upper body stands up', high: 'upper body dips down' },
  headTop: { label: 'Head height at the top', unit: '% higher than setup', phase: 'backswing', at: 'top', view: 'line', kind: 'observed', weight: 0.8, noise: 4, range: [-24, -14, 12, 22], low: 'head drops', high: 'head rises' },
  kneeTop: { label: 'Trail knee straightening', unit: '°', phase: 'backswing', at: 'top', view: 'line', kind: 'observed', weight: 0.8, noise: 5, best: 4, range: [-X, -X, 14, 24], high: 'trail knee straightens', turn: true },
  /* transition */
  tempo: { label: 'Tempo', unit: 'to 1, back : down', phase: 'transition', at: 'transition', view: 'both', kind: 'observed', weight: 0.7, noise: 0.6, range: [1.1, 1.9, 6, 8.5], low: 'backswing nearly as quick as the downswing', high: 'very slow back, then a sudden hit' },
  sequence: { label: 'Who starts down first', unit: '% of the downswing', phase: 'transition', at: 'transition', view: 'face', kind: 'estimated', weight: 1, noise: 15, best: 12, range: [-45, -12, X, X], low: 'hands start down before the hips move' },
  handPath: { label: 'Hand path coming down', unit: '% of body length further out', phase: 'transition', at: 'transition', view: 'line', kind: 'estimated', weight: 1, noise: 6, best: 8, range: [-X, -X, 24, 38], high: 'hands come down well outside the way they went back' },
  /* downswing */
  hipDrive: { label: 'Hips moving to the target', unit: '% of stance, by halfway down', phase: 'downswing', at: 'downswing', view: 'face', kind: 'observed', weight: 1, noise: 5, range: [-6, 4, 45, 62], low: 'hips stay back', high: 'hips slide hard' },
  standDown: { label: 'Posture halfway down', unit: '° less bend', phase: 'downswing', at: 'downswing', view: 'line', kind: 'observed', weight: 1, noise: 4, best: 2, range: [-X, -X, 11, 19], high: 'upper body already standing up' },
  hipsInDown: { label: 'Hips towards the ball, halfway', unit: '% of body length', phase: 'downswing', at: 'downswing', view: 'line', kind: 'observed', weight: 1.1, noise: 4, best: 0, range: [-X, -X, 7, 14], high: 'hips already moving towards the ball' },
  /* impact */
  hipShift: { label: 'Hip shift at impact', unit: '% of stance, towards target', phase: 'impact', at: 'impact', view: 'face', kind: 'observed', weight: 1.3, noise: 7, range: [-6, 8, 58, 78], low: 'hips still back', high: 'hips far past the ball' },
  tiltImpact: { label: 'Body tilt at impact', unit: '° away from target', phase: 'impact', at: 'impact', view: 'face', kind: 'observed', weight: 1, noise: 3, range: [-7, -1, 20, 29], low: 'upper body ahead of the hips', high: 'upper body falling back' },
  headThrough: { label: 'Head move to impact', unit: '% of shoulder width, towards target', phase: 'impact', at: 'impact', view: 'face', kind: 'observed', weight: 0.9, noise: 6, range: [-55, -35, 26, 48], low: 'head falls back', high: 'head moves past the ball' },
  hipsIn: { label: 'Hips towards the ball at impact', unit: '% of body length', phase: 'impact', at: 'impact', view: 'line', kind: 'observed', weight: 1.3, noise: 4, best: 0, range: [-X, -X, 7, 14], high: 'hips move towards the ball' },
  standUp: { label: 'Posture lost at impact', unit: '° less bend', phase: 'impact', at: 'impact', view: 'line', kind: 'observed', weight: 1.2, noise: 4, best: 2, range: [-X, -X, 11, 19], high: 'upper body stands up' },
  headUp: { label: 'Head height at impact', unit: '% higher than setup', phase: 'impact', at: 'impact', view: 'both', kind: 'observed', weight: 0.9, noise: 4, range: [-28, -18, 10, 18], low: 'head drops a lot', high: 'head lifts' },
  /* follow-through */
  leadArmThrough: { label: 'Lead arm after impact', unit: '° bent', phase: 'follow', at: 'follow', view: 'face', kind: 'estimated', weight: 1, noise: 10, best: 10, range: [-X, -X, 34, 62], high: 'lead arm folds early' },
  standThrough: { label: 'Posture through the ball', unit: '° less bend', phase: 'follow', at: 'follow', view: 'line', kind: 'observed', weight: 1, noise: 4, best: 6, range: [-X, -X, 17, 28], high: 'upper body jumps up' },
  /* balance */
  finish: { label: 'Weight side at the finish', unit: '% of the way to the lead foot', phase: 'balance', at: 'finish', view: 'face', kind: 'observed', weight: 1.1, noise: 7, range: [48, 78, 160, 220], low: 'hips stop between the feet', high: 'falling past the lead foot' },
  finishTall: { label: 'Chest over the feet at the finish', unit: '% of body length off centre', phase: 'balance', at: 'finish', view: 'line', kind: 'observed', weight: 1, noise: 5, best: 12, range: [-X, -X, 32, 55], high: 'falling towards or away from the ball' },
  hold: { label: 'Stillness after the finish', unit: '% of body length moved', phase: 'balance', at: 'finish', view: 'both', kind: 'observed', weight: 0.7, noise: 3, best: 3, range: [-X, -X, 10, 24], high: 'moving off balance after the swing' },
  /* putting */
  puttHead: { label: 'Head move in the stroke', unit: '% of body length', phase: 'balance', at: 'impact', view: 'putt', kind: 'observed', weight: 1.2, noise: 1.5, best: 2, range: [-X, -X, 5, 11], high: 'head moves during the stroke' },
  puttHips: { label: 'Hip move in the stroke', unit: '% of body length', phase: 'backswing', at: 'impact', view: 'putt', kind: 'observed', weight: 1, noise: 1.5, best: 1.5, range: [-X, -X, 4, 9], high: 'lower body moves during the stroke' },
  puttTempo: { label: 'Putting tempo', unit: 'to 1, back : through', phase: 'transition', at: 'top', view: 'putt', kind: 'observed', weight: 1, noise: 0.3, range: [0.9, 1.4, 2.8, 3.8], low: 'quick, jabby backstroke', high: 'long backstroke, then slowing down' },
}

/* Shown as a rough guide only, never scored: the reading moves by 20 degrees or more with the camera angle. */
export const ROUGH: Record<string, string> = { shoulderTurn: 'Shoulder turn at the top', hipTurn: 'Hip turn at the top', hipTurnFace: 'Hip turn at the top' }

export const LAUNCH_MONITOR = ['Club path', 'Face angle', 'Attack angle', 'Ball speed', 'Spin', 'Carry distance']
export const NOT_SEEN = [
  ['Steep or flat club shaft', 'Body tracking follows the body, not the club. Draw a line on the shaft with the pen, or ask your coach.'],
  ['Casting (early wrist release)', 'The club shaft and wrists are blurred at this speed. Film in slow motion and ask your coach to look.'],
  ['Low point control', 'One swing cannot show it. Look at where your divots or mat marks start over 10 balls.'],
  ['Wrist angles', 'Too small and too fast for body tracking.'],
] as const

export const CLUBS: Record<Club, string> = { driver: 'Driver', wood: 'Wood', hybrid: 'Hybrid', iron: 'Iron', wedge: 'Wedge', putter: 'Putter' }
export const LEVELS: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', pro: 'Tournament' }
export const VIEWS: Record<View, string> = { face: 'Face-on', line: 'Down the line' }
export const MISSES: Record<Miss, string> = { fat: 'Fat', thin: 'Thin', slice: 'Slice', hook: 'Hook', push: 'Push', pull: 'Pull', short: 'Short' }
export const PHASES: Record<PhaseKey, string> = { setup: 'Setup', backswing: 'Backswing', transition: 'Transition', downswing: 'Downswing', impact: 'Impact', follow: 'Follow-through', balance: 'Balance' }
export const POSITIONS: Record<PosKey, string> = { address: 'Address', takeaway: 'Takeaway', backswing: 'Backswing', top: 'Top', transition: 'Transition', downswing: 'Downswing', impact: 'Impact', follow: 'Follow-through', finish: 'Finish' }

/** The guide range for this golfer. Newer players and stiff bodies get more room before anything is called a fault. */
export function rangeFor(key: string, club: Club, p: Player): Range {
  const m = MEASURES[key], [a, b, c, d] = typeof m.range === 'function' ? m.range(club) : m.range
  const room = { beginner: 1.5, intermediate: 1.2, advanced: 1, pro: 0.85 }[p.level] * (p.mobility === 'limited' && m.turn ? 1.4 : 1)
  return [b - (b - a) * room, b, c, c + (d - c) * room]
}
