import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Circle, Pause, PenLine, PersonStanding, Play, Route, Ruler, Slash, Spline, Trash2, Undo2 } from 'lucide-react'
import { POSITIONS } from '../analysis/measures.ts'
import type { Drawing, Frame, PosKey, Swing } from '../analysis/types.ts'
import { cx, Icon } from './bits.tsx'

const BONES = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]]
export const HOT: Record<string, number[]> = { sway: [23, 24], headBack: [0], tiltTop: [11, 12, 23, 24], leadArmTop: [13, 14], bendTop: [11, 12, 23, 24], headTop: [0], kneeTop: [25, 26], sequence: [23, 24], handPath: [15, 16], hipDrive: [23, 24], standDown: [11, 12, 23, 24], hipsInDown: [23, 24], hipShift: [23, 24], tiltImpact: [11, 12, 23, 24], headThrough: [0], hipsIn: [23, 24], standUp: [11, 12, 23, 24], headUp: [0], leadArmThrough: [13, 14, 15, 16], standThrough: [11, 12, 23, 24], finish: [23, 24], finishTall: [11, 12, 27, 28], hold: [23, 24], stance: [27, 28], tiltSetup: [11, 12, 23, 24], bend: [11, 12, 23, 24], knee: [25, 26], puttHead: [0], puttHips: [23, 24] }
export const mid = (f: Frame, a: number, b: number): [number, number] => [(f.p[a][0] + f.p[b][0]) / 2, (f.p[a][1] + f.p[b][1]) / 2]

