/* A simple 3D golfer, used for the drill demos, the "wrong and right" pictures and the sample data. It is an illustration, never a player.
   Metres. X to the target, Y up, Z from the golfer to the ball. Right-handed: the left side leads. */
import type { Frame, P3, Pt, View } from '../analysis/types.ts'

type V = [number, number, number]
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: V, b: V): V => add(a, b, -1)
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const rad = Math.PI / 180

/** One moment of a movement. Angles in degrees, distances in metres. */
export interface Pose3 {
  x: number        // hips along the target line, 0 = middle of the feet
  z: number        // hips towards the ball
  y: number        // hip height change
  hip: number      // hip turn, + = back swing
  sho: number      // shoulder turn, + = back swing
  bend: number     // forward bend
  tilt: number     // upper body away from the target
  arm: number      // arm swing, + = back swing, 0 = hanging
  out: number      // hands pushed towards the ball side
  hinge: number    // wrist set
  fold: number     // lead elbow bend, 0–1
  heel: number     // trail heel up, 0–1
  lead: number     // lead foot along the target line, change from its own place
  headX: number; headY: number
}
export const REST: Pose3 = { x: 0, z: 0, y: 0, hip: 0, sho: 0, bend: 33, tilt: 4, arm: 0, out: 0, hinge: 0, fold: 0, heel: 0, lead: 0, headX: 0, headY: 0 }
export interface Joints { head: V; nose: V; earL: V; earR: V; neck: V; shL: V; shR: V; elL: V; elR: V; haL: V; haR: V; hipL: V; hipR: V; knL: V; knR: V; anL: V; anR: V; heL: V; heR: V; toL: V; toR: V; club: V }

/* two bones from a to b, bending towards `pole` */
function joint(a: V, b: V, l1: number, l2: number, pole: V): V {
  const d = sub(b, a), len = Math.min(Math.hypot(...d), l1 + l2 - 1e-4), u = unit(d)
  const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - along * along))
  return add(add(a, u, along), unit(sub(pole, [u[0] * dot(pole, u), u[1] * dot(pole, u), u[2] * dot(pole, u)])), h)
}

export function joints(p: Pose3, stance = 0.42): Joints {
  const hip: V = [p.x, 0.86 + p.y, -0.14 + p.z], side = Math.sin(p.tilt * rad), up = Math.cos(p.tilt * rad)
  const d: V = [-side, Math.cos(p.bend * rad) * up, Math.sin(p.bend * rad) * up]
  const hl: V = [Math.cos(p.hip * rad), 0, Math.sin(p.hip * rad)]
  const x0 = unit(add([1, 0, 0], d, -d[0])), f0 = cross(x0, d)
  const sl = add([x0[0] * Math.cos(p.sho * rad), x0[1] * Math.cos(p.sho * rad), x0[2] * Math.cos(p.sho * rad)], f0, Math.sin(p.sho * rad))
  const neck = add(hip, d, 0.5), chest = add(hip, d, 0.45)
  const hipL = add(hip, hl, 0.105), hipR = add(hip, hl, -0.105), shL = add(chest, sl, 0.17), shR = add(chest, sl, -0.17)
  const head = add(add(neck, unit(add(d, [0, 0.35, 0]))  , 0.17), [p.headX, p.headY, 0])
  const look = unit(sub([0, 0, 0.75], head)), nose = add(head, look, 0.1)
  /* hands swing round the chest on a tilted plane */
  const g = 22 * rad, down: V = [0, -Math.cos(g), Math.sin(g)], reach = 0.56 - 0.1 * p.fold, a = p.arm * rad
  const raw = add(add(chest, down, Math.cos(a) * reach), [-1, 0, 0], Math.sin(a) * reach)
  const ha = add(raw, [0, 0.02, 0.1], p.out)
  const elL = joint(shL, ha, 0.29, 0.27, [0.3, -1, 0.1]), elR = joint(shR, ha, 0.29, 0.27, p.arm < -40 ? [0.3, -1, 0.2] : [-0.35, -1, -0.15])
  const c = (p.arm + p.hinge) * rad, tip = add(add(ha, down, Math.cos(c) * 0.86), [-1, 0, 0], Math.sin(c) * 0.86)
  const club = tip[1] < 0.03 ? add(ha, sub(tip, ha), (ha[1] - 0.03) / (ha[1] - tip[1])) : tip
  const anL: V = [stance / 2 + p.lead, 0.08, 0], anR: V = [-stance / 2 + 0.05 * p.heel, 0.08 + 0.15 * p.heel, 0.08 * p.heel]
  return {
    head, nose, neck, shL, shR, elL, elR, haL: add(ha, [0, 0.03, 0]), haR: add(ha, [0, -0.03, 0.02]), hipL, hipR, club, anL, anR,
    earL: add(head, [0.07, 0, 0]), earR: add(head, [-0.07, 0, 0]),
    knL: joint(hipL, anL, 0.42, 0.42, [0.25, 0, 1]), knR: joint(hipR, anR, 0.42, 0.42, [-0.1 + 0.5 * p.heel, 0, 1]),
    heL: add(anL, [0, -0.05, -0.06]), heR: add(anR, [0, -0.02, -0.06]), toL: add(anL, [0.05, -0.06, 0.18]), toR: [-stance / 2 - 0.03, 0.02, 0.18],
  }
}

