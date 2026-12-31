import { db, getMeta, putCourse, setMeta } from './db'
import { twin } from './osm'
import { changeMap } from './rounds'
import { same } from './same'
import { supabase } from './supabase'
import type { Course, CourseHole, CourseLoop, HoleFeature } from './types'

/**
 * A coach shares the map of a course, and the app of every approved student takes it in by itself (013_shared_maps.sql).
 * Later changes of the coach follow. What the student drew or set is never replaced.
 */

/** What is sent: the map and nothing else. No tees, no rounds, no sync marks. */
export type SharedMap = Pick<Course, 'name' | 'osm' | 'center' | 'loops'>
export const mapOf = (c: Course): SharedMap => ({
  name: c.name,
  ...(c.osm ? { osm: c.osm } : {}),
  ...(c.center ? { center: c.center } : {}),
  loops: c.loops.filter(l => l.holes.length),
})

/** The same text for the same content: the cloud gives the fields back in another order. */
const text = (x: unknown): string =>
  Array.isArray(x) ? `[${x.map(text).join()}]` : x && typeof x === 'object' ? `{${Object.entries(x).filter(([, v]) => v != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}:${text(v)}`).join()}}` : JSON.stringify(x ?? null)
/** A short mark for some content (cyrb53). */
export function mark(x: unknown): string {
  const s = text(x)
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

type Seen = NonNullable<Course['coach']>[string]['seen'][string]
const seenOf = (h: CourseHole): Seen => ({ par: mark(h.par || null), handicap: mark(h.handicap), line: mark(h.line), green: mark(h.green), features: (h.features ?? []).map(mark) })

/**
 * One part of a hole. `was` is the mark of what the coach had last time: when the student still has that, the coach's
 * new one takes its place. Anything else the student has came from the map or from the student.
 */
function part<T>(mine: T | undefined, coach: T | undefined, was: string | undefined, drewIt: boolean, coachDrew: boolean): T | undefined {
  if (was === mark(coach)) return mine // nothing new from the coach
  if (mine == null || mark(mine) === was) return coach
  return coachDrew && !drewIt && coach != null ? coach : mine
}

function takeHole(h: CourseHole, c: CourseHole, was: Seen | undefined): CourseHole {
  const set = (x: CourseHole) => !!(x.own?.green || x.green?.front || x.green?.middle || x.green?.back)
  const par = part(h.par || undefined, c.par || undefined, was?.par, true, false) ?? 0
  const handicap = part(h.handicap, c.handicap, was?.handicap, true, false)
  const line = part(h.line, c.line, was?.line, !!h.own?.line || !!h.own?.green, !!c.own?.line)
  const green = part(h.green, c.green, was?.green, set(h) || !!h.own?.line, set(c))
  const own = { line: line === h.line ? h.own?.line : c.own?.line, green: green === h.green ? h.own?.green : c.own?.green }
  // Shapes: the coach's come and go with the coach. One the student took off stays off.
  const before = new Set(was?.features)
  const [mine, theirs] = [h.features ?? [], c.features ?? []].map(l => l.map(f => ({ f, m: mark(f) })))
  const fromMap = mine.some(x => !x.f.own && !before.has(x.m))
  const features: HoleFeature[] = [
    ...mine.filter(x => !before.has(x.m) || theirs.some(t => t.m === x.m)),
    ...theirs.filter(t => !before.has(t.m) && !mine.some(x => x.m === t.m) && (t.f.own || !fromMap)),
  ].map(x => x.f)
  const { par: _p, handicap: _h, line: _l, green: _g, features: _f, own: _o, ...rest } = h
  return {
    ...rest,
    par,
    ...(handicap ? { handicap } : {}),
    ...(line ? { line } : {}),
    ...(green ? { green } : {}),
    ...(features.length ? { features } : {}),
    ...(own.line || own.green ? { own: { ...(own.line ? { line: true } : {}), ...(own.green ? { green: true } : {}) } } : {}),
  }
}

export interface From {
  id: string
  at: string
  by: string
}

/** The student's course with the coach's map in it. A hole set keeps the name it has here, because the rounds use it. */
export function takeMap(c: Course, m: SharedMap, from: From): Course {
  const was = c.coach?.[from.id]?.seen ?? {}
  const seen: Record<string, Seen> = {}
  const shared = { ...c, loops: m.loops }
  const used = new Set<CourseLoop>()
  const take = (mine: CourseHole[], l: CourseLoop) => {
    for (const h of l.holes) seen[`${l.name}#${h.ref}`] = seenOf(h)
    const holes = mine.map(h => {
      const t = l.holes.find(x => x.ref === h.ref)
      return t ? takeHole(h, t, was[`${l.name}#${h.ref}`]) : h
    })
    return [...holes, ...l.holes.filter(x => !mine.some(h => h.ref === x.ref))].sort((a, b) => a.ref - b.ref)
  }
  const loops = c.loops.map(l => {
    const t = m.loops.find(x => x.name.toLowerCase() === l.name.toLowerCase()) ?? twin(l, c, shared)
    if (!t || used.has(t)) return l
    used.add(t)
    return { ...l, holes: take(l.holes, t) }
  })
  for (const l of m.loops) if (!used.has(l)) loops.push({ name: l.name, holes: take([], l) })
  return { ...c, ...(c.center || !m.center ? {} : { center: m.center }), loops, coach: { ...c.coach, [from.id]: { at: from.at, by: from.by, seen } } }
}