/** The part of the picture that is shown: wide videos are cropped to the golfer, never stretched. */
export function cropOf(s: Swing) {
  const w = Math.min(s.ar, 0.75); if (s.ar <= 0.75) return { x: 0, w: s.ar }
  const xs = s.frames.map(f => mid(f, 23, 24)[0]).sort((a, b) => a - b), m = xs[xs.length >> 1] ?? s.ar / 2
  return { x: Math.max(0, Math.min(s.ar - w, m - w / 2)), w }
}
export interface Layers { body: boolean; guides: boolean; path: boolean }
/** Draws the overlay for one picture. Coordinates are picture heights; k = pixels per picture height. */
export function overlay(c: CanvasRenderingContext2D, s: Swing, i: number, k: number, x0: number, L: Layers, hot: number[], draw: Drawing[], coach: Drawing[]) {
  const f = s.frames[i], X = (x: number) => (x - x0) * k, Y = (y: number) => y * k, lw = Math.max(1.5, k / 230)
  const seg = (a: [number, number], b: [number, number]) => { c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(b[0]), Y(b[1])); c.stroke() }
  c.lineCap = c.lineJoin = 'round'
  if (L.guides) {
    const A = s.frames[s.pos.address], hip = mid(A, 23, 24), sh = mid(A, 11, 12), now = mid(f, 23, 24), torso = Math.hypot(sh[0] - hip[0], sh[1] - hip[1])
    const ear = mid(A, 7, 8)
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = lw; c.setLineDash([lw * 3, lw * 3])
    c.beginPath(); c.arc(X(ear[0]), Y(ear[1]), torso * 0.33 * k, 0, 7); c.stroke()
    if (s.view === 'face') seg([hip[0], sh[1]], [hip[0], Math.max(A.p[27][1], A.p[28][1])])
    else {
      const out = mid(A, 15, 16)[0] > hip[0] ? -1 : 1, x = hip[0] + out * torso * 0.3
      seg([x, sh[1]], [x, Math.max(A.p[27][1], A.p[28][1])]); seg(hip, [hip[0] + (sh[0] - hip[0]) * 1.35, hip[1] + (sh[1] - hip[1]) * 1.35])
    }
    c.setLineDash([])
    if (Math.abs(now[0] - hip[0]) > torso * 0.04) { c.strokeStyle = '#c6f135'; c.lineWidth = lw * 1.6; const y = now[1], d = Math.sign(now[0] - hip[0]), h = torso * 0.05; seg([hip[0], y], [now[0], y]); seg([now[0], y], [now[0] - d * h, y - h]); seg([now[0], y], [now[0] - d * h, y + h]) }
  }
  if (L.path) {
    const run = (a: number, b: number, col: string) => { if (b <= a) return; c.strokeStyle = col; c.lineWidth = lw * 1.8; c.beginPath(); for (let j = a; j <= b; j++) { const h = mid(s.frames[j], 15, 16); j === a ? c.moveTo(X(h[0]), Y(h[1])) : c.lineTo(X(h[0]), Y(h[1])) } c.stroke() }
    run(s.pos.address, Math.min(i, s.pos.top), 'rgba(255,255,255,.8)'); run(s.pos.top, Math.min(i, s.pos.follow), '#c6f135')
  }
  if (L.body) {
    c.lineWidth = lw * 1.5
    for (const [a, b] of BONES) { const v = Math.min(f.p[a][2], f.p[b][2]); if (v < 0.3) continue; c.strokeStyle = `rgba(198,241,53,${v < 0.6 ? 0.4 : 0.95})`; seg([f.p[a][0], f.p[a][1]], [f.p[b][0], f.p[b][1]]) }
    c.fillStyle = '#fff'; for (const j of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) if (f.p[j][2] > 0.3) { c.beginPath(); c.arc(X(f.p[j][0]), Y(f.p[j][1]), lw * 1.7, 0, 7); c.fill() }
  }
  if (hot.length) {
    const pts = hot.map(j => f.p[j]), mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length
    c.strokeStyle = '#ff7a5f'; c.lineWidth = lw * 2; c.beginPath(); c.arc(X(mx), Y(my), Math.max(0.055, ...pts.map(p => Math.hypot(p[0] - mx, p[1] - my) + 0.025)) * k, 0, 7); c.stroke()
  }
  for (const [set, col] of [[draw, '#fff'], [coach, '#ffb636']] as const) for (const d of set) {
    if (d.frame !== i || !d.pts.length) continue
    c.strokeStyle = col; c.lineWidth = lw * 2; const [a, b] = [d.pts[0], d.pts[d.pts.length - 1]]
    if (d.kind === 'line') seg(a, b)
    else if (d.kind === 'circle') { c.beginPath(); c.arc(X(a[0]), Y(a[1]), Math.hypot(b[0] - a[0], b[1] - a[1]) * k, 0, 7); c.stroke() }
    else { c.beginPath(); d.pts.forEach((p, n) => n ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1]))); c.stroke() }
  }
}
/** Opens pictures as they are needed and lets old ones go, so long swings do not fill the phone's memory. */
export function useBitmaps(frames: Frame[]) {
  const store = useRef(new Map<number, ImageBitmap>())
  useEffect(() => { const m = store.current; return () => { m.forEach(b => b.close()); m.clear() } }, [frames])
  return useCallback(async (i: number) => {
    const m = store.current, hit = m.get(i); if (hit) { m.delete(i); m.set(i, hit); return hit }
    const b = frames[i]?.b; if (!b) return null
    const bmp = await createImageBitmap(b); m.set(i, bmp)
    if (m.size > 24) { const [k, v] = m.entries().next().value!; m.delete(k); v.close() }
    return bmp
  }, [frames])
}