export type Track = [t: number, pose: Partial<Pose3>][]
/** Smooth path through the key moments (no overshoot). */
export function at(track: Track, t: number, base: Pose3 = REST): Pose3 {
  const out = { ...base }, full = track
  for (const k of Object.keys(REST) as (keyof Pose3)[]) {
    const v = full.map(q => q[1][k] ?? base[k]), n = full.length
    let i = 0; while (i < n - 2 && t > full[i + 1][0]) i++
    const slope = (j: number) => j < 0 || j > n - 2 ? 0 : (v[j + 1] - v[j]) / (full[j + 1][0] - full[j][0])
    const tan = (j: number) => { const a = slope(j - 1), b = slope(j); return a * b <= 0 ? 0 : 2 * a * b / (a + b) }
    const h = full[i + 1][0] - full[i][0], u = Math.max(0, Math.min(1, (t - full[i][0]) / h)), u2 = u * u, u3 = u2 * u
    out[k] = v[i] * (2 * u3 - 3 * u2 + 1) + h * tan(i) * (u3 - 2 * u2 + u) + v[i + 1] * (3 * u2 - 2 * u3) + h * tan(i + 1) * (u3 - u2)
  }
  return out
}

/** Changes to a sound swing. Each one is the pattern behind a named fault. */
export interface Mods { sway?: number; reverse?: number; hang?: number; slide?: number; extend?: number; stand?: number; over?: number; wing?: number; wobble?: number; headUp?: number; collapse?: number; quick?: number; upright?: number }
export const TIMES = { address: 0.6, back: 1.15, top: 1.55, mid: 1.72, impact: 1.84, through: 1.96, finish: 2.45, end: 3.1 }
export function swing(m: Mods = {}): Track {
  const T = TIMES, sway = m.sway ?? 0, rev = m.reverse ?? 0, hang = m.hang ?? 0, sl = m.slide ?? 0, ext = m.extend ?? 0, st = m.stand ?? 0, w = m.wobble ?? 0, q = m.quick ?? 0, hu = m.headUp ?? 0
  const bend = 33 - 18 * (m.upright ?? 0), set: Partial<Pose3> = { bend }
  const back = -0.02 - 0.12 * sway + 0.06 * rev
  return [
    [q * 0.45, set], [T.address + q * 0.62, set],
    [T.back + q * 0.27, { bend, hip: 26, sho: 52, arm: 78, hinge: 55, x: back * 0.7, tilt: 5 - 10 * rev, headX: -0.02 }],
    [T.top, { bend: bend - 3, hip: 44, sho: 88, arm: 148, hinge: 78, x: back, tilt: 7 - 24 * rev, headX: -0.02 + 0.06 * rev, fold: 0.15 + 1.5 * (m.collapse ?? 0), out: -0.4 }],
    [T.mid, { bend: bend - 5 - 14 * st, hip: 14, sho: 52 - 34 * (m.over ?? 0), arm: 76, hinge: 82, x: 0.07 - 0.12 * hang + 0.09 * sl, z: 0.09 * ext, tilt: 8, headX: -0.02 + 0.07 * sl, headY: 0.03 * hu, out: 1.9 * (m.over ?? 0) - 0.2 }],
    [T.impact, { bend: bend - 7 - 18 * st, hip: -34, sho: -8, arm: -4, hinge: 3, x: 0.11 - 0.14 * hang + 0.15 * sl, z: 0.11 * ext, y: 0.01, tilt: 11 + 13 * hang - 6 * sl, headX: -0.02 + 0.1 * sl, headY: 0.07 * hu }],
    [T.through, { bend: bend - 9 - 14 * st, hip: -52, sho: -42, arm: -52, hinge: -18, x: 0.13 - 0.12 * hang + 0.15 * sl, z: 0.1 * ext, tilt: 12 + 8 * hang, heel: 0.45, fold: 2.1 * (m.wing ?? 0), headY: 0.08 * hu }],
    [T.finish, { bend: 6, hip: -88, sho: -112, arm: -150, hinge: -70, x: 0.19 - 0.12 * hang + 0.04 * sl, z: 0.12 + 0.12 * w, y: 0.02, tilt: 4, heel: 1, fold: 1 }],
    [T.finish + 0.3, { bend: 6 + 14 * w, hip: -88, sho: -112, arm: -148, hinge: -70, x: 0.19 - 0.12 * hang - 0.14 * w, z: 0.12 + 0.16 * w, y: 0.02, tilt: 4 - 10 * w, heel: 1 - 0.5 * w, fold: 1 }],
    [T.end, { bend: 6 + 6 * w, hip: -88, sho: -112, arm: -148, hinge: -70, x: 0.19 - 0.12 * hang - 0.05 * w, z: 0.12, y: 0.02, tilt: 4, heel: 1 - 0.5 * w, fold: 1 }],
  ]
}

