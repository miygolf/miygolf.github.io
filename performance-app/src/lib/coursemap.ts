import { centroid, distance, greenCenter, pointInPolygon } from './geo'
import { featuresFor } from './osm'
import { same } from './same'
import type { Course, CourseHole, FeatureKind, HoleFeature, LatLng } from './types'

/**
 * Drawing a course by hand on the satellite photo, for courses OpenStreetMap has no holes for, or has wrong.
 * What is drawn is marked as the player's own, so a map update never replaces it.
 */

const r6 = (p: LatLng): LatLng => ({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 })
const key = (f: HoleFeature) => JSON.stringify([f.kind, f.poly])

export const holeIn = (c: Course, loop: string, ref: number) => c.loops.find(l => l.name === loop)?.holes.find(h => h.ref === ref)
const change = (c: Course, loop: string, ref: number, fn: (h: CourseHole) => CourseHole): Course => ({ ...c, loops: c.loops.map(l => (l.name !== loop ? l : { ...l, holes: l.holes.map(h => (h.ref === ref ? fn(h) : h)) })) })

/** Every shape the course has, on whichever hole. */
const pool = (c: Course) => [...new Map([...(c.spare?.features ?? []), ...c.loops.flatMap(l => l.holes.flatMap(h => h.features ?? []))].map(f => [key(f), f])).values()]

/** Gives a hole its new line, and the bunkers and water along it. */
function lined(c: Course, loop: string, ref: number, line: LatLng[]): Course {
  const all = pool(c)
  return change(c, loop, ref, h => {
    const near = featuresFor(line, all)
    // What the player drew on this hole stays with it, however the line runs.
    const features = [...near, ...(h.features ?? []).filter(f => f.own && !near.some(n => key(n) === key(f)))]
    return { ...h, line, features: features.length ? features : undefined, own: { ...h.own, line: true } }
  })
}

/** The green outlines the map has, wherever they are on the course. */
const outlines = (c: Course) => [...(c.spare?.greens ?? []), ...c.loops.flatMap(l => l.holes.flatMap(h => (h.green?.polygon ? [h.green.polygon] : [])))]

/**
 * The green, tapped in the middle. A tap inside an outline the map already has takes the whole outline.
 * `tee` is where the hole starts when it has no line yet.
 */
export function setGreen(c: Course, loop: string, ref: number, p: LatLng, tee?: LatLng | null): Course {
  const poly = outlines(c).find(g => pointInPolygon(p, g))
  const mid = r6(poly ? centroid(poly) : p)
  const line = holeIn(c, loop, ref)?.line
  const from = tee ?? line?.[0]
  const next = change(c, loop, ref, h => ({ ...h, green: poly ? { polygon: poly } : { middle: mid }, own: { ...h.own, green: true } }))
  return from ? lined(next, loop, ref, [r6(from), ...(line ?? []).slice(1, -1), mid]) : next
}

/** The tee, on a hole whose green is known. */
export function setTee(c: Course, loop: string, ref: number, p: LatLng): Course {
  const h = holeIn(c, loop, ref)
  const end = greenCenter(h?.green) ?? h?.line?.[h.line.length - 1]
  return end ? lined(c, loop, ref, [r6(p), ...(h?.line ?? []).slice(1, -1), r6(end)]) : c
}

/** A corner in the hole, put into the part of the line it is closest to. */
export function addBend(c: Course, loop: string, ref: number, p: LatLng): Course {
  const line = holeIn(c, loop, ref)?.line
  if (!line || line.length < 2) return c
  // The detour each place would cost: the smallest one is where the corner belongs.
  const cost = line.slice(1).map((b, i) => distance(line[i], p) + distance(p, b) - distance(line[i], b))
  const at = cost.indexOf(Math.min(...cost)) + 1
  return lined(c, loop, ref, [...line.slice(0, at), r6(p), ...line.slice(at)])
}

