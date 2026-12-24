/* What each drill demo and each "wrong and right" picture shows. */
import type { View } from '../analysis/types.ts'
import type { Look } from './draw.ts'
import { swing, TIMES, type Joints, type Mods, type Track } from './rig.ts'

export interface Scene { trail?: boolean; count?: [number, string][]; track: Track; from: number; to: number; look: Look; stance?: number; speed?: number; still?: number }
const T = TIMES, full = swing()
export const putt = (head = 0): Track => { const b = { bend: 42, arm: 0 }; return [[0, b], [0.4, b], [1.1, { bend: 42, arm: 17, headX: -0.05 * head, x: -0.04 * head }], [1.5, { bend: 42, arm: 0, headX: 0.02 * head }], [2.0, { bend: 42, arm: -19, headX: 0.11 * head, headY: 0.05 * head, x: 0.05 * head }], [2.6, { bend: 42, arm: -19, headX: 0.11 * head, headY: 0.05 * head, x: 0.05 * head }]] }
const half: Track = [[0, {}], [0.5, {}], [1.1, { hip: 26, sho: 52, arm: 80, hinge: 45, x: -0.02 }], [1.55, { hip: -34, sho: -10, arm: -4, x: 0.1, tilt: 9 }], [2, { hip: -58, sho: -55, arm: -80, hinge: -20, x: 0.15, tilt: 10, heel: 0.6 }], [2.7, { hip: -58, sho: -55, arm: -80, hinge: -20, x: 0.15, tilt: 10, heel: 0.6 }]]
const up = { hip: 44, sho: 88, arm: 146, hinge: 78, x: -0.02, tilt: 7, bend: 30, out: -0.04 }

export const DEMOS: Record<string, Scene> = {
  step: { track: [[0, { lead: -0.3, x: -0.13 }], [0.6, { lead: -0.3, x: -0.13 }], [1.45, { ...up, lead: -0.3, x: -0.15 }], [1.75, { ...up, hip: 30, lead: 0, x: 0.05 }], [2.1, { hip: -34, sho: -8, arm: -4, x: 0.11, tilt: 11, bend: 27 }], [2.7, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }], [3.6, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }]], from: 0, to: 3.6, look: { view: 'face' }, still: 0.5 },
  marker: { track: full, from: 0.3, to: T.end, look: { view: 'face', props: ['marks'] }, speed: 0.6, still: T.through - 0.04 },
  tempo: { track: swing({}), from: 0.3, to: T.end, look: { view: 'face' }, speed: 0.55, still: T.back, count: [[T.address, 'One'], [0.95, 'Two'], [1.27, 'Three'], [T.top, 'One'], [T.finish, '']] },
  load: { track: [[0, {}], [0.5, {}], [1.5, up], [3.2, up], [3.55, { hip: -34, sho: -8, arm: -4, x: 0.11, tilt: 11, bend: 27 }], [4.1, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }], [4.9, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }]], from: 0, to: 4.9, look: { view: 'face', hot: ['anR', 'heR'] }, still: 2.4 },
  gate: { track: [[0, {}], [0.5, {}], [1.5, up], [2.2, up], [3, {}], [3.4, {}]], from: 0, to: 3.4, look: { view: 'face', props: ['bag'], hot: ['hipR'] }, still: 1.8 },
  wall: { track: [[0, {}], [0.6, {}], [1.6, { hip: 44, sho: 80, arm: 90, z: -0.01 }], [2, { hip: 44, sho: 80, arm: 90, z: -0.01 }], [3, { hip: -36, sho: -14, arm: -6, z: -0.01 }], [3.5, { hip: -36, sho: -14, arm: -6, z: -0.01 }]], from: 0, to: 3.5, look: { view: 'line', props: ['wall'], club: false, hot: ['hipR', 'hipL'] }, still: 3.2 },
  cushion: { track: [[0, { bend: 36 }], [0.5, { bend: 36 }], [1.5, { bend: 36, hip: 40, sho: 84 }], [2, { bend: 36, hip: 40, sho: 84 }], [3.1, { bend: 36, hip: -45, sho: -70 }], [3.6, { bend: 36, hip: -45, sho: -70 }]], from: 0, to: 3.6, look: { view: 'line', props: ['cushion'], club: false, cross: true, hot: ['head'] }, still: 1.7 },
  pump: { track: [[0, {}], [0.4, {}], [1.3, up], [1.9, { hip: 12, sho: 58, arm: 80, hinge: 82, x: 0.05, bend: 29, tilt: 8, out: -0.05 }], [2.2, { hip: 12, sho: 58, arm: 80, hinge: 82, x: 0.05, bend: 29, tilt: 8, out: -0.05 }], [2.8, up], [3.05, { hip: 14, sho: 52, arm: 76, hinge: 82, x: 0.07, bend: 28, tilt: 8 }], [3.2, { hip: -34, sho: -8, arm: -4, x: 0.11, tilt: 11, bend: 26 }], [3.8, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }], [4.6, { hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19, bend: 6, heel: 1, fold: 1, z: 0.12 }]], from: 0, to: 4.6, look: { view: 'line', hot: ['haR'] }, still: 2.1 },
  glove: { track: half, from: 0, to: 2.7, look: { view: 'face', props: ['glove'] }, still: 2.3 },
  hold: { track: [...full.slice(0, 7), [T.finish + 2, full[7][1]]] as Track, from: 0.3, to: T.finish + 2, look: { view: 'face' }, still: 3, count: [[T.finish, 'One'], [T.finish + 0.6, 'Two'], [T.finish + 1.2, 'Three']] },
  posture: { track: [[0, { bend: 0, arm: 0, y: 0.02 }], [0.5, { bend: 0, y: 0.02 }], [1.6, { bend: 33 }], [3, { bend: 33 }]], from: 0, to: 3, look: { view: 'line', props: ['spine'] }, still: 2.4 },
  putt: { track: putt(), from: 0, to: 2.6, look: { view: 'face', props: ['putt'], hot: ['head'] }, still: 1.1 },
}

