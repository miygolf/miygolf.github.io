import type { LatLng } from './types'

/** Web Mercator view with rotation, so a hole can always play up the screen. */
export interface View {
  center: LatLng
  zoom: number
  /** Compass bearing that points up. */
  up: number
}
export interface Pt {
  x: number
  y: number
}

const rad = (d: number) => (d * Math.PI) / 180

/** Position in map pixels at a zoom level (256 px tiles). */
export function world(p: LatLng, zoom: number): Pt {
  const n = 256 * 2 ** zoom
  const s = Math.sin(rad(Math.max(-85, Math.min(85, p.lat))))
  return { x: ((p.lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n }
}
export function unworld(p: Pt, zoom: number): LatLng {
  const n = 256 * 2 ** zoom
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * p.y) / n))) * 180) / Math.PI, lng: (p.x / n) * 360 - 180 }
}

/** Turns a screen offset: `deg` clockwise. */
export function turn(p: Pt, deg: number): Pt {
  const c = Math.cos(rad(deg))
  const s = Math.sin(rad(deg))
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

export function toScreen(v: View, w: number, h: number) {
  const c = world(v.center, v.zoom)
  return (p: LatLng): Pt => {
    const q = world(p, v.zoom)
    const r = turn({ x: q.x - c.x, y: q.y - c.y }, -v.up)
    return { x: r.x + w / 2, y: r.y + h / 2 }
  }
}
export function fromScreen(v: View, w: number, h: number, p: Pt): LatLng {
  const c = world(v.center, v.zoom)
  const r = turn({ x: p.x - w / 2, y: p.y - h / 2 }, v.up)
  return unworld({ x: c.x + r.x, y: c.y + r.y }, v.zoom)
}

/** The view that shows all points with `up` pointing up, inside the given margins. */
export function fit(points: LatLng[], up: number, w: number, h: number, pad: { top: number; right: number; bottom: number; left: number }, maxZoom = 19): View {
  const Z = 20
  const pts = points.map(p => turn(world(p, Z), -up))
  const xs = pts.map(p => p.x)
  const ys = pts.map(p => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const iw = Math.max(40, w - pad.left - pad.right)
  const ih = Math.max(40, h - pad.top - pad.bottom)
  const scale = Math.min(iw / Math.max(1, maxX - minX), ih / Math.max(1, maxY - minY))
  const zoom = Math.min(maxZoom, Z + Math.log2(scale))
  const k = 2 ** (zoom - Z)
  // Centre of the free area, not of the whole screen.
  const cx = (minX + maxX) / 2 - (pad.left - pad.right) / 2 / k
  const cy = (minY + maxY) / 2 - (pad.top - pad.bottom) / 2 / k
  return { center: unworld(turn({ x: cx, y: cy }, up), Z), zoom, up }
}

/** Metres per screen pixel. */
export const metresPerPixel = (v: View) => (Math.cos(rad(v.center.lat)) * 2 * Math.PI * 6371008.8) / (256 * 2 ** v.zoom)

export interface Tile {
  key: string
  z: number
  x: number
  y: number
  left: number
  top: number
}
/** Tiles that cover the screen, placed relative to the view centre in tile pixels at level z. */
export function tilesFor(v: View, w: number, h: number, maxNative = 19): { z: number; scale: number; tiles: Tile[] } {
  const z = Math.max(1, Math.min(maxNative, Math.ceil(v.zoom - 0.35)))
  const scale = 2 ** (v.zoom - z)
  const c = world(v.center, z)
  const hw = w / 2 / scale
  const hh = h / 2 / scale
  const r = Math.hypot(hw, hh)
  const n = 2 ** z
  const tiles: Tile[] = []
  for (let ty = Math.floor((c.y - r) / 256); ty <= Math.floor((c.y + r) / 256); ty++)
    for (let tx = Math.floor((c.x - r) / 256); tx <= Math.floor((c.x + r) / 256); tx++) {
      if (ty < 0 || ty >= n) continue
      const left = tx * 256 - c.x
      const top = ty * 256 - c.y
      // Skip tiles that the turned screen never touches.
      const m = turn({ x: left + 128, y: top + 128 }, -v.up)
      if (Math.abs(m.x) > hw + 182 || Math.abs(m.y) > hh + 182) continue
      tiles.push({ key: `${z}/${tx}/${ty}`, z, x: ((tx % n) + n) % n, y: ty, left, top })
    }
  return { z, scale, tiles }
}
