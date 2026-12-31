import { uid } from './db'
import { centroid, distance, distanceToLine, hasGreen, pointInPolygon } from './geo'
import type { Course, CourseHole, CourseLoop, FeatureKind, HoleFeature, LatLng } from './types'

/**
 * Real course data from OpenStreetMap (© OpenStreetMap contributors, ODbL).
 * Holes, pars and green outlines are only as complete as the mapping for
 * that course; anything missing is left empty, never filled in.
 */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']

interface OsmEl {
  type: 'node' | 'way' | 'relation'
  id: number
  tags?: Record<string, string>
  center?: { lat: number; lon: number }
  lat?: number
  lon?: number
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number }
  geometry?: { lat: number; lon: number }[]
}

const BUSY = 'The course map service is busy right now. Please try again in a minute.'

async function overpass(query: string, signal?: AbortSignal): Promise<OsmEl[]> {
  // Public servers are sometimes busy: try each one, then all of them once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal })
        if (!res.ok) continue
        const text = await res.text()
        if (!text.trimStart().startsWith('{')) continue // busy servers answer with an XML/HTML error page
        const json = JSON.parse(text) as { elements?: OsmEl[]; remark?: string }
        if (!json.elements || (json.remark && /error|timeout|too busy/i.test(json.remark) && !json.elements.length)) continue
        return json.elements
      } catch (e) {
        if (signal?.aborted) throw e
      }
    }
    if (attempt === 0) await new Promise(r => setTimeout(r, 2000))
  }
  throw new Error(navigator.onLine ? BUSY : 'You are offline. Finding courses needs internet.')
}

export interface CourseResult {
  type: 'way' | 'relation'
  id: number
  name: string
  center: LatLng
  distance?: number
}

export async function coursesNear(p: LatLng, radiusKm = 25, signal?: AbortSignal): Promise<CourseResult[]> {
  const r = Math.round(radiusKm * 1000)
  const els = await overpass(`[out:json][timeout:25];(way["leisure"="golf_course"](around:${r},${p.lat},${p.lng});relation["leisure"="golf_course"](around:${r},${p.lat},${p.lng}););out tags center;`, signal)
  return els
    .filter(e => e.center && (e.type === 'way' || e.type === 'relation'))
    .map(e => {
      const center = { lat: e.center!.lat, lng: e.center!.lon }
      return { type: e.type as 'way' | 'relation', id: e.id, name: e.tags?.name || e.tags?.['name:en'] || 'Unnamed golf course', center, distance: distance(p, center) }
    })
    .sort((a, b) => a.distance! - b.distance!)
}