/** Moves the tee, a corner or the green (the last point) of the line. The green takes its outline along. */
export function movePoint(c: Course, loop: string, ref: number, i: number, p: LatLng): Course {
  const h = holeIn(c, loop, ref)
  const line = h?.line
  if (!h || !line?.[i]) return c
  if (i < line.length - 1) return lined(c, loop, ref, line.map((x, k) => (k === i ? r6(p) : x)))
  const was = greenCenter(h.green) ?? line[i]
  const polygon = h.green?.polygon?.map(x => r6({ lat: x.lat + p.lat - was.lat, lng: x.lng + p.lng - was.lng }))
  const next = change(c, loop, ref, x => ({ ...x, green: polygon ? { polygon } : { middle: r6(p) }, own: { ...x.own, green: true } }))
  return lined(next, loop, ref, [...line.slice(0, -1), r6(polygon ? centroid(polygon) : p)])
}

/** Takes a corner out of the line. The tee and the green can only be moved. */
export function removeBend(c: Course, loop: string, ref: number, i: number): Course {
  const line = holeIn(c, loop, ref)?.line
  return line && i > 0 && i < line.length - 1 ? lined(c, loop, ref, line.filter((_, k) => k !== i)) : c
}

/** The edge of the green, for front and back distances from every side. */
export function outlineGreen(c: Course, loop: string, ref: number, pts: LatLng[]): Course {
  if (pts.length < 3) return c
  const polygon = pts.map(r6)
  const next = change(c, loop, ref, h => ({ ...h, green: { polygon }, own: { ...h.own, green: true } }))
  const line = holeIn(c, loop, ref)?.line
  return line && line.length > 1 ? lined(next, loop, ref, [...line.slice(0, -1), r6(centroid(polygon))]) : next
}

/** A bunker or water, for this hole and every other one it lies beside. */
export function addShape(c: Course, loop: string, ref: number, kind: FeatureKind, pts: LatLng[]): Course {
  if (pts.length < 3) return c
  const f: HoleFeature = { kind, poly: pts.map(r6), own: true }
  return { ...c, loops: c.loops.map(l => ({ ...l, holes: l.holes.map(h => ((l.name === loop && h.ref === ref) || (h.line && h.line.length > 1 && featuresFor(h.line, [f]).length) ? { ...h, features: [...(h.features ?? []), f] } : h)) })) }
}
/** Takes a drawn shape off every hole that has it. */
export function removeShape(c: Course, f: HoleFeature): Course {
  const id = key(f)
  return { ...c, loops: c.loops.map(l => ({ ...l, holes: l.holes.map(h => (h.features?.some(x => key(x) === id) ? { ...h, features: h.features.length > 1 ? h.features.filter(x => key(x) !== id) : undefined } : h)) })) }
}
/** The drawn bunker or water under the finger. */
export const shapeAt = (h: CourseHole | undefined, p: LatLng) => h?.features?.find(f => f.own && pointInPolygon(p, f.poly))

/** Takes the hole off the map, to draw it again. Its par and stroke index stay. */
export const clearHole = (c: Course, loop: string, ref: number): Course => change(c, loop, ref, h => ({ ref: h.ref, par: h.par, ...(h.handicap ? { handicap: h.handicap } : {}) }))

/** Takes one change back, leaving alone what came in from elsewhere since. */
export const takeBack = (now: Course, before: Course, after: Course): Course => ({
  ...now,
  loops: now.loops.map(l => ({
    ...l,
    holes: l.holes.map(h => {
      const was = holeIn(before, l.name, h.ref)
      return was && !same(was, holeIn(after, l.name, h.ref)) ? was : h
    }),
  })),
})

/** The next hole that still has to be drawn, looking on from this one. Null when all are on the map. */
export function nextToDraw(c: Course, loop: string, ref: number): { loop: string; ref: number } | null {
  const all = c.loops.flatMap(l => l.holes.map(h => ({ loop: l.name, ref: h.ref, done: !!h.line && h.line.length > 1 && !!greenCenter(h.green) })))
  const at = all.findIndex(h => h.loop === loop && h.ref === ref)
  for (let k = 1; k <= all.length; k++) {
    const h = all[(at + k) % all.length]
    if (h && !h.done) return { loop: h.loop, ref: h.ref }
  }
  return null
}

/** Says when a tap makes no golf hole, so a slip is noticed at once. Metres. */
export function oddLength(line: LatLng[] | undefined): 'short' | 'long' | null {
  if (!line || line.length < 2) return null
  const m = line.slice(1).reduce((n, p, i) => n + distance(line[i], p), 0)
  return m < 40 ? 'short' : m > 650 ? 'long' : null
}