/** A course the student does not have yet. */
export const newFromCoach = (m: SharedMap, from: From, id: string): Course =>
  takeMap({ id, name: m.name, source: m.osm ? 'osm' : 'custom', ...(m.osm ? { osm: m.osm } : {}), loops: [], detail: 2, updatedAt: '' }, m, from)

/** Who shared the map of this course, for a line on the screen. */
export const coachOf = (c: Course): string | null => {
  const last = Object.values(c.coach ?? {}).sort((a, b) => (a.at < b.at ? 1 : -1))[0]
  return last ? last.by || 'your coach' : null
}

interface Offer extends From {
  osm: Course['osm'] | null
  as: string
}
interface News {
  mine: { course: string; hash: string }[]
  students: number
  coach: Offer[]
}

/** The course a shared map belongs to here. 'removed' when the student took it off the list. */
export function placeFor(o: Offer, courses: Course[]): Course | 'removed' | null {
  const has = (c: Course) => !!c.coach?.[o.id] || c.id === o.as
  const here = courses.filter(c => !c.deleted && c.source !== 'sample')
  return here.find(has) ?? here.find(c => !!o.osm && same(c.osm, o.osm)) ?? (courses.some(c => c.deleted && has(c)) ? 'removed' : null)
}

const SHARED = 'sharedMaps'
interface Shared {
  /** Ids of the courses this coach shares. */
  courses: string[]
  students: number
}

/** The cloud has not had 013_shared_maps.sql yet. */
const missing = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883'

/** Part of every sync: sends what changed on maps shared from here, and takes in what a coach shared. */
export async function syncMaps(): Promise<number> {
  // The watch cannot ask: it gets the map from the student's phone, with the other courses.
  if (!supabase || !('rpc' in supabase)) return 0
  const { data, error } = await supabase.rpc('map_news')
  if (error) {
    if (missing(error)) return 0
    throw error
  }
  const news = data as News
  const courses: string[] = []
  for (const s of news.mine) {
    const c = await db.courses.get(s.course)
    if (c?.deleted) {
      const { error } = await supabase!.from('shared_maps').delete().eq('course_id', s.course)
      if (error) throw error
      continue
    }
    courses.push(s.course)
    if (c && mark(mapOf(c)) !== s.hash) await send(c)
  }
  await setMeta(SHARED, { courses, students: news.students } satisfies Shared)

  let taken = 0
  for (const o of news.coach) {
    const at = placeFor(o, await db.courses.toArray())
    if (at === 'removed' || at?.coach?.[o.id]?.at === o.at) continue
    const { data, error } = await supabase!.from('shared_maps').select('data').eq('id', o.id).maybeSingle()
    if (error) throw error
    if (!data) continue
    const map = data.data as SharedMap
    const from = { id: o.id, at: o.at, by: o.by }
    if (at) await changeMap(at.id, c => takeMap(c, map, from))
    else await putCourse(newFromCoach(map, from, o.as))
    taken++
  }
  return taken
}

async function send(c: Course): Promise<number> {
  const map = mapOf(c)
  const { data, error } = await supabase!.rpc('share_map', { p_course: c.id, p_hash: mark(map), p_data: map })
  if (error) throw new Error(missing(error) ? 'Sharing is not switched on yet.' : navigator.onLine ? error.message : 'You’re offline. Sharing needs internet.')
  return data as number
}

export async function shareCourse(id: string) {
  const c = await db.courses.get(id)
  if (!c) return
  const students = await send(c)
  const s = await getMeta<Shared>(SHARED, { courses: [], students: 0 })
  await setMeta(SHARED, { courses: [...new Set([...s.courses, id])], students })
}

/** Students keep the map they have; changes made from now on stay with the coach. */
export async function stopSharing(id: string) {
  const { error } = await supabase!.from('shared_maps').delete().eq('course_id', id)
  if (error) throw new Error(navigator.onLine ? error.message : 'You’re offline. This needs internet.')
  const s = await getMeta<Shared>(SHARED, { courses: [], students: 0 })
  await setMeta(SHARED, { ...s, courses: s.courses.filter(x => x !== id) })
}

/** Is this course shared from here, and with how many students. */
export async function sharing(id: string) {
  const s = await getMeta<Shared>(SHARED, { courses: [], students: 0 })
  return { on: s.courses.includes(id), students: s.students }
}