/** Flat picture coordinates. 1 = `tall` metres. Face-on puts the target on the right; down the line puts the ball on the right. */
export const flat = (v: V, view: View, ar: number, tall = 2.2): [number, number] => [ar / 2 + ((view === 'face' ? v[0] : v[2] - 0.12)) / tall, 0.9 - v[1] / tall]

const ORDER: (keyof Joints)[] = ['nose', 'nose', 'nose', 'nose', 'nose', 'nose', 'nose', 'earL', 'earR', 'nose', 'nose', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'haL', 'haR', 'haL', 'haR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'heL', 'heR', 'toL', 'toR']
/** The same 33 body points the pose model gives, so sample swings go through the real analysis. */
export function framesOf(track: Track, view: View, ar: number, wander = 0): Frame[] {
  const out: Frame[] = [], T = TIMES
  for (let t = 0.2; t < T.end; t += t > T.top - 0.15 && t < T.impact + 0.15 ? 1 / 90 : 1 / 30) {
    const j = joints(at(track, t)), n = (i: number) => wander * Math.sin(i * 12.9898 + t * 78.2)
    out.push({
      t: Math.round(t * 1000) / 1000,
      p: ORDER.map((k, i): Pt => { const [x, y] = flat(j[k], view, ar); return [x + n(i), y + n(i + 40), 0.95] }),
      w: ORDER.map((k): P3 => { const v = j[k], h = 0.86; return view === 'face' ? [v[0], h - v[1], -v[2]] : [v[2], h - v[1], v[0]] }),
    })
  }
  return out
}
