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
  /** Metres along the line of play to where it starts. */
  reach: number
  /** Metres along the line of play to be past it. Null when it runs on beyond the green. */
  carry: number | null
  /** 'across' = the line of play itself crosses it. */
  side: 'left' | 'right' | 'across'
}

/**
 * Bunkers and water still ahead of the player, nearest first. Only real mapped outlines are used.
 * Everything is measured along the line of play: from the player, round the bends of the hole that
 * are still ahead, to the green. "Side" is seen from the player looking that way.
 */
export function hazardsAhead(from: LatLng, green: LatLng | null, features: { kind: string; poly: LatLng[] }[] | undefined, line?: LatLng[]): Hazard[] {
  const target = green ?? line?.[line.length - 1]
  if (!target || !features) return []
  const pr = project(from)
  const g = pr(target)
  if (Math.hypot(g.x, g.y) < 5) return []
  // Bends of the hole the player has not reached yet: closer to the green than the player, and not at their feet.
  const bends = (line ?? [])
    .slice(1, -1)
    .map(pr)
    .filter(p => Math.hypot(p.x, p.y) > 30 && Math.hypot(p.x - g.x, p.y - g.y) < Math.hypot(g.x, g.y) - 15 && p.x * g.x + p.y * g.y > 0)
  const pts = [{ x: 0, y: 0 }, ...bends, g]
  const legs: { a: { x: number; y: number }; ux: number; uy: number; len: number; start: number }[] = []
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x
    const dy = pts[i].y - pts[i - 1].y
    const len = Math.hypot(dx, dy)
    if (len < 1) continue
    legs.push({ a: pts[i - 1], ux: dx / len, uy: dy / len, len, start: total })
    total += len
  }
  /** Where a point is along the line of play, and how far off it (+ = right). Negative = behind the player. */
  const place = (p: { x: number; y: number }) => {
    let best = { along: 0, off: 0, d: Infinity }
    legs.forEach((l, i) => {
      const t = (p.x - l.a.x) * l.ux + (p.y - l.a.y) * l.uy
      const off = (p.x - l.a.x) * l.uy - (p.y - l.a.y) * l.ux
      const over = t < 0 && i > 0 ? -t : t > l.len && i < legs.length - 1 ? t - l.len : 0
      const d = Math.hypot(off, over)
      if (d < best.d) best = { along: l.start + t, off, d }
    })
    return best
  }
  const out: Hazard[] = []
  for (const f of features) {
    if ((f.kind !== 'bunker' && f.kind !== 'water') || f.poly.length < 3) continue
    const poly = f.poly.map(pr)
    // Where the line of play crosses the outline.
    const cross: number[] = []
    for (const l of legs)
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const side = (p: { x: number; y: number }) => (p.x - l.a.x) * l.uy - (p.y - l.a.y) * l.ux
        const s1 = side(poly[j])
        const s2 = side(poly[i])
        if (s1 > 0 === s2 > 0) continue
        const k = s1 / (s1 - s2)
        const t = (poly[j].x + k * (poly[i].x - poly[j].x) - l.a.x) * l.ux + (poly[j].y + k * (poly[i].y - poly[j].y) - l.a.y) * l.uy
        if (t >= 0 && t <= l.len) cross.push(l.start + t)
      }
    const inside = pointInPolygon(from, f.poly)
    const ends = pointInPolygon(target, f.poly)
    // A corner that only just touches the line is beside it, not across it.
    if (inside || ends || (cross.length && Math.max(...cross) - Math.min(...cross) >= 4)) {
      out.push({ kind: f.kind, reach: inside || !cross.length ? 0 : Math.min(...cross), carry: ends || !cross.length ? null : Math.max(...cross), side: 'across' })
      continue
    }
    const at = poly.map(place)
    const near = Math.min(...at.map(p => p.along))
    const far = Math.max(...at.map(p => p.along))
    if (far < 5 || near > total + 25) continue
    const closest = at.reduce((a, b) => (b.d < a.d ? b : a))
    out.push({ kind: f.kind, reach: Math.max(0, near), carry: far > total ? null : far, side: closest.off > 0 ? 'right' : 'left' })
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
