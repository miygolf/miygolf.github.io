/* Turns body points into the nine swing positions and the raw measures.
   Pure functions, no page access, so tests run them in Node.

   What real test clips showed (2 face-on, 4 down the line), and what follows from it:
   - Hips, shoulders, head, knees and ankles are steady in both views: "observed".
   - Hands lag a frame or two when they are fastest, so impact comes from the strike sound when there is one,
     and arm or hand measures are only "estimated".
   - The 3D estimate of body turn is believable from down the line and wrong at the top from face-on,
     so shoulder turn is measured down the line only. */
import type { Anchors, Frame, Positions, Pt, Raw, View } from './types.ts'

type V2 = [number, number]
const mid = (a: number[], b: number[]): V2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0
const deg = (r: number) => r * 180 / Math.PI
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export const body = (p: Pt[]) => ({
  sh: mid(p[11], p[12]), hip: mid(p[23], p[24]), hands: mid(p[15], p[16]), head: mid(p[7], p[8]), ank: mid(p[27], p[28]),
})
const torsoOf = (f: Frame) => { const b = body(f.p); return dist(b.sh, b.hip) }

/** Does this look like a real person's body? Guards against scoring nonsense when the body tracking loses the golfer.
    Limits are in torso lengths, well outside what real clips and different body shapes gave. */
export function believable(fr: Frame[], a: Anchors, view: View): boolean {
  const q = fr[a.address].p, b = body(q), T = dist(b.sh, b.hip), d = (i: number, j: number) => dist(q[i], q[j]) / T, sw = d(11, 12), hw = d(23, 24)
  const legs = (d(23, 25) + d(25, 27) + d(24, 26) + d(26, 28)) / 2, tall = Math.abs(b.head[1] - b.ank[1]) / T
  const tor = fr.slice(a.address, a.impact + 1).map(f => torsoOf(f) / T).sort((x, y) => x - y), at = (k: number) => tor[Math.floor((tor.length - 1) * k)]
  return tall > 1.6 && tall < 4.6 && legs > 0.9 && legs < 2.8 && sw < 1.6 && (view === 'line' || sw > 0.45 && hw > 0.2) && at(0.1) > 0.55 && at(0.9) < 1.9
}

/** Hand height: 0 = hip level, 1 = shoulder level. */
function heights(fr: Frame[]) {
  const torso = median(fr.map(torsoOf)) || 0.2
  const raw = fr.map(f => { const b = body(f.p); return (b.hip[1] - b.hands[1]) / torso })
  return { torso, raw, h: raw.map((_, i) => median(raw.slice(Math.max(0, i - 1), i + 2))) }
}
const nearest = (fr: Frame[], t: number) => fr.reduce((b, f, i) => Math.abs(f.t - t) < Math.abs(fr[b].t - t) ? i : b, 0)

export interface Found { back: number; top: number; low: number; up: number; gap: number; start: number; end: number; best: boolean }

/** Every place where the hands go high, low, then high again. `best` marks the one to use. */
export function findSwings(fr: Frame[]): Found[] {
  if (fr.length < 8) return []
  const { h, raw, torso } = heights(fr), segs: { a: number; b: number }[] = []
  h.forEach((v, i) => {
    if (v < 0.55) return
    const s = segs[segs.length - 1]
    if (s && s.b === i - 1) s.b = i; else segs.push({ a: i, b: i })
  })
  const out: Found[] = []
  for (let k = 0; k + 1 < segs.length; k++) {
    const A = segs[k], B = segs[k + 1]
    let v = A.b
    for (let i = A.b; i <= B.a; i++) if (raw[i] < raw[v]) v = i
    if (raw[v] > 0.35) continue
    out.push({ back: fr[A.a].t, top: fr[A.b].t, low: fr[v].t, up: fr[B.a].t, gap: fr[B.a].t - fr[A.b].t, start: 0, end: 0, best: false })
  }
  if (!out.length) return []
  const quick = Math.min(...out.map(s => s.gap))
  const real = out.filter(s => s.gap <= quick * 2.2)     // slow gaps are the club being lowered
  real[real.length - 1].best = true                      // practice swings come first
  for (const s of real) {
    const T = Math.max(s.gap / 2, 0.12)
    s.start = Math.max(fr[0].t, fr[stillBefore(fr, h, nearest(fr, s.back), T, torso)].t - 0.8 * T)
    s.end = Math.min(fr[fr.length - 1].t, s.up + 5 * T)
  }
  return real
}

