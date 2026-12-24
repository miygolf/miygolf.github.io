import type { View } from '../analysis/types.ts'
import { flat, type Joints } from './rig.ts'

export type Prop = 'wall' | 'bag' | 'cushion' | 'glove' | 'marks' | 'putt' | 'spine'
export interface Look { view: View; props?: Prop[]; cross?: boolean; club?: boolean; mark?: 'good' | 'bad'; hot?: (keyof Joints)[]; tall?: number; ground?: boolean }
const LIME = '#c6f135', CORAL = '#ff6a4d'

/** Draws the golfer figure into a w × h box. */
export function drawFigure(c: CanvasRenderingContext2D, j: Joints, w: number, h: number, o: Look) {
  const tall = o.tall ?? 2.45, ar = w / h, P = (k: keyof Joints | [number, number, number]): [number, number] => { const [x, y] = flat(typeof k === 'string' ? j[k] : k, o.view, ar, tall); return [x * h, y * h] }
  const u = h / tall, line = (a: [number, number], b: [number, number], ra: number, rb: number, col: string) => {
    const an = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2
    c.fillStyle = col; c.beginPath(); c.arc(a[0], a[1], ra * u, an, an + Math.PI); c.arc(b[0], b[1], rb * u, an + Math.PI, an + 2 * Math.PI); c.closePath(); c.fill()
  }
  const has = (p: Prop) => o.props?.includes(p)
  if (o.ground !== false) {
    const y = P([0, 0, 0])[1] + 2; c.strokeStyle = '#3a4046'; c.lineWidth = Math.max(1, u * 0.012)
    c.beginPath(); c.moveTo(w * 0.04, y); c.lineTo(w * 0.96, y); c.stroke()
  }
  c.fillStyle = '#2a2f34'; c.strokeStyle = '#596068'; c.lineWidth = Math.max(1, u * 0.012)
  if (has('wall')) { const x = P([0, 0, -0.33])[0]; c.fillRect(0, 0, x, P([0, 0, 0])[1] + 2); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, P([0, 0, 0])[1] + 2); c.stroke() }
  if (has('cushion')) { const x = P([0, 0, 0.33])[0], y = P([0, 1.28, 0])[1], y2 = P([0, 0, 0])[1] + 2; c.fillRect(x + u * 0.07, 0, w, y2); c.fillStyle = '#8a939b'; c.beginPath(); c.roundRect(x, y - u * 0.13, u * 0.08, u * 0.26, u * 0.03); c.fill() }
  if (has('bag')) { const [x, y] = P([-0.36, 0, 0]); c.fillStyle = '#8a939b'; c.beginPath(); c.roundRect(x - u * 0.17, y - u * 0.98, u * 0.17, u * 0.98, u * 0.05); c.fill() }

  /* far side first */
  const face = o.view === 'face', near = 'R', far = 'L'
  const skin = '#b9c0c6', body = '#eef1f3', back = '#7d868e', dark = '#4b535a'
  const leg = (s: 'L' | 'R', col: string) => { line(P(`hip${s}`), P(`kn${s}`), 0.085, 0.06, col); line(P(`kn${s}`), P(`an${s}`), 0.06, 0.036, col); line(P(`he${s}`), P(`to${s}`), 0.032, 0.026, skin) }
  const arm = (s: 'L' | 'R', col: string) => {
    line(P(`sh${s}`), P(`el${s}`), 0.05, 0.036, col)
    line(P(`el${s}`), o.cross ? P(s === 'L' ? 'shR' : 'shL') : P(`ha${s}`), 0.036, 0.026, skin)
  }
  const farBack = j.shL[2] > j.shR[2] === face                      // which arm is behind the chest
  leg(far, face ? body : back)
  if (!face) arm(far, back)
  else if (!farBack) arm('L', back); else arm('R', back)
  leg(near, body)
  /* trunk */
  const q = [P('shL'), P('shR'), P('hipR'), P('hipL')], cx = (q[0][0] + q[1][0]) / 2, hx = (q[2][0] + q[3][0]) / 2
  const cy = (q[0][1] + q[1][1]) / 2, hy = (q[2][1] + q[3][1]) / 2
  line([cx, cy], [hx, hy], Math.max(0.11, Math.abs(q[0][0] - q[1][0]) / u / 2), Math.max(0.095, Math.abs(q[2][0] - q[3][0]) / u / 2 + 0.03), body)
  line(q[0], q[1], 0.055, 0.055, body)
  line(P('neck'), P('head'), 0.045, 0.045, skin)
  /* head with a cap, looking at the ball */
  const hd = P('head'), ns = P('nose'); c.fillStyle = skin; c.beginPath(); c.arc(hd[0], hd[1], 0.095 * u, 0, 7); c.fill()
  c.fillStyle = dark; c.beginPath(); c.arc(hd[0], hd[1], 0.1 * u, Math.PI * 1.02, Math.PI * 1.98); c.fill()
  if (!face) line([hd[0] + (ns[0] - hd[0]) * 0.3, hd[1] - 0.03 * u], [hd[0] + 0.16 * u, hd[1] - 0.005 * u], 0.018, 0.012, dark)
  if (o.club !== false && !has('spine')) {
    const a = P('haL'), b = P('club'); c.strokeStyle = '#cfd5da'; c.lineWidth = Math.max(1.5, u * 0.016); c.lineCap = 'round'
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); c.fillStyle = '#cfd5da'; c.beginPath(); c.ellipse(b[0], b[1], u * 0.04, u * 0.025, 0, 0, 7); c.fill()
  }
  if (!face) arm(near, body); else if (!farBack) arm('R', body); else arm('L', body)
  if (has('spine')) { const a = P('hipR'), b = P('head'); c.strokeStyle = LIME; c.lineWidth = Math.max(2, u * 0.022); c.lineCap = 'round'; const dx = -0.13 * u; c.beginPath(); c.moveTo(a[0] + dx - (b[0] - a[0]) * 0.12, a[1] - (b[1] - a[1]) * 0.12); c.lineTo(b[0] + dx, b[1] - 0.06 * u); c.stroke() }
  if (has('glove')) { const [x, y] = P('shL'); c.fillStyle = LIME; c.beginPath(); c.roundRect(x - u * 0.03, y + u * 0.04, u * 0.1, u * 0.13, u * 0.03); c.fill() }
  const ball = P([0.03, 0.03, face ? 0.7 : 0.66])
  if (has('marks') && face) for (const [d, col] of [[-0.24, CORAL], [0.22, LIME]] as const) { c.fillStyle = col; c.beginPath(); c.arc(ball[0] + d * u, P([0, 0, 0])[1] - u * 0.012, u * 0.022, 0, 7); c.fill() }
  if (!has('wall') && !has('cushion') && !has('spine')) { c.fillStyle = '#fff'; c.beginPath(); c.arc(ball[0], P([0, 0, 0])[1] - u * 0.018, u * 0.022, 0, 7); c.fill() }
  /* the part to look at */
  if (o.hot?.length) {
    const pts = o.hot.map(k => P(k)), x = pts.reduce((s, p) => s + p[0], 0) / pts.length, y = pts.reduce((s, p) => s + p[1], 0) / pts.length
    const r = Math.max(0.15 * u, ...pts.map(p => Math.hypot(p[0] - x, p[1] - y) + 0.09 * u))
    c.strokeStyle = o.mark === 'bad' ? CORAL : LIME; c.lineWidth = Math.max(2, u * 0.018); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke()
  }
}