type Tool = Drawing['kind']
interface Props { swing: Swing; frame: number; onFrame: (i: number) => void; hot?: number[]; coach?: Drawing[]; draw?: Drawing[]; onDraw?: (d: Drawing[]) => void; small?: boolean; layers?: Layers; mark?: 'mine' | 'coach' }
export function SwingPlayer({ swing: s, frame, onFrame, hot = [], coach = [], draw = [], onDraw, small, layers, mark = 'mine' }: Props) {
  const cv = useRef<HTMLCanvasElement>(null), [own, setL] = useState<Layers>({ body: true, guides: false, path: false }), L = layers ?? own
  const [play, setPlay] = useState(false), [speed, setSpeed] = useState(0.25), [tool, setTool] = useState<Tool | null>(null), [live, setLive] = useState<Drawing | null>(null)
  const crop = useMemo(() => cropOf(s), [s]), bmp = useBitmaps(s.frames), i = Math.max(0, Math.min(frame, s.frames.length - 1)), box = useRef<HTMLDivElement>(null), [size, setSize] = useState([0, 0])
  const latest = useRef(i); latest.current = i

  useEffect(() => { const ro = new ResizeObserver(e => setSize([e[0].contentRect.width, e[0].contentRect.height])); ro.observe(box.current!); return () => ro.disconnect() }, [])
  useEffect(() => {
    let gone = false
    void bmp(i).then(b => {
      const el = cv.current; if (gone || !el || !size[0]) return
      const d = Math.min(devicePixelRatio, 2), W = Math.round(size[0] * d), Hh = Math.round(size[1] * d)
      if (el.width !== W || el.height !== Hh) { el.width = W; el.height = Hh }
      const c = el.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, W, Hh)
      if (b) c.drawImage(b, crop.x * b.height, 0, crop.w * b.height, b.height, 0, 0, W, Hh)
      const mine = live ? [...draw, live] : draw
      overlay(c, s, i, Hh, crop.x, L, play ? [] : hot, mark === 'coach' ? [] : mine, mark === 'coach' ? [...coach, ...mine] : coach)
    }).catch(() => undefined)
    void bmp(Math.min(i + 1, s.frames.length - 1)).catch(() => null)
    return () => { gone = true }
  }, [i, size, L, hot, draw, coach, live, s, crop, bmp, play, mark])

  const cb = useRef(onFrame); cb.current = onFrame
  useEffect(() => {
    if (!play) return
    const fr = s.frames, end = fr.length - 1; let id = 0, from = latest.current >= end ? 0 : latest.current, t0 = performance.now()
    const tick = (n: number) => {
      const t = fr[from].t + (n - t0) / 1000 * speed; let j = from; while (j < end && fr[j + 1].t <= t) j++
      cb.current(j); if (j >= end) { if (n - t0 > ((fr[end].t - fr[from].t) / speed + 0.7) * 1000) { from = 0; t0 = n } }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id)
  }, [play, speed, s])

  const pt = (e: PointerEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.height + crop.x) * 1e4) / 1e4, Math.round((e.clientY - r.top) / r.height * 1e4) / 1e4] }
  const drag = useRef<{ x: number; f: number } | null>(null)
  const down = (e: PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); if (tool) setLive({ frame: i, kind: tool, pts: [pt(e)] }); else { drag.current = { x: e.clientX, f: i } } }
  const move = (e: PointerEvent) => {
    if (live) { const p = pt(e); setLive({ ...live, pts: live.kind === 'free' ? live.pts.length < 300 ? [...live.pts, p] : live.pts : [live.pts[0], p] }) }
    else if (drag.current && Math.abs(e.clientX - drag.current.x) > 6) { setPlay(false); onFrame(Math.max(0, Math.min(s.frames.length - 1, drag.current.f + Math.round((e.clientX - drag.current.x) / 5)))) }
  }
  const up = (e: PointerEvent) => {
    if (live) { const [a, b] = [live.pts[0], live.pts[live.pts.length - 1]]; if (live.pts.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.012 || live.pts.length > 6) onDraw?.([...draw, live].slice(-60)); setLive(null) }
    else if (drag.current && Math.abs(e.clientX - drag.current.x) <= 6 && e.type === 'pointerup') setPlay(!play)
    drag.current = null
  }
  const go = (n: number) => { setPlay(false); onFrame(Math.max(0, Math.min(s.frames.length - 1, n))) }
  const marks = [...new Set([...draw, ...coach].map(d => d.frame))]
  const now = (Object.keys(POSITIONS) as PosKey[]).find(k => s.pos[k] === i)

  return <div>
    <div ref={box} className="relative mx-auto max-w-full touch-pan-y overflow-hidden rounded-xl bg-black select-none" style={{ aspectRatio: crop.w, height: small ? undefined : 'min(60dvh, 620px)', width: small ? '100%' : undefined }}>
      <canvas ref={cv} className={cx('absolute inset-0 size-full', tool && 'touch-none')} role="img" aria-label={`Swing picture ${i + 1} of ${s.frames.length}${now ? ', ' + POSITIONS[now] : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      {now && !play && <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/70 px-2 py-1 text-sm font-semibold">{POSITIONS[now]}</span>}
      {!small && !layers && <div className="absolute top-1.5 right-1.5 flex flex-col gap-1 rounded-full bg-black/55">
        <Icon label="Body points" on={L.body} onClick={() => setL({ ...own, body: !own.body })}><PersonStanding size={20} /></Icon>
        <Icon label="Guides from setup" on={L.guides} onClick={() => setL({ ...own, guides: !own.guides })}><Ruler size={20} /></Icon>
        <Icon label="Hand path" on={L.path} onClick={() => setL({ ...own, path: !own.path })}><Route size={20} /></Icon>
        {onDraw && <Icon label="Draw" on={!!tool} onClick={() => { setPlay(false); setTool(tool ? null : 'line') }}><PenLine size={20} /></Icon>}
      </div>}
      {tool && <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 rounded-full bg-black/75">
        <Icon label="Line" on={tool === 'line'} onClick={() => setTool('line')}><Slash size={20} /></Icon><Icon label="Circle" on={tool === 'circle'} onClick={() => setTool('circle')}><Circle size={20} /></Icon><Icon label="Freehand" on={tool === 'free'} onClick={() => setTool('free')}><Spline size={20} /></Icon>
        <Icon label="Undo" disabled={!draw.length} onClick={() => onDraw!(draw.slice(0, -1))}><Undo2 size={20} /></Icon><Icon label="Clear this picture" disabled={!draw.some(d => d.frame === i)} onClick={() => onDraw!(draw.filter(d => d.frame !== i))}><Trash2 size={20} /></Icon>
      </div>}
    </div>
    {!small && <div className="mx-auto mt-2 max-w-md">
      <div className="relative flex h-11 items-center">
        <div aria-hidden className="pointer-events-none absolute inset-x-[10px] h-full">{(Object.keys(POSITIONS) as PosKey[]).map(k => <i key={k} className={cx('absolute bottom-0.5 h-1.5 w-0.5 -translate-x-1/2', s.pos[k] === i ? 'bg-lime' : 'bg-dim')} style={{ left: `${100 * s.pos[k] / (s.frames.length - 1)}%` }} />)}{marks.map(m => <i key={m} className="absolute top-1 size-1.5 -translate-x-1/2 rounded-full bg-amber" style={{ left: `${100 * m / (s.frames.length - 1)}%` }} />)}</div>
        <input type="range" aria-label="Move through the swing" min={0} max={s.frames.length - 1} value={i} onChange={e => go(+e.target.value)} className="relative h-11 w-full accent-lime" />
      </div>
      <div className="flex items-center justify-between">
        <Icon label="One picture back" onClick={() => go(i - 1)}><ChevronLeft /></Icon>
        <button type="button" aria-label={play ? 'Pause' : 'Play'} onClick={() => setPlay(!play)} className="inline-flex size-14 items-center justify-center rounded-full bg-ink text-black transition-transform active:scale-95">{play ? <Pause fill="currentColor" /> : <Play fill="currentColor" className="ml-0.5" />}</button>
        <Icon label="One picture on" onClick={() => go(i + 1)}><ChevronRight /></Icon>
        <div className="flex rounded-full border border-line" role="group" aria-label="Speed">{([[0.1, '1/10'], [0.25, '1/4'], [1, '1×']] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => setSpeed(v)} className={cx('num min-h-11 min-w-11 rounded-full px-2.5 text-sm font-semibold', speed === v ? 'bg-raised text-ink' : 'text-dim')}>{t}</button>)}</div>
      </div>
    </div>}
  </div>
}
export function Moments({ swing, frame, onFrame }: { swing: Swing; frame: number; onFrame: (i: number) => void }) {
  const keys = swing.club === 'putter' ? (['address', 'top', 'impact', 'finish'] as PosKey[]) : Object.keys(POSITIONS) as PosKey[]
  return <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none]" role="group" aria-label="Swing positions">{keys.map((k, n) => <button key={k} type="button" aria-pressed={swing.pos[k] === frame} onClick={() => onFrame(swing.pos[k])}
    className={cx('min-h-11 shrink-0 rounded-full border px-3.5 text-sm font-medium', swing.pos[k] === frame ? 'border-lime bg-lime text-black' : 'border-line text-silver')}><span className="num mr-1 opacity-60">{n + 1}</span>{swing.club === 'putter' && k === 'top' ? 'End of backstroke' : POSITIONS[k]}</button>)}</div>
}