/** Walk back from frame i to the last moment the hands were resting at address. */
function stillBefore(fr: Frame[], h: number[], i: number, T: number, torso: number) {
  let j = i
  for (; j > 0; j--) {
    if (h[j] > 0.4) continue
    let k = j
    while (k > 0 && fr[j].t - fr[k].t < T * 0.7) k--
    if (dist(body(fr[j].p).hands, body(fr[k].p).hands) < 0.05 * torso) break
  }
  return j
}

/** Address, top, impact, finish. `strike` = time of the ball sound, when heard near the low point. */
export function locate(fr: Frame[], strike: number | null): Anchors | null {
  const s = findSwings(fr).pop()
  if (!s) return null
  const { h, torso } = heights(fr)
  const impact = nearest(fr, strike ?? s.low), a = nearest(fr, s.back)
  /* top = the last moment before the hands really start down (many swings float at the top first) */
  const fall = (i: number) => (h[i] - h[i + 1]) / Math.max(fr[i + 1].t - fr[i].t, 0.004)
  let fastest = nearest(fr, s.top)
  for (let i = a; i < impact; i++) if (fall(i) > fall(fastest)) fastest = i
  /* the tracked hands can stall halfway down in a blurred picture, so keep going back until they are really high */
  const high = Math.max(...h.slice(a, impact)), low = h[impact], need = low + 0.75 * (high - low)
  let top = fastest
  while (top > a && (h[top] < need || fall(top - 1) > fall(fastest) * 0.18)) top--
  const span = Math.max(fr[impact].t - fr[top].t, 0.05), just = h.slice(0, top + 1).filter((_, i) => fr[top].t - fr[i].t <= span * 0.6)
  while (top > a && h[top] < Math.max(...just) - 0.05 * (high - low)) top--
  const T = Math.max(fr[impact].t - fr[top].t, 0.05)
  let finish = fr.length - 1
  for (let i = nearest(fr, s.up); i < fr.length; i++) {
    let k = i
    while (k < fr.length - 1 && fr[k].t - fr[i].t < T * 0.5) k++
    if (fr[k].t - fr[i].t < T * 0.4) break
    const p = body(fr[i].p), q = body(fr[k].p)
    if (dist(p.hip, q.hip) < 0.03 * torso && dist(p.hands, q.hands) < 0.12 * torso) { finish = i; break }
  }
  return { address: stillBefore(fr, h, top, T, torso), top, impact, finish: Math.max(finish, Math.min(impact + 1, fr.length - 1)) }
}

/** The five in-between positions. Also used after somebody corrects one of the four anchors by hand. */
export function fillPositions(fr: Frame[], a: Anchors): Positions {
  const { h } = heights(fr), tA = fr[a.address].t, tT = fr[a.top].t, tI = fr[a.impact].t, tF = fr[a.finish].t
  const first = (from: number, to: number, ok: (i: number) => boolean, orT: number) => {
    for (let i = from; i < to; i++) if (ok(i)) return i
    return nearest(fr, orT)
  }
  const h0 = h[a.address], top = Math.max(h[a.top], h0 + 0.3)
  return {
    ...a,
    takeaway: first(a.address, a.top, i => h[i] > h0 + (top - h0) * 0.2, tA + (tT - tA) * 0.35),
    backswing: first(a.address, a.top, i => h[i] > h0 + (top - h0) * 0.62, tA + (tT - tA) * 0.6),
    transition: nearest(fr, tT + (tI - tT) * 0.22),
    downswing: nearest(fr, tT + (tI - tT) * 0.58),
    follow: nearest(fr, Math.min(tI + (tI - tT) * 0.45, tF)),
  }
}

