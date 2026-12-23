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

/** Compass bearing in degrees (0 = north, 90 = east) from one point to another. */
export function bearing(from: LatLng, to: LatLng) {
  const p = project(from)(to)
  return ((Math.atan2(p.x, p.y) * 180) / Math.PI + 360) % 360
}

export const lineLength = (line?: LatLng[]) => (line && line.length > 1 ? line.slice(1).reduce((n, p, i) => n + distance(line[i], p), 0) : null)

/** Shortest distance in metres from a point to a line of points. */
export function distanceToLine(p: LatLng, line: LatLng[]) {
  if (line.length === 1) return distance(p, line[0])
  const pts = line.map(project(p))
  let best = Infinity
  for (let i = 1; i < pts.length; i++) best = Math.min(best, nearestOnSegment(pts[i - 1], pts[i]).d)
  return best
}

/** Nearest point of a segment to the origin, how far along it lies (0–1) and on which side the origin is. */
function nearestOnSegment(a: { x: number; y: number }, b: { x: number; y: number }) {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const len2 = ex * ex + ey * ey
  const t = len2 ? Math.max(0, Math.min(1, -(a.x * ex + a.y * ey) / len2)) : 0
  return { d: Math.hypot(a.x + t * ex, a.y + t * ey), t }
}

export interface Hazard {
  kind: 'bunker' | 'water'
  /** Straight-line distance to its nearest edge, in metres. */
  reach: number
  /** Straight-line distance to its far edge: what it takes to carry it. */
  carry: number
  side: 'left' | 'right' | 'across'
}

/**
 * Bunkers and water still ahead of the player, nearest first. Only real mapped outlines are used.
 * "Side" is seen from the player looking at the green.
 */
export function hazardsAhead(from: LatLng, green: LatLng | null, features: { kind: string; poly: LatLng[] }[] | undefined, line?: LatLng[]): Hazard[] {
  const target = green ?? line?.[line.length - 1]
  if (!target || !features) return []
  const pr = project(from)
  const g = pr(target)
  const len = Math.hypot(g.x, g.y)
  if (len < 5) return []
  const out: Hazard[] = []
  for (const f of features) {
    if ((f.kind !== 'bunker' && f.kind !== 'water') || f.poly.length < 3) continue
    const pts = f.poly.map(pr)
    let reach = Infinity
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) reach = Math.min(reach, nearestOnSegment(pts[j], pts[i]).d)
    if (pointInPolygon(from, f.poly)) reach = 0
    const carry = Math.max(...pts.map(p => Math.hypot(p.x, p.y)))
    // Ahead of the player (in front, not behind) and not past the green.
    const along = pts.map(p => (p.x * g.x + p.y * g.y) / len)
    if (Math.max(...along) < 5 || reach > len + 25) continue
    const off = pts.map(p => (p.x * g.y - p.y * g.x) / len) // + = right of the line to the green
    const min = Math.min(...off)
    const max = Math.max(...off)
    out.push({ kind: f.kind, reach, carry, side: min < -4 && max > 4 ? 'across' : min + max > 0 ? 'right' : 'left' })
  }
  return out.sort((a, b) => a.reach - b.reach)
}

/** What a point is lying in, when the course map shows it: null when it can't tell. */
export function lieAt(p: LatLng, green: GreenGeo | undefined, features: { kind: string; poly: LatLng[] }[] | undefined): 'G' | 'S' | 'F' | 'T' | null {
  if (green?.polygon && green.polygon.length >= 3 && pointInPolygon(p, green.polygon)) return 'G'
  for (const [kind, lie] of [['bunker', 'S'], ['tee', 'T'], ['fairway', 'F']] as const) if (features?.some(f => f.kind === kind && f.poly.length >= 3 && pointInPolygon(p, f.poly))) return lie
  return null
}

/** Index of the hole whose line is clearly closest to the player, or null when it isn't clear. */
export function nearestHole(p: LatLng, holes: { line?: LatLng[] }[], within = 35): number | null {
  const ds = holes.map((h, i) => ({ i, d: h.line && h.line.length > 1 ? distanceToLine(p, h.line) : Infinity })).sort((a, b) => a.d - b.d)
  if (!ds.length || ds[0].d > within) return null
  // Next to another fairway: stay quiet instead of guessing.
  if (ds[1] && ds[1].d - ds[0].d < 15) return null
  return ds[0].i
}