/** Finds golf courses by name (OpenStreetMap Nominatim search). */
export async function coursesByName(q: string, signal?: AbortSignal): Promise<CourseResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=15&q=${encodeURIComponent(q + ' golf')}`
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(BUSY)
  const rows = (await res.json()) as { osm_type: string; osm_id: number; category: string; type: string; name: string; display_name: string; lat: string; lon: string }[]
  return rows
    .filter(r => r.type === 'golf_course' && (r.osm_type === 'way' || r.osm_type === 'relation'))
    .map(r => ({ type: r.osm_type as 'way' | 'relation', id: r.osm_id, name: r.name || r.display_name.split(',')[0], center: { lat: +r.lat, lng: +r.lon } }))
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6 // about 10 cm: plenty, and keeps the saved course small
const ll = (g: { lat: number; lon: number }): LatLng => ({ lat: r6(g.lat), lng: r6(g.lon) })

/** Courses saved before this number have no bunkers, water, fairways or tees yet. */
export const COURSE_DETAIL = 2

const kindOf = (t: Record<string, string> | undefined): FeatureKind | null =>
  t?.golf === 'bunker' ? 'bunker' : t?.golf === 'fairway' ? 'fairway' : t?.golf === 'tee' ? 'tee' : t?.golf === 'water_hazard' || t?.golf === 'lateral_water_hazard' || t?.natural === 'water' ? 'water' : null

/** How close to the hole's line something must be to belong to the hole (metres). */
const NEAR: Record<FeatureKind, number> = { bunker: 45, water: 50, fairway: 12, tee: 25 }

/** The shapes that belong to a hole: those its line runs through or passes close by. */
export function featuresFor(line: LatLng[], all: HoleFeature[]): HoleFeature[] {
  const green = line[line.length - 1]
  return all.filter(f => {
    if (f.kind === 'tee' && distance(centroid(f.poly), green) < 60) return false // next hole's tee, beside this green
    if (line.some((p, i) => i < line.length - (f.kind === 'tee' ? 1 : 0) && pointInPolygon(p, f.poly))) return true
    return f.poly.some(p => distanceToLine(p, line) <= NEAR[f.kind])
  })
}

/**
 * Clubs with more than one course are sometimes mapped without course names, so hole numbers repeat.
 * Holes are then followed from green to next tee to tell the courses apart, instead of mixing them.
 * The same hole drawn twice (its lines end on the same green) is kept once.
 */
function splitLoop(name: string, holes: CourseHole[]): [string, CourseHole[]][] {
  const byRef = new Map<number, CourseHole[]>()
  for (const h of holes) {
    const same = byRef.get(h.ref) ?? []
    const end = h.line![h.line!.length - 1]
    if (!same.some(x => distance(x.line![x.line!.length - 1], end) < 40)) byRef.set(h.ref, [...same, h])
  }
  const refs = [...byRef.keys()].sort((a, b) => a - b)
  // One or two repeated numbers are a slip in the map, not a second course.
  if (refs.filter(r => byRef.get(r)!.length > 1).length < 6) return [[name, refs.map(r => byRef.get(r)![0])]]
  const courses: CourseHole[][] = []
  for (const ref of refs) {
    const left = byRef.get(ref)!.slice()
    const links = courses
      .flatMap((c, i) => left.map(h => ({ i, h, d: distance(c[c.length - 1].line!.at(-1)!, h.line![0]) })))
      .sort((a, b) => a.d - b.d)
    const taken = new Set<number>()
    for (const { i, h } of links) {
      if (taken.has(i) || !left.includes(h)) continue
      courses[i].push(h)
      taken.add(i)
      left.splice(left.indexOf(h), 1)
    }
    for (const h of left) courses.push([h])
  }
  return courses.map((c, i) => [`${name === 'Main' ? 'Course' : name} ${String.fromCharCode(65 + i)}`, c])
}

/** Builds a course from its OpenStreetMap holes and greens. */
export function buildCourse(course: OsmEl, features: OsmEl[]): Course {
  const greens = features
    .filter(e => e.tags?.golf === 'green' && e.geometry && e.geometry.length >= 3)
    .map(e => {
      const polygon = e.geometry!.map(ll)
      return { polygon, center: centroid(polygon) }
    })
  const shapes: HoleFeature[] = features.flatMap(e => {
    const kind = kindOf(e.tags)
    return kind && e.geometry && e.geometry.length >= 3 ? [{ kind, poly: e.geometry.map(ll) }] : []
  })
  // Skip holes of a neighbouring course that fall inside our search box.
  const b = course.bounds
  const pad = 0.0005
  const inCourse = (p: { lat: number; lon: number }) => !b || (p.lat >= b.minlat - pad && p.lat <= b.maxlat + pad && p.lon >= b.minlon - pad && p.lon <= b.maxlon + pad)
  const holes = features.filter(e => e.tags?.golf === 'hole' && e.geometry && e.geometry.length >= 2 && inCourse(e.geometry[0]) && inCourse(e.geometry[e.geometry.length - 1]))

  const found: { loop: string; hole: CourseHole }[] = []
  for (const h of holes) {
    const ref = parseInt(h.tags?.ref ?? '', 10)
    if (!Number.isFinite(ref) || ref < 1 || ref > 27) continue
    const parRaw = parseInt(h.tags?.par ?? '', 10)
    const line = h.geometry!.map(ll)
    const end = line[line.length - 1]
    // The hole's line ends on its green: pick the green it ends in, or the closest one within 40 m.
    let green = greens.find(g => pointInPolygon(end, g.polygon))
    if (!green) {
      const near = greens.map(g => ({ g, d: distance(end, g.center) })).sort((a, b) => a.d - b.d)[0]
      if (near && near.d <= 40) green = near.g
    }
    const hcp = parseInt(h.tags?.handicap ?? '', 10)
    const near = featuresFor(line, shapes)
    const loop = h.tags?.['golf:course:name']?.trim() || 'Main'
    const hole: CourseHole = {
      ref,
      par: parRaw >= 3 && parRaw <= 6 ? parRaw : 0,
      ...(Number.isFinite(hcp) ? { handicap: hcp } : {}),
      line,
      ...(green ? { green: { polygon: green.polygon } } : {}),
      ...(near.length ? { features: near } : {}),
    }
    found.push({ loop, hole })
  }
  const byLoop = new Map<string, CourseHole[]>()
  for (const name of new Set(found.map(f => f.loop))) for (const [n, hs] of splitLoop(name, found.filter(f => f.loop === name).map(f => f.hole))) byLoop.set(n, hs)
  const loops: CourseLoop[] = [...byLoop.entries()]
    .map(([name, hs]) => ({ name, holes: hs.sort((a, b) => a.ref - b.ref) }))
    .sort((a, b) => (a.name === 'Main' ? -1 : b.name === 'Main' ? 1 : a.name.localeCompare(b.name)))

  const c = course.center ?? (course.bounds ? { lat: (course.bounds.minlat + course.bounds.maxlat) / 2, lon: (course.bounds.minlon + course.bounds.maxlon) / 2 } : undefined)
  return {
    id: uid(),
    name: course.tags?.name || 'Golf course',
    source: 'osm',
    osm: { type: course.type as 'way' | 'relation', id: course.id },
    ...(c ? { center: ll(c) } : {}),
    loops,
    // No holes on the map, but perhaps its greens or water: kept for when the player draws the holes.
    ...(!loops.length && (greens.length || shapes.length) ? { spare: { greens: greens.map(g => g.polygon), features: shapes } } : {}),
    detail: COURSE_DETAIL,
    updatedAt: new Date().toISOString(),
  }
}

/** Downloads one course's holes and greens. */
export async function loadOsmCourse(ref: { type: 'way' | 'relation'; id: number }, signal?: AbortSignal): Promise<Course> {
  const [course] = await overpass(`[out:json][timeout:25];${ref.type}(${ref.id});out tags bb;`, signal)
  if (!course?.bounds) throw new Error('That course could not be found on the map.')
  // A little margin: tees and greens are sometimes mapped just outside the course outline.
  const m = 0.002
  const b = course.bounds
  const bbox = `${b.minlat - m},${b.minlon - m},${b.maxlat + m},${b.maxlon + m}`
  const features = await overpass(`[out:json][timeout:25];(way["golf"~"^(hole|green|bunker|fairway|tee|water_hazard|lateral_water_hazard)$"](${bbox});way["natural"="water"](${bbox}););out tags geom;`, signal)
  return buildCourse(course, features)
}

/**
 * Which hole set of the fresh map a saved one is: the one with the same name, else the one whose holes end on the same
 * greens (a club that got its course names since), else, for holes that were only numbered here, the only one there is.
 */
function twin(l: CourseLoop, c: Course, fresh: Course): CourseLoop | undefined {
  const named = fresh.loops.find(x => x.name === l.name)
  if (named) return named
  const free = fresh.loops.filter(x => !c.loops.some(y => y.name === x.name))
  const lines = l.holes.filter(h => h.line)
  const ends = (h: CourseHole) => h.line![h.line!.length - 1]
  if (lines.length) return free.find(x => lines.filter(h => x.holes.some(n => n.ref === h.ref && n.line && distance(ends(n), ends(h)) < 60)).length * 2 > lines.length)
  return free.length === 1 && fresh.loops.length === 1 && c.loops.length === 1 ? free[0] : undefined
}

/**
 * Puts a freshly downloaded map into the saved course: the new map shapes come in, while everything the player set
 * (own green points, pars, stroke indexes, tees) or drew stays as it is. A hole set keeps the name it has here,
 * because the rounds played on it are kept under that name.
 */
export function mergeCourse(c: Course, fresh: Course): Course {
  const used = new Set<CourseLoop>()
  const loops = c.loops.length
    ? c.loops.map(l => {
        const f = twin(l, c, fresh)
        if (!f || used.has(f)) return l
        used.add(f)
        const holes = l.holes.map(h => {
          const n = f.holes.find(x => x.ref === h.ref)
          if (!n) return h
          const points = h.green && (h.green.front || h.green.middle || h.green.back) ? { front: h.green.front, middle: h.green.middle, back: h.green.back } : null
          const poly = n.green?.polygon ?? h.green?.polygon
          const green = h.own?.green ? h.green : poly || points ? { ...(points ?? {}), ...(poly ? { polygon: poly } : {}) } : undefined
          const drawn = (h.features ?? []).filter(x => x.own)
          const features = [...(n.features ?? []), ...drawn]
          return { ...h, par: h.par || n.par, handicap: h.handicap ?? n.handicap, line: h.own?.line ? h.line : (n.line ?? h.line), green, features: features.length ? features : undefined }
        })
        return { ...l, holes: [...holes, ...f.holes.filter(x => !l.holes.some(h => h.ref === x.ref))].sort((a, b) => a.ref - b.ref) }
      })
    : fresh.loops
  const { spare: _, ...rest } = c
  return { ...rest, loops: [...loops, ...(c.loops.length ? fresh.loops.filter(f => !used.has(f)) : [])], ...(fresh.spare ? { spare: fresh.spare } : {}), detail: COURSE_DETAIL }
}

/** What a map update brings, in words. Null when there is nothing the player would notice. */
export function mapNews(before: Course, after: Course): string | null {
  const count = (c: Course) => {
    const holes = c.loops.flatMap(l => l.holes)
    const shapes = (kind: FeatureKind) => new Set([...holes.flatMap(h => h.features ?? []), ...(c.spare?.features ?? [])].filter(f => f.kind === kind).map(f => JSON.stringify(f.poly))).size
    return { hole: holes.filter(h => h.line).length, green: holes.filter(h => h.green).length + (c.spare?.greens.length ?? 0), bunker: shapes('bunker'), 'water hazard': shapes('water') }
  }
  const a = count(before)
  const b = count(after)
  const more = (Object.keys(b) as (keyof typeof b)[]).filter(k => b[k] > a[k]).map(k => `${b[k] - a[k]} ${k}${b[k] - a[k] === 1 ? '' : 's'}`)
  return more.length ? (more.length > 1 ? `${more.slice(0, -1).join(', ')} and ${more[more.length - 1]}` : more[0]) : null
}

export const courseHoleCount = (c: Course) => c.loops.reduce((s, l) => s + l.holes.length, 0)
export const mappedGreens = (c: Course) => c.loops.reduce((s, l) => s + l.holes.filter(h => h.green).length, 0)
/** Holes that are on the map from tee to green. */
export const drawnHoles = (c: Course) => c.loops.reduce((s, l) => s + l.holes.filter(h => h.line && h.line.length > 1 && hasGreen(h.green)).length, 0)