export function detectView(p: Pt[]): View {
  const b = body(p)
  return Math.abs(p[11][0] - p[12][0]) / dist(b.sh, b.hip) > 0.5 ? 'face' : 'line'
}

/* average close neighbours so one shaky frame cannot decide a number */
function steady(fr: Frame[], i: number, w: number): { p: Pt[]; w: number[][] | null } {
  const near = fr.filter(f => Math.abs(f.t - fr[i].t) <= w), use = near.length ? near : [fr[i]]
  const avg = (pick: (f: Frame) => number[][]) => pick(fr[i]).map((_, k) => [0, 1, 2].map(d => use.reduce((s, f) => s + pick(f)[k][d], 0) / use.length))
  return { p: avg(f => f.p) as Pt[], w: use.every(f => f.w) ? avg(f => f.w!) : null }
}
const seen = (p: Pt[], ids: number[]) => Math.min(...ids.map(i => p[i][2]))
/* lean of the upper body from vertical; + = shoulders on the `dir` side of the hips */
const lean = (b: ReturnType<typeof body>, dir: number) => deg(Math.atan2((b.sh[0] - b.hip[0]) * dir, b.hip[1] - b.sh[1]))
/* bend of a joint: 0 = straight */
const flex = (p: Pt[], [a, b, c]: number[]) => {
  const u = [p[a][0] - p[b][0], p[a][1] - p[b][1]], v = [p[c][0] - p[b][0], p[c][1] - p[b][1]]
  return 180 - deg(Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)), -1, 1)))
}
const yaw = (w: number[][], a: number, b: number) => deg(Math.atan2(w[b][2] - w[a][2], w[b][0] - w[a][0]))
const wrap = (a: number) => ((a + 540) % 360) - 180
const TRUNK = [11, 12, 23, 24]

/** Which way the target is in a face-on picture: the hands leave to the other side. */
export function targetSide(fr: Frame[], pos: Anchors): 1 | -1 {
  const A = body(fr[pos.address].p), torso = torsoOf(fr[pos.address])
  let q = pos.address
  while (q < pos.top && body(fr[q].p).hands[1] > A.hands[1] - 0.45 * torso) q++
  return body(fr[q].p).hands[0] > A.hands[0] ? -1 : 1
}