/** Wrong and right for each fault: the same figure, one thing changed. */
const pair = (view: View, m: Mods, hot: (keyof Joints)[], still: number, from = 0.45, to = T.finish + 0.35): { wrong: Scene; right: Scene } => {
  const s = (mods: Mods, mark: 'good' | 'bad'): Scene => ({ track: swing(mods), from, to, still, speed: 0.35, look: { view, hot, mark, tall: 2.15 } })
  return { wrong: s(m, 'bad'), right: s({}, 'good') }
}
export const PAIRS: Record<string, { wrong: Scene; right: Scene }> = {
  reverse_pivot: pair('face', { reverse: 1.2 }, ['shL', 'shR', 'head'], T.top), sway: pair('face', { sway: 1.3 }, ['hipL', 'hipR'], T.top),
  hanging_back: pair('face', { hang: 1.1 }, ['hipL', 'hipR'], T.impact), lateral: pair('face', { slide: 1.2 }, ['hipL', 'hipR'], T.impact),
  early_extension: pair('line', { extend: 1.3 }, ['hipL', 'hipR'], T.impact), posture: pair('line', { stand: 1.2 }, ['neck', 'head'], T.impact),
  over_top: pair('line', { over: 1.2 }, ['haL', 'haR'], T.mid - 0.02), sequence: pair('face', { quick: 1.2, hang: 0.5 }, ['hipL', 'hipR'], T.mid),
  head: pair('line', { headUp: 1.3, stand: 0.5 }, ['head'], T.impact), chicken_wing: pair('face', { wing: 1 }, ['elL', 'haL'], T.through),
  collapse: pair('face', { collapse: 1 }, ['elL'], T.top), balance: pair('line', { wobble: 1.2 }, ['neck', 'hipL'], T.finish + 0.3),
  setup: pair('line', { upright: 1 }, ['neck', 'hipL'], 0.5),
  putt_body: { wrong: { track: putt(1.6), from: 0, to: 2.6, still: 2.1, look: { view: 'face', props: ['putt'], hot: ['head'], mark: 'bad' } }, right: { track: putt(), from: 0, to: 2.6, still: 2.1, look: { view: 'face', props: ['putt'], hot: ['head'], mark: 'good' } } },
  putt_tempo: { wrong: { track: [[0, { bend: 42 }], [0.4, { bend: 42 }], [1.5, { bend: 42, arm: 34 }], [2.1, { bend: 42 }], [2.4, { bend: 42, arm: -7 }], [2.8, { bend: 42, arm: -7 }]], from: 0, to: 2.8, still: 1.5, look: { view: 'face', props: ['putt'], hot: ['haL'], mark: 'bad' } }, right: { track: putt(), from: 0, to: 2.6, still: 1.1, look: { view: 'face', props: ['putt'], hot: ['haL'], mark: 'good' } } },
}
