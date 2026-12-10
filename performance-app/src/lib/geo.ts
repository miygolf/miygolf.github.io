import type { GreenGeo, LatLng } from './types'

const R = 6371008.8 // mean Earth radius, metres

/** Straight-line distance in metres between two GPS points. */
export function distance(a: LatLng, b: LatLng) {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Flat x/y in metres around an origin — accurate enough over a golf hole. */
function project(origin: LatLng) {
  const kx = (Math.PI / 180) * R * Math.cos((origin.lat * Math.PI) / 180)
  const ky = (Math.PI / 180) * R
  return (p: LatLng) => ({ x: (p.lng - origin.lng) * kx, y: (p.lat - origin.lat) * ky })
}

/** Area centroid of a polygon (falls back to the vertex average for tiny shapes). */
export function centroid(poly: LatLng[]): LatLng {
  const o = poly[0]
  const pr = project(o)
  const pts = poly.map(pr)
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y
    a += f
    cx += (pts[j].x + pts[i].x) * f
    cy += (pts[j].y + pts[i].y) * f
  }
  if (Math.abs(a) < 1e-6) {
    return { lat: poly.reduce((s, p) => s + p.lat, 0) / poly.length, lng: poly.reduce((s, p) => s + p.lng, 0) / poly.length }
  }
  cx /= 3 * a
  cy /= 3 * a
  const kx = (Math.PI / 180) * R * Math.cos((o.lat * Math.PI) / 180)
  const ky = (Math.PI / 180) * R
  return { lat: o.lat + cy / ky, lng: o.lng + cx / kx }
}

export function pointInPolygon(p: LatLng, poly: LatLng[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside
  }
  return inside
}

export interface GreenDistances {
  front: number | null
  middle: number | null
  back: number | null
}

/**
 * Front / middle / back of the green from where the player stands.
 * With a green outline, front and back are where the line from the player
 * through the middle of the green enters and leaves the outline.
 * Returns nulls for anything the green data can't support — never a guess.
 */
export function greenDistances(player: LatLng, green: GreenGeo | undefined): GreenDistances {
  const none = { front: null, middle: null, back: null }
  if (!green) return none
  const mid = green.middle ?? (green.polygon && green.polygon.length >= 3 ? centroid(green.polygon) : undefined)
  const out: GreenDistances = {
    front: green.front ? distance(player, green.front) : null,
    middle: mid ? distance(player, mid) : null,
    back: green.back ? distance(player, green.back) : null,
  }
  const poly = green.polygon
  if (poly && poly.length >= 3 && mid && (out.front == null || out.back == null)) {
    const pr = project(player)
    const c = pr(mid)
    const len = Math.hypot(c.x, c.y)
    if (len > 0.5) {
      const d = { x: c.x / len, y: c.y / len }
      const pts = poly.map(pr)
      const ts: number[] = []
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[j]
        const b = pts[i]
        const e = { x: b.x - a.x, y: b.y - a.y }
        const den = d.x * e.y - d.y * e.x
        if (Math.abs(den) < 1e-9) continue
        const t = (a.x * e.y - a.y * e.x) / den // along the player's line
        const u = (a.x * d.y - a.y * d.x) / den // along the edge
        if (u >= 0 && u <= 1 && t >= 0) ts.push(t)
      }
      if (ts.length) {
        if (out.front == null) out.front = pointInPolygon(player, poly) ? 0 : Math.min(...ts)
        if (out.back == null) out.back = Math.max(...ts)
      }
    }
  }
  return out
}

/** Middle of the green, if the data has one. */
export function greenCenter(green: GreenGeo | undefined): LatLng | null {
  if (!green) return null
  if (green.middle) return green.middle
  if (green.polygon && green.polygon.length >= 3) return centroid(green.polygon)
  return null
}

export const hasGreen = (g: GreenGeo | undefined) => !!greenCenter(g)
