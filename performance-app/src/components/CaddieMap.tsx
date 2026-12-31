import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Crosshair, Flag, Layers, LocateFixed, Minus, Plus } from 'lucide-react'
import type { CourseHole, LatLng, Units } from '../lib/types'
import { bearing, distance, greenCenter } from '../lib/geo'
import { fit, fromScreen, metresPerPixel, tilesFor, toScreen, turn, unworld, world, type Pt, type View } from '../lib/view'
import { fromMetres } from '../lib/units'
import { cx } from './ui'

export type MapLayer = 'satellite' | 'book'
export type PlaceMode = 'front' | 'middle' | 'back' | 'shot' | 'pin' | null

/** A ball on the map, and the shot played from it. */
export interface MapShot extends LatLng {
  /** Position in the hole's list of shots. */
  i: number
  putt: boolean
  /** Club, or anything else worth a word beside the line. */
  label?: string
  tone?: string
}

/** With a key from an ArcGIS Location Platform account (VITE_ESRI_KEY) the pictures come from Esri's service for apps that are sold. */
const ESRI_KEY = import.meta.env.VITE_ESRI_KEY as string | undefined
const SAT = (z: number, x: number, y: number) =>
  ESRI_KEY
    ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${ESRI_KEY}`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
/** Esri asks for both: its own name, and everyone the photos come from (the service's own list, checked 30 December 2026). */
const CREDITS = 'Powered by Esri · Sources: Esri, Vantor, GeoEye, Earthstar Geographics, CNES/Airbus DS, USDA, USGS, AeroGRID, IGN, and the GIS User Community · © OpenStreetMap contributors'
/** Drawing the course: what can be dragged, what is being drawn, and the rest of the course around it. */
export interface MapDraw {
  /** The tee, the corners and the green of this hole, in order. */
  points: LatLng[]
  /** The tee that waits for its green. */
  tee?: LatLng | null
  picked: number | null
  onMove: (i: number, p: LatLng) => void
  onPick: (i: number) => void
  onTap: (p: LatLng) => void
  /** The outline being drawn. */
  shape: LatLng[]
  shapeKind: 'green' | 'bunker' | 'water' | null
  /** The bunker or water that was tapped. */
  marked?: LatLng[]
  others: CourseHole[]
  /** Greens the map has, that belong to no hole yet. */
  greens: LatLng[][]
  /** What to show first. A new `key` shows it again. */
  view: { key: string; points: LatLng[]; zoom: number }
}

const LAYER_KEY = 'ng.mapLayer'
const RINGS = [100, 150, 200]

export const BOOK = { bunker: '#efe3c0', water: '#6fb1dd', fairway: '#7fbf74', tee: '#a5d79a', green: '#b9e8a6' }

interface Props {
  hole: CourseHole | undefined
  units: Units
  /** Live position, or null. */
  player: { lat: number; lng: number; accuracy: number } | null
  /** The position is an old one: drawn grey. */
  old?: boolean
  /** The player is on this hole, so the map may close in on what is still ahead. */
  close?: boolean
  /** Where distances start: the player when on the hole, else the tee. */
  from: LatLng | null
  target: LatLng | null
  onTarget: (p: LatLng | null) => void
  shots: MapShot[]
  /** Where the ball went in, to draw the last shot. */
  holedAt?: LatLng | null
  /** Where the flag is today, when the player has put it somewhere. */
  pin?: LatLng | null
  /** Balls and the flag can be dragged. */
  onShotMove?: (i: number, p: LatLng) => void
  onShotTap?: (i: number) => void
  onPinMove?: (p: LatLng) => void
  picked?: number | null
  /** Replay: this many shots drawn, with a part for the one in the air. */
  upTo?: number
  /** Looking back at a hole: no measuring, no rings, and the shots decide what is in view. */
  review?: boolean
  /** Replay: close in on these points (the green, for the putts), and back out when gone. */
  focus?: LatLng[] | null
  placeMode: PlaceMode
  onPlace: (p: LatLng) => void
  /** GPS is not on yet: the position button turns it on. */
  onLocate?: () => void
  center?: LatLng
  className?: string
  /** Space the page's own overlays take, so the hole is fitted beside them. */
  pad?: { top: number; right: number; bottom: number; left: number }
  draw?: MapDraw
  children?: ReactNode
}

const PAD = { top: 28, right: 28, bottom: 28, left: 28 }

/**
 * The hole, always playing up the screen, on satellite imagery or as a drawn yardage book (which
 * needs no signal). Tap to measure, drag the target to fine-tune, pinch or drag to look around.
 */
export default function CaddieMap({ hole, units, player, old, close, from, target, onTarget, shots, placeMode, onPlace, center, className, pad = PAD, children, holedAt, pin, onShotMove, onShotTap, onPinMove, picked, upTo, review, focus, onLocate, draw }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const [moved, setMoved] = useState(false)
  const [layer, setLayer] = useState<MapLayer>(() => (!draw && localStorage.getItem(LAYER_KEY) === 'book' ? 'book' : 'satellite'))
  const [noTiles, setNoTiles] = useState(false)
  const [credits, setCredits] = useState(false)

  useLayoutEffect(() => {
    const el = box.current!
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    const ro = new ResizeObserver(read)
    ro.observe(el)
    read()
    return () => ro.disconnect()
  }, [])

  const green = greenCenter(hole?.green)
  const line = hole?.line
  const first = review && shots.length ? shots[0] : undefined
  const start = first ?? line?.[0]
  const end = pin ?? green ?? (first && !line ? (holedAt ?? shots[shots.length - 1]) : null) ?? line?.[line.length - 1] ?? null
  const up = start && end && distance(start, end) > 5 ? bearing(start, end) : 0

  // Well past the tee, show only the part still to play. In steps, so the map does not creep with every step walked.
  const whole = start && end ? distance(start, end) : 0
  const togo = close && player && end ? distance(player, end) : null
  // With no line on the map there is no tee: the player and the green are the whole picture.
  const zone = togo != null && togo > 15 && (whole > 60 ? togo < whole * 0.75 : !line && togo < 700) ? Math.ceil(togo / 60) : null

  // Nothing mapped: start where the player stands (in steps of about 100 m), if that is at this course.
  const here = !line && !green && player && (!center || distance(player, center) < 3000) ? `${player.lat.toFixed(3)},${player.lng.toFixed(3)}` : null

  const holeView = useMemo(() => {
    if (!size.w || !size.h) return null
    // While drawing, north stays up and the map stays where it is: only the next hole moves it.
    if (draw) {
      const [p] = draw.view.points
      return !p ? null : draw.view.points.length > 1 ? fit(draw.view.points, 0, size.w, size.h, pad, draw.view.zoom) : { center: { lat: p.lat, lng: p.lng }, zoom: draw.view.zoom, up: 0 }
    }
    if (zone != null && player && end) return fit([player, end, ...(hole?.green?.polygon ?? [])], bearing(player, end), size.w, size.h, pad, 19.5)
    const pts = [...(line ?? []), ...(hole?.green?.polygon ?? []), ...(green ? [green] : []), ...(review ? shots : []), ...(review && holedAt ? [holedAt] : [])]
    if (pts.length > 1) return fit(pts, up, size.w, size.h, pad)
    if (here && player) return { center: { lat: player.lat, lng: player.lng }, zoom: 17, up: 0 }
    const only = pts[0] ?? center ?? player
    return only ? { center: { lat: only.lat, lng: only.lng }, zoom: pts.length ? 17.5 : 16, up: 0 } : null
    // The player is only a last resort for a course with no map at all.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h, draw ? draw.view.key : hole, up, zone, pad.top, pad.right, pad.bottom, pad.left, center, !player, here, review && shots])

  // A new hole starts at the whole-hole view.
  useEffect(() => setMoved(false), [draw ? draw.view.key : hole])
  const v = (moved && view) || holeView

  // Replay glides between the whole hole and the green instead of jumping.
  const focusKey = focus?.length ? focus.map(p => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(' ') : ''
  const glided = useRef('')
  useEffect(() => {
    if (!holeView || glided.current === focusKey) return
    glided.current = focusKey
    const a = v ?? holeView
    const b = focusKey ? fit(focus!, up, size.w, size.h, pad, 21.8) : holeView
    const show = (x: View) => (setMoved(true), setView(x))
    const arrive = () => (focusKey ? show(b) : setMoved(false))
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return arrive()
    const t0 = performance.now()
    let id = requestAnimationFrame(function glide(now) {
      const k = Math.min(1, (now - t0) / 450)
      if (k >= 1) return arrive()
      const e = k * k * (3 - 2 * k)
      show({ up: a.up, zoom: a.zoom + (b.zoom - a.zoom) * e, center: { lat: a.center.lat + (b.center.lat - a.center.lat) * e, lng: a.center.lng + (b.center.lng - a.center.lng) * e } })
      id = requestAnimationFrame(glide)
    })
    return () => cancelAnimationFrame(id)
    // Only a new focus starts a glide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, !holeView])
  const look = (next: View) => {
    setMoved(true)
    setView({ ...next, zoom: Math.min(20.5, Math.max(13, next.zoom)) })
  }
  const zoomBy = (d: number) => v && look({ ...v, zoom: v.zoom + d })
  const greenView = () => {
    const pts = hole?.green?.polygon ?? (green ? [green] : [])
    if (!pts.length) return
    look(pts.length > 2 ? fit(pts, up, size.w, size.h, { top: 90, right: 60, bottom: 110, left: 100 }, 20.3) : { center: pts[0], zoom: 19.5, up })
  }

  // --- Fingers: one drags the map (or the target), two pinch. A short press is a tap.
  const g = useRef({ pts: new Map<number, Pt>(), start: null as Pt | null, view: null as View | null, dist: 0, mid: null as Pt | null, dragging: false, onTarget: false, multi: false, held: null as { i: number | 'pin'; at: Pt } | null })
  /** A ball or the flag on its way to a new place. Saved when the finger lifts. */
  const [drag, setDrag] = useState<{ i: number | 'pin'; p: LatLng } | null>(null)
  const local = (e: PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const grab = () => {
    const s = g.current
    const ps = [...s.pts.values()]
    s.view = v
    s.start = ps[0] ?? null
    if (ps.length >= 2) {
      s.dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y)
      s.mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 }
    }
  }
  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, [data-panel]')) return
    const s = g.current
    box.current!.setPointerCapture(e.pointerId)
    s.pts.set(e.pointerId, local(e))
    if (s.pts.size === 1) {
      s.dragging = false
      s.multi = false
      const t = target && v && toScreen(v, size.w, size.h)(target)
      const p = local(e)
      s.onTarget = !placeMode && !!t && Math.hypot(t.x - p.x, t.y - p.y) < 30
      s.held = null
      if (v && (draw || onShotMove || onShotTap || onPinMove)) {
        const on = toScreen(v, size.w, size.h)
        const near = [...(draw ? draw.points.map((x, i) => ({ i: i as number | 'pin', at: on(x) })) : []), ...(onShotMove || onShotTap ? shots.map(x => ({ i: x.i as number | 'pin', at: on(x) })) : []), ...(onPinMove && end ? [{ i: 'pin' as const, at: { x: on(end).x, y: on(end).y - 12 } }] : [])]
          .map(x => ({ ...x, d: Math.hypot(x.at.x - p.x, x.at.y - p.y) }))
          .sort((a, b) => a.d - b.d)[0]
        // Placing a new ball beside an old one must stay possible.
        if (near && near.d < (placeMode === 'shot' && near.i !== 'pin' ? 17 : 24)) s.held = { i: near.i, at: near.i === 'pin' ? on(end!) : near.at }
        if (s.held) s.onTarget = false
      }
    } else {
      s.multi = true
      s.onTarget = false
      s.held = null
      setDrag(null)
    }
    grab()
  }
  const move = (e: PointerEvent) => {
    const s = g.current
    if (!s.pts.has(e.pointerId) || !s.view || !s.start) return
    s.pts.set(e.pointerId, local(e))
    const ps = [...s.pts.values()]
    if (ps.length >= 2) {
      const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y)
      const mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 }
      const zoom = Math.min(20.5, Math.max(13, s.view.zoom + Math.log2(Math.max(20, d) / Math.max(20, s.dist))))
      // Keep the ground between the fingers under them.
      const held = fromScreen(s.view, size.w, size.h, s.mid!)
      const off = turn({ x: mid.x - size.w / 2, y: mid.y - size.h / 2 }, s.view.up)
      const c = world(held, zoom)
      look({ ...s.view, zoom, center: unworld({ x: c.x - off.x, y: c.y - off.y }, zoom) })
      return
    }
    const p = ps[0]
    if (!s.dragging && Math.hypot(p.x - s.start.x, p.y - s.start.y) < 8) return
    s.dragging = true
    if (s.held && (s.held.i === 'pin' ? onPinMove : (draw ?? onShotMove))) {
      // The ball keeps its distance from the finger, so it can be seen while it moves.
      return setDrag({ i: s.held.i, p: fromScreen(s.view, size.w, size.h, { x: s.held.at.x + p.x - s.start.x, y: s.held.at.y + p.y - s.start.y }) })
    }
    if (s.onTarget) return onTarget(fromScreen(s.view, size.w, size.h, p))
    const off = turn({ x: p.x - s.start.x, y: p.y - s.start.y }, s.view.up)
    const c = world(s.view.center, s.view.zoom)
    look({ ...s.view, center: unworld({ x: c.x - off.x, y: c.y - off.y }, s.view.zoom) })
  }
  const release = (e: PointerEvent, cancelled = false) => {
    const s = g.current
    if (!s.pts.delete(e.pointerId)) return
    if (s.pts.size) return grab()
    const held = s.held
    s.held = null
    if (drag) {
      setDrag(null)
      if (!cancelled) drag.i === 'pin' ? onPinMove?.(drag.p) : (draw?.onMove ?? onShotMove)?.(drag.i, drag.p)
      return
    }
    if (held && !cancelled && !s.dragging && !s.multi) {
      if (held.i !== 'pin') return (draw?.onPick ?? onShotTap)?.(held.i)
    }
    if (cancelled || s.dragging || s.multi || !v) return
    const p = fromScreen(v, size.w, size.h, local(e))
    if (draw) draw.onTap(p)
    else if (placeMode) onPlace(p)
    else if (!review) onTarget(s.onTarget ? null : p)
  }

  useEffect(() => {
    // React's wheel listener is passive, so the page would scroll too.
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return // plain scrolling keeps moving the page
      e.preventDefault()
      setMoved(true)
      setView(cur => {
        const b = cur ?? holeView
        return b && { ...b, zoom: Math.min(20.5, Math.max(13, b.zoom - e.deltaY / 300)) }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [holeView])

  const at = v ? toScreen(v, size.w, size.h) : null
  const tiles = v && layer === 'satellite' ? tilesFor(v, size.w, size.h) : null
  const mpp = v ? metresPerPixel(v) : 1
  const path = (ps: LatLng[], close = false) => ps.map((p, i) => `${i ? 'L' : 'M'}${at!(p).x.toFixed(1)},${at!(p).y.toFixed(1)}`).join('') + (close ? 'Z' : '')
  const num = (m: number) => String(Math.round(fromMetres(m, units)))
  const book = layer === 'book'
  const toMetre = units === 'yards' ? 0.9144 : 1

  const seg = (a: LatLng, b: LatLng) => {
    const m = distance(a, b)
    const p = at!(a)
    const q = at!(b)
    return { m, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, long: Math.hypot(p.x - q.x, p.y - q.y) > 46 }
  }
  const balls = shots.map(b => (drag?.i === b.i ? { ...b, ...drag.p } : b))
  // Without a green or a flag on record there is nothing to put a flag in.
  const flag = drag?.i === 'pin' ? drag.p : review && !pin && !green ? null : (end ?? null)
  /** From the player straight to the pin, with the distance on it. It moves with every step. */
  const toPin = at && close && player && flag && !target && !placeMode && !review ? seg(player, flag) : null
  const legs = at && target ? [from && seg(from, target), end && seg(target, end)].filter(x => !!x) : []

  return (
    <div
      ref={box}
      className={cx('chrome-dark relative isolate touch-none select-none overflow-hidden', book ? 'bg-[#3d7a45]' : 'bg-[#16201a]', placeMode && 'ring-4 ring-inset ring-warn', className)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={e => release(e)}
      onPointerCancel={e => release(e, true)}
      role="application"
      aria-label={draw ? 'Map to draw the hole on' : review ? 'Map of the hole with your shots' : 'Map of the hole. Tap to measure a distance.'}
      data-testid="caddie-map"
    >
      {tiles && (
        <div className="absolute left-1/2 top-1/2 size-0" style={{ transform: `rotate(${-v!.up}deg) scale(${tiles.scale})` }} aria-hidden>
          {tiles.tiles.map(t => (
            <img
              key={t.key}
              // Readable for the service worker, so that it never keeps a refusal as a photo (see vite.config.ts).
              crossOrigin="anonymous"
              src={SAT(t.z, t.x, t.y)}
              alt=""
              draggable={false}
              className="absolute max-w-none"
              style={{ left: t.left, top: t.top, width: 256.6, height: 256.6 }}
              onLoad={() => setNoTiles(false)}
              onError={e => {
                e.currentTarget.style.visibility = 'hidden'
                setNoTiles(true)
              }}
            />
          ))}
        </div>
      )}

      {at && (
        <svg className="pointer-events-none absolute inset-0" width={size.w} height={size.h} aria-hidden>
          {(hole?.features ?? [])
            .slice()
            .sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
            .map((f, i) =>
              book ? (
                <path key={i} d={path(f.poly, true)} fill={BOOK[f.kind]} stroke="#1d3d22" strokeOpacity={0.35} strokeWidth={1} />
              ) : f.kind === 'bunker' || f.kind === 'water' ? (
                <path key={i} d={path(f.poly, true)} fill={f.kind === 'water' ? '#4aa3e0' : '#ffe9ad'} fillOpacity={0.18} stroke={f.kind === 'water' ? '#8fd0ff' : '#ffe9ad'} strokeOpacity={0.9} strokeWidth={1.2} />
              ) : null,
            )}
          {hole?.green?.polygon && <path d={path(hole.green.polygon, true)} fill={book ? BOOK.green : '#7ee2b8'} fillOpacity={book ? 1 : 0.22} stroke={book ? '#1d3d22' : '#eafff5'} strokeWidth={1.6} />}
          {!draw && line && line.length > 1 && <path d={path(line)} fill="none" stroke="#fff" strokeOpacity={target ? 0.35 : 0.75} strokeWidth={1.6} strokeDasharray="5 6" />}

          {end &&
            !draw &&
            !placeMode &&
            !review &&
            RINGS.map(r => {
              const c = at(end)
              const px = (r * toMetre) / mpp
              if (px < 34) return null
              // Only the part of the ring in front of the green.
              const a = turn({ x: 0, y: px }, 24)
              const b = turn({ x: 0, y: px }, -24)
              return (
                <g key={r}>
                  <path d={`M${c.x + a.x},${c.y + a.y}A${px},${px} 0 0 0 ${c.x + b.x},${c.y + b.y}`} fill="none" stroke="#fff" strokeOpacity={0.4} strokeWidth={1} />
                  <text x={c.x + b.x + 4} y={c.y + b.y + 4} fontSize={10} fontWeight={600} fill="#fff" fillOpacity={0.85} stroke="#000" strokeOpacity={0.35} strokeWidth={2.5} paintOrder="stroke">
                    {r}
                  </text>
                </g>
              )
            })}

          {balls.map((b, k) => {
            const to = balls[k + 1] ?? (holedAt ? flag : null)
            if (!to) return null
            const part = upTo == null ? 1 : Math.min(1, Math.max(0, upTo - k))
            if (!part) return null
            const p = at(b)
            const q = at(to)
            const c = bow(p, q, b.putt)
            const long = Math.hypot(p.x - q.x, p.y - q.y)
            const m = distance(b, to)
            const mid = along(p, c, q, 0.5)
            const text = [b.label, b.putt || m < 1 ? '' : num(m)].filter(Boolean).join(' · ')
            return (
              <g key={b.i}>
                <path d={`M${p.x},${p.y}Q${c.x},${c.y} ${q.x},${q.y}`} pathLength={1} strokeDasharray={part < 1 ? `${part} 2` : undefined} fill="none" stroke="#0a0a0b" strokeOpacity={0.55} strokeWidth={5} strokeLinecap="round" />
                <path d={`M${p.x},${p.y}Q${c.x},${c.y} ${q.x},${q.y}`} pathLength={1} strokeDasharray={part < 1 ? `${part} 2` : undefined} fill="none" stroke={b.tone ?? GOLD} strokeWidth={2.6} strokeLinecap="round" />
                {part < 1 && <circle cx={along(p, c, q, part).x} cy={along(p, c, q, part).y} r={5.5 + 3 * Math.sin(Math.PI * part)} fill="#fff" stroke="#0a0a0b" strokeWidth={1.5} />}
                {part === 1 && long > 64 && text && !target && (
                  <g transform={`translate(${mid.x},${mid.y})`}>
                    <rect x={-text.length * 3.4 - 8} y={-10} width={text.length * 6.8 + 16} height={20} rx={10} fill="#0a0a0b" fillOpacity={0.82} />
                    <text y={4} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</text>
                  </g>
                )}
              </g>
            )
          })}
          {balls.map((b, k) => {
            if (upTo != null && k > upTo) return null
            const p = at(b)
            const on = picked === b.i || drag?.i === b.i
            return (
              <g key={b.i}>
                {onShotMove && <circle cx={p.x} cy={p.y} r={16} fill="#fff" fillOpacity={0.18} stroke="#fff" strokeOpacity={0.7} strokeDasharray="3 3" />}
                <circle cx={p.x} cy={p.y} r={on ? 13 : 10} fill={on ? '#fff' : (b.tone ?? GOLD)} stroke="#0a0a0b" strokeWidth={2} />
                <text x={p.x} y={p.y + 3.8} fontSize={11} fontWeight={700} textAnchor="middle" fill="#0a0a0b">
                  {b.i + 1}
                </text>
              </g>
            )
          })}

          {[hole?.green?.front, hole?.green?.back].map((p, i) => p && <circle key={i} cx={at(p).x} cy={at(p).y} r={4} fill="#c7c9ce" stroke="#0a0a0b" strokeWidth={1.5} />)}
          {draw && <Drawing draw={draw} drag={drag?.i === 'pin' ? null : (drag as { i: number; p: LatLng } | null)} at={at} path={path} />}
          {flag && !draw && <FlagMark p={at(flag)} held={!!onPinMove} />}

          {toPin && <path d={path([player!, flag!])} fill="none" stroke={old ? '#c7c9ce' : '#fff'} strokeWidth={2.4} strokeDasharray={old ? '3 5' : undefined} strokeLinecap="round" />}
          {toPin?.long && (
            <g transform={`translate(${toPin.x},${toPin.y})`} data-testid="to-pin">
              <rect x={-25} y={-14} width={50} height={28} rx={14} fill="#0a0a0b" fillOpacity={0.88} />
              <text y={6} textAnchor="middle" fontSize={17} fontWeight={700} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {num(toPin.m)}
              </text>
            </g>
          )}
          {player && (
            <>
              <circle cx={at(player).x} cy={at(player).y} r={Math.max(9, player.accuracy / mpp)} fill={old ? "#9aa0a8" : "#4c8dff"} fillOpacity={0.16} stroke={old ? "#c7c9ce" : "#8ab4ff"} strokeOpacity={0.6} />
              <circle cx={at(player).x} cy={at(player).y} r={7.5} fill={old ? "#7c828b" : "#3b82f6"} stroke="#fff" strokeWidth={2.5} />
            </>
          )}

          {target && (
            <>
              {from && <path d={path([from, target])} fill="none" stroke="#fff" strokeWidth={2.2} />}
              {end && <path d={path([target, end])} fill="none" stroke="#fff" strokeWidth={2.2} strokeDasharray="2 5" strokeLinecap="round" />}
              <circle cx={at(target).x} cy={at(target).y} r={17} fill="#0a0a0b" fillOpacity={0.35} stroke="#fff" strokeWidth={2.2} />
              <circle cx={at(target).x} cy={at(target).y} r={2.6} fill="#fff" />
              {legs.map(
                (l, i) =>
                  l.long && (
                    <g key={i} transform={`translate(${l.x},${l.y})`}>
                      <rect x={-22} y={-13} width={44} height={26} rx={13} fill="#0a0a0b" fillOpacity={0.85} />
                      <text y={5.5} textAnchor="middle" fontSize={15} fontWeight={700} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {num(l.m)}
                      </text>
                    </g>
                  ),
              )}
            </>
          )}
        </svg>
      )}

      {/* Map buttons */}
      <div className="absolute right-2 top-2 flex flex-col gap-1.5">
        <MapButton
          label={book ? 'Show satellite' : 'Show drawn map'}
          onClick={() => {
            const n = book ? 'satellite' : 'book'
            setLayer(n)
            if (!draw) localStorage.setItem(LAYER_KEY, n)
          }}
        >
          <Layers className="size-5" />
        </MapButton>
        {green && !draw && (
          <MapButton label="Zoom to the green" onClick={greenView}>
            <Flag className="size-5" />
          </MapButton>
        )}
        {(player || onLocate) && (
          <MapButton label={player ? 'Show my position' : 'Find my position'} onClick={() => (player ? v && look({ ...v, center: player, zoom: Math.max(v.zoom, 18) }) : onLocate?.())}>
            <LocateFixed className="size-5" />
          </MapButton>
        )}
        <MapButton label="Zoom in" onClick={() => zoomBy(0.7)}>
          <Plus className="size-5" />
        </MapButton>
        <MapButton label="Zoom out" onClick={() => zoomBy(-0.7)}>
          <Minus className="size-5" />
        </MapButton>
        {moved && (
          <MapButton label="Whole hole" onClick={() => setMoved(false)}>
            <Crosshair className="size-5" />
          </MapButton>
        )}
      </div>

      {children}

      {noTiles && draw && !book && <p className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-950/85 px-3 py-1.5 text-xs font-semibold text-white">Photos need internet</p>}
      {noTiles && !book && !draw && (
        <button type="button" onClick={() => setLayer('book')} className="absolute left-1/2 top-14 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-950/85 px-3 py-1.5 text-xs font-semibold text-white">
          Photos are not loading. Use the drawn map
        </button>
      )}
      {book ? (
        <div className="pointer-events-none absolute bottom-0 right-0 max-w-[70%] truncate bg-black/45 px-1.5 text-[9px] leading-4 text-white/80">© OpenStreetMap contributors</div>
      ) : (
        <button
          type="button"
          onClick={() => setCredits(o => !o)}
          aria-expanded={credits}
          title="Map credits"
          className={cx('absolute bottom-0 right-0 px-1.5 text-left text-[10px] leading-4 text-white/90', credits ? 'left-0 bg-ink-950 py-1.5' : 'max-w-[70%] truncate bg-black/60')}
        >
          {CREDITS}
        </button>
      )}
    </div>
  )
}

const GOLD = '#f5c76b'
/** A shot leaves the line a little, so it reads as a flight and not as a path walked. Putts run straight. */
const bow = (p: Pt, q: Pt, putt: boolean): Pt => ({ x: (p.x + q.x) / 2 + (putt ? 0 : (p.y - q.y) * 0.16), y: (p.y + q.y) / 2 + (putt ? 0 : (q.x - p.x) * 0.16) })
const along = (p: Pt, c: Pt, q: Pt, t: number): Pt => ({ x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t * t * q.y })

const ORDER = { fairway: 0, water: 1, tee: 2, bunker: 3 }

/** The hole being drawn, with handles to drag, on top of the holes that are already there. */
function Drawing({ draw, drag, at, path }: { draw: MapDraw; drag: { i: number; p: LatLng } | null; at: (p: LatLng) => Pt; path: (ps: LatLng[], close?: boolean) => string }) {
  const points = draw.points.map((p, i) => (drag?.i === i ? drag.p : p))
  const tone = draw.shapeKind === 'water' ? '#8fd0ff' : draw.shapeKind === 'bunker' ? '#ffe9ad' : '#7ee2b8'
  return (
    <>
      {draw.greens.map((g, i) => <path key={`g${i}`} d={path(g, true)} fill="#7ee2b8" fillOpacity={0.12} stroke="#eafff5" strokeOpacity={0.7} strokeDasharray="4 3" />)}
      {draw.others.map(h => {
        const t = at(h.line![0])
        return (
          <g key={h.ref}>
            {h.green?.polygon && <path d={path(h.green.polygon, true)} fill="#7ee2b8" fillOpacity={0.14} stroke="#eafff5" strokeOpacity={0.6} />}
            <path d={path(h.line!)} fill="none" stroke="#0a0a0b" strokeOpacity={0.45} strokeWidth={4} strokeLinecap="round" />
            <path d={path(h.line!)} fill="none" stroke="#fff" strokeOpacity={0.75} strokeWidth={1.8} strokeLinecap="round" />
            <circle cx={at(h.line![h.line!.length - 1]).x} cy={at(h.line![h.line!.length - 1]).y} r={4} fill="#7ee2b8" stroke="#0a0a0b" />
            <circle cx={t.x} cy={t.y} r={10} fill="#0a0a0b" fillOpacity={0.8} stroke="#fff" strokeOpacity={0.6} />
            <text x={t.x} y={t.y + 4} fontSize={11} fontWeight={700} textAnchor="middle" fill="#fff">{h.ref}</text>
          </g>
        )
      })}
      {draw.marked && <path d={path(draw.marked, true)} fill={GOLD} fillOpacity={0.35} stroke={GOLD} strokeWidth={2.6} />}
      {points.length > 1 && (
        <>
          <path d={path(points)} fill="none" stroke="#0a0a0b" strokeOpacity={0.55} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
          <path d={path(points)} fill="none" stroke={GOLD} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {points.map((p, i) => {
        const c = at(p)
        const last = i === points.length - 1
        return (
          <g key={i} data-testid={i === 0 ? 'draw-tee' : last ? 'draw-green' : 'draw-bend'}>
            <circle cx={c.x} cy={c.y} r={17} fill="#fff" fillOpacity={0.16} stroke="#fff" strokeOpacity={0.7} strokeDasharray="3 3" />
            {last && points.length > 1 ? <FlagMark p={c} /> : i ? <circle cx={c.x} cy={c.y} r={draw.picked === i ? 9 : 6.5} fill={draw.picked === i ? '#fff' : GOLD} stroke="#0a0a0b" strokeWidth={2} /> : <TeeMark p={c} />}
          </g>
        )
      })}
      {draw.tee && <TeeMark p={at(draw.tee)} />}
      {draw.shape.length > 0 && (
        <>
          <path d={path(draw.shape, draw.shape.length > 2)} fill={draw.shape.length > 2 ? tone : 'none'} fillOpacity={0.3} stroke="#0a0a0b" strokeOpacity={0.5} strokeWidth={4.5} />
          <path d={path(draw.shape, draw.shape.length > 2)} fill="none" stroke={tone} strokeWidth={2.2} />
          {draw.shape.map((p, i) => <circle key={i} cx={at(p).x} cy={at(p).y} r={4.5} fill="#fff" stroke="#0a0a0b" strokeWidth={1.5} />)}
        </>
      )}
    </>
  )
}

const TeeMark = ({ p }: { p: Pt }) => (
  <g transform={`translate(${p.x},${p.y})`}>
    <circle r={11} fill={GOLD} stroke="#0a0a0b" strokeWidth={2} />
    <text y={4} fontSize={11.5} fontWeight={800} textAnchor="middle" fill="#0a0a0b">T</text>
  </g>
)

function FlagMark({ p, held }: { p: Pt; held?: boolean }) {
  return (
    <g transform={`translate(${p.x},${p.y})`}>
      {held && <circle cy={-12} r={18} fill="#fff" fillOpacity={0.16} stroke="#fff" strokeOpacity={0.7} strokeDasharray="3 3" />}
      <ellipse rx={3.5} ry={2} fill="#0a0a0b" fillOpacity={0.7} />
      <path d="M0,0V-24" stroke="#fff" strokeWidth={2} />
      <path d="M0,-24L14,-19L0,-14Z" fill="#ff5a4e" stroke="#fff" strokeWidth={0.8} />
    </g>
  )
}

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-11 place-items-center rounded-xl bg-ink-950/80 text-white backdrop-blur active:bg-ink-700">
      {children}
    </button>
  )
}