export function measureSwing(fr: Frame[], pos: Positions, view: View): Record<string, Raw> {
  const T = Math.max(fr[pos.impact].t - fr[pos.top].t, 0.05)
  const at = (k: keyof Positions, w: number) => { const s = steady(fr, pos[k], T * w); return { ...s, b: body(s.p), v: seen(s.p, TRUNK) } }
  const A = at('address', 0.3), P = at('top', 0.15), D = at('downswing', 0.08), I = at('impact', 0.07), W = at('follow', 0.08), F = at('finish', 0.3)
  const torso = dist(A.b.sh, A.b.hip), out: Record<string, Raw> = {}
  const put = (k: string, value: number, ...sure: number[]) => {
    if (Number.isFinite(value)) out[k] = { value: Math.round(value * 10) / 10, sure: clamp(Math.min(...sure), 0, 1) }
  }
  const rise = (x: typeof A) => 100 * (A.b.head[1] - x.b.head[1]) / torso

  put('tempo', (fr[pos.top].t - fr[pos.address].t) / T, 1)
  put('headUp', rise(I), A.v, I.v)

  /* how long and how still the finish is held, when the clip runs on long enough */
  const rest = fr.slice(pos.finish), last = rest[rest.length - 1]
  if (rest.length > 3 && last.t - rest[0].t > T * 1.2) {
    const xs = rest.map(f => body(f.p).hip[0])
    put('hold', 100 * (Math.max(...xs) - Math.min(...xs)) / torso, F.v)
  }

  if (view === 'face') {
    const dir = targetSide(fr, pos), left = (A.p[27][0] - A.p[28][0]) * dir > 0   // left = the left side leads
    const lead = left ? [11, 13, 15] : [12, 14, 16]
    const stance = Math.abs(A.p[27][0] - A.p[28][0]), sw = Math.abs(A.p[11][0] - A.p[12][0]), feet = seen(A.p, [27, 28])
    const back = [A.p[27][0], A.p[28][0]].sort((a, b) => (a - b) * dir)
    const to = (x: typeof A, y = A) => 100 * (x.b.hip[0] - y.b.hip[0]) * dir / stance
    put('stance', 100 * stance / sw, A.v, feet)
    put('tiltSetup', lean(A.b, -dir), A.v)
    put('sway', -to(P), A.v, P.v, feet)
    put('tiltTop', lean(P.b, -dir), P.v)
    put('headBack', 100 * (A.b.head[0] - P.b.head[0]) * dir / sw, A.v, P.v)
    const hw = (x: typeof A) => Math.abs(x.p[23][0] - x.p[24][0])
    put('hipTurnFace', deg(Math.acos(clamp(hw(P) / hw(A), 0, 1))), A.v, P.v)
    put('leadArmTop', flex(P.p, lead), seen(P.p, lead))
    put('hipDrive', to(D, P), P.v, D.v, feet)
    put('hipShift', to(I), A.v, I.v, feet)
    put('tiltImpact', lean(I.b, -dir), I.v)
    put('headThrough', 100 * (I.b.head[0] - A.b.head[0]) * dir / sw, A.v, I.v)
    put('leadArmThrough', flex(W.p, lead), seen(W.p, lead))
    put('finish', 100 * (F.b.hip[0] - back[0]) / (back[1] - back[0]), A.v, F.v, feet)
    /* do the hips start towards the target before the hands start down? + = hips first, % of the downswing */
    const lo = Math.max(pos.address, nearest(fr, fr[pos.top].t - T * 0.8)), part = fr.slice(lo, pos.impact + 1)
    if (part.length > 8) {
      const hx = part.map(f => body(f.p).hip[0] * dir / torso), hy = part.map(f => -body(f.p).hands[1] / torso)
      const iMin = hx.indexOf(Math.min(...hx)), iMax = hy.indexOf(Math.max(...hy))
      const hipAt = part.findIndex((_, i) => i >= iMin && hx[i] > hx[iMin] + 0.04), handAt = part.findIndex((_, i) => i >= iMax && hy[i] < hy[iMax] - 0.12)
      if (hipAt > 0 && handAt > 0) put('sequence', 100 * (part[handAt].t - part[hipAt].t) / T, P.v, D.v)
    }
  } else {
    const dir = A.b.hands[0] > A.b.ank[0] ? 1 : -1                       // side the ball is on
    const near = dir > 0 ? [24, 26, 28] : [23, 25, 27]                   // trail leg is closest to the camera
    const bend = lean(A.b, dir), knee = flex(A.p, near), legs = seen(A.p, near)
    const inn = (x: typeof A) => 100 * (x.b.hip[0] - A.b.hip[0]) * dir / torso
    put('bend', bend, A.v)
    put('knee', knee, legs)
    put('bendTop', lean(P.b, dir) - bend, A.v, P.v)
    put('headTop', rise(P), A.v, P.v)
    put('kneeTop', knee - flex(P.p, near), legs, seen(P.p, near))
    if (A.w && P.w) {
      put('shoulderTurn', Math.abs(wrap(yaw(P.w, 12, 11) - yaw(A.w, 12, 11))), A.v, P.v)
      put('hipTurn', Math.abs(wrap(yaw(P.w, 24, 23) - yaw(A.w, 24, 23))), A.v, P.v)
    }
    put('standDown', bend - lean(D.b, dir), A.v, D.v)
    put('hipsInDown', inn(D), A.v, D.v)
    put('standUp', bend - lean(I.b, dir), A.v, I.v)
    put('hipsIn', inn(I), A.v, I.v)
    put('standThrough', bend - lean(W.b, dir), A.v, W.v)
    put('finishTall', 100 * Math.abs(F.b.sh[0] - F.b.ank[0]) / torso, F.v, seen(F.p, [27, 28]))
    /* hand path: how far out the hands are coming down, compared with going back, at the same height */
    const path = (from: number, to: number) => {
      const xs: number[] = []
      for (const lvl of [0.35, 0.5, 0.65]) for (let i = from; i < to; i++) {
        const a = body(fr[i].p), b = body(fr[i + 1].p), ha = (a.hip[1] - a.hands[1]) / torso, hb = (b.hip[1] - b.hands[1]) / torso
        if ((ha - lvl) * (hb - lvl) > 0 || ha === hb) continue
        const k = (lvl - ha) / (hb - ha)
        xs.push((a.hands[0] - a.hip[0] + k * (b.hands[0] - b.hip[0] - a.hands[0] + a.hip[0])) * dir / torso); break
      }
      return xs.length === 3 ? xs.reduce((s, x) => s + x) / 3 : NaN
    }
    put('handPath', 100 * (path(pos.top, pos.impact) - path(pos.address, pos.top)), A.v, D.v)
  }
  return out
}

/* ---------- putting: a small pendulum, so the hands never go high ---------- */

/** Address, end of the backstroke, impact (hands back where they started) and end of the stroke. Face-on only. */
export function locatePutt(fr: Frame[], strike: number | null): Anchors | null {
  if (fr.length < 10) return null
  const torso = median(fr.map(torsoOf)), x = fr.map(f => body(f.p).hands[0] / torso)
  /* the stroke is the biggest one-way hand move */
  let best = 0, a = 0, b = 0
  for (let i = 0; i < x.length; i++) for (let j = i + 1; j < x.length && fr[j].t - fr[i].t < 1.6; j++) {
    const v = Math.abs(x[j] - x[i]) - 0.05 * (fr[j].t - fr[i].t)
    if (v > best) { best = v; a = i; b = j }
  }
  if (best < 0.18) return null
  const dir = Math.sign(x[b] - x[a])
  let s = a
  while (s > 0 && fr[a].t - fr[s].t < 1.5 && (x[s - 1] - x[s]) * dir > -0.004) s--
  let impact = strike != null ? nearest(fr, strike) : a
  if (strike == null || impact <= a || impact > b) { impact = a; while (impact < b && (x[impact] - x[s]) * dir < 0) impact++ }
  return s < a && a < impact ? { address: s, top: a, impact, finish: b } : null
}

export function measurePutt(fr: Frame[], pos: Anchors): Record<string, Raw> {
  const S = fr.slice(pos.address, pos.impact + 1), A = body(fr[pos.address].p), torso = torsoOf(fr[pos.address])
  const sure = Math.min(...S.map(f => seen(f.p, TRUNK)))
  const move = (pick: (b: ReturnType<typeof body>) => V2, from: V2) => 100 * Math.max(...S.map(f => dist(pick(body(f.p)), from))) / torso
  const r = (v: number) => Math.round(v * 10) / 10
  return {
    puttHead: { value: r(move(b => b.head, A.head)), sure }, puttHips: { value: r(move(b => b.hip, A.hip)), sure },
    puttTempo: { value: r((fr[pos.top].t - fr[pos.address].t) / Math.max(fr[pos.impact].t - fr[pos.top].t, 0.05)), sure: 1 },
  }
}

/* ---------- sound ---------- */

/** The ball strike in a mono signal, looked for only close to where the hands were lowest. */
export function findStrike(sig: Float32Array, rate: number, near: number, reach: number): number | null {
  const n = Math.round(rate * 0.005), end = sig.length - n
  const energy = (i: number) => { let e = 0; for (let k = i; k < i + n; k++) e += (sig[k] - sig[k - 1]) ** 2; return Math.sqrt(e / n) }
  const wide: number[] = []
  for (let i = Math.max(1, Math.floor((near - 1.5) * rate)); i < Math.min(end, (near + 1.5) * rate); i += n) wide.push(energy(i))
  const floor = median(wide) || 1e-6
  let best = -1, top = 0
  for (let i = Math.max(1, Math.floor((near - reach) * rate)); i < Math.min(end, (near + reach) * rate); i += n) {
    const e = energy(i); if (e > top) { top = e; best = i }
  }
  return top > floor * 8 ? best / rate : null
}
