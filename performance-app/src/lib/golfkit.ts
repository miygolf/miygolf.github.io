import { supabase } from './supabase'

/**
 * GolfKit (https://golfkit.dev, data by Grassy) — live course data for the Course guide.
 *
 * Rules from GolfKit's terms that shape this file:
 *  - The API key never reaches the phone. Every call goes through the `golfkit` Edge
 *    Function, which holds the key.
 *  - Live data is for the person who asked, right now. It is NOT saved: nothing here
 *    writes to Dexie, localStorage or Supabase. The only copy is the in-memory
 *    `session` map below, which is gone when the app closes and expires after 30 minutes
 *    (the terms allow up to 24 hours "to serve the same person's session").
 *  - Only ids (course id, tee name, hole number) are ever stored by the app.
 *
 * The API documents its fields only as "object", so every reader below accepts a few
 * likely spellings and leaves a value empty rather than guessing one.
 */

const url = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/golfkit`

export class GolfKitError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

export type Json = Record<string, unknown>

/** The envelope GolfKit sends back with every result. */
export interface GkTerms {
  rule?: string
  odbl?: string
  mapbox?: unknown
}

export interface GkResult {
  data: Json
  terms: GkTerms
}

const session = new Map<string, { at: number; value: GkResult }>()
const TTL = 30 * 60 * 1000

let configured: boolean | null = null

/** Does the server have a GolfKit key? Free to ask. False when the function is not deployed. */
export async function golfkitConfigured(): Promise<boolean> {
  if (!supabase) return false
  if (configured !== null) return configured
  try {
    const r = await fetch(url(), { headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string } })
    configured = r.ok ? !!((await r.json()) as { configured?: boolean }).configured : false
  } catch {
    return false // offline: ask again next time
  }
  return configured
}

const MESSAGES: Record<string, string> = {
  not_configured: 'The course guide is not switched on yet.',
  sign_in_required: 'Sign in to NGShot (Profile) to use the course guide.',
  rate_limited: 'Too many course lookups just now. Try again in a few minutes.',
  upstream_unreachable: 'The course data service did not answer. Try again in a moment.',
  insufficient_balance: 'The course guide is paused right now. Please tell the app owner.',
  payment_required: 'The course guide is paused right now. Please tell the app owner.',
}

export async function golfkit(tool: string, args: Json = {}, opts: { cache?: boolean } = {}): Promise<GkResult> {
  if (!supabase) throw new GolfKitError('Accounts are not set up in this version.', 'no_cloud')
  const key = tool + JSON.stringify(args)
  const hit = opts.cache === false ? undefined : session.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value

  const { data: s } = await supabase.auth.getSession()
  const token = s.session?.access_token
  if (!token) throw new GolfKitError(MESSAGES.sign_in_required, 'sign_in_required')
  if (!navigator.onLine) throw new GolfKitError('You are offline. The course guide needs internet.', 'offline')

  let res: Response
  try {
    res = await fetch(url(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string },
      body: JSON.stringify({ tool, args }),
    })
  } catch {
    throw new GolfKitError('Could not reach the course guide. Check your internet and try again.', 'network')
  }
  let body: { data?: Json; terms?: GkTerms; error?: { code?: string; message?: string } } = {}
  try {
    body = await res.json()
  } catch {
    /* handled below */
  }
  if (!res.ok || body.error || !body.data) {
    const code = body.error?.code ?? (res.status === 404 ? 'not_deployed' : 'error')
    const message = MESSAGES[code] ?? (code === 'not_deployed' ? MESSAGES.not_configured : body.error?.message) ?? 'Something went wrong. Please try again.'
    throw new GolfKitError(message, code)
  }
  const value: GkResult = { data: body.data, terms: body.terms ?? {} }
  if (opts.cache !== false) session.set(key, { at: Date.now(), value })
  // Keep the map small.
  if (session.size > 200) session.delete(session.keys().next().value as string)
  return value
}

/* ------------------------------------------------------------------ */
/* Reading results. Each reader tolerates a few spellings of a field.  */
/* ------------------------------------------------------------------ */

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

export const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  if (isObj(v)) return num(v.yards ?? v.yd ?? v.value ?? v.distance)
  return null
}
export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null)
const first = (o: Json, keys: string[]) => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}

/** The first list found under one of `keys`, else the first list-valued property. */
export function list(data: Json, keys: string[]): Json[] {
  const v = first(data, keys)
  if (Array.isArray(v)) return v.filter(isObj)
  for (const x of Object.values(data)) if (Array.isArray(x) && x.some(isObj)) return x.filter(isObj)
  return []
}

export interface GkCourse {
  id: string
  name: string
  place: string
  km: number | null
  holes: number | null
  /** Verified hole maps exist: distances and the hole map will work. */
  mapped: boolean | null
}

export function readCourse(o: Json): GkCourse | null {
  const id = str(first(o, ['courseId', 'id', 'course_id']))
  const name = str(first(o, ['name', 'courseName', 'title']))
  if (!id || !name) return null
  const loc = isObj(o.location) ? o.location : o
  const place = [str(first(loc, ['city', 'town'])), str(first(loc, ['state', 'region', 'province'])), str(first(loc, ['country', 'countryCode']))].filter(Boolean).join(', ')
  const geo = first(o, ['hasHoleGeometry', 'holeGeometry', 'verifiedGeometry', 'hasVerifiedGeometry', 'geometryAvailable', 'hasGeometry', 'mapped'])
  return {
    id,
    name,
    place,
    km: num(first(o, ['distanceKm', 'distance_km'])),
    holes: num(first(o, ['holes', 'holesPlayed', 'holeCount', 'physicalHoles'])),
    mapped: typeof geo === 'boolean' ? geo : isObj(geo) ? Object.keys(geo).length > 0 : null,
  }
}

export const readCourses = (r: GkResult) => list(r.data, ['courses', 'results', 'items']).map(readCourse).filter((c): c is GkCourse => !!c)

export interface GkTee {
  name: string
  gender: 'M' | 'F' | null
  par: number | null
  yards: number | null
}

export function readTees(r: GkResult): GkTee[] {
  return list(r.data, ['tees', 'teeSets', 'results', 'items'])
    .map(o => {
      const name = str(first(o, ['name', 'tee', 'teeName']))
      if (!name) return null
      const g = str(first(o, ['gender', 'sex']))?.toUpperCase().slice(0, 1)
      return { name, gender: g === 'M' || g === 'F' ? g : null, par: num(first(o, ['par', 'totalPar'])), yards: num(first(o, ['yards', 'totalYards', 'yardage', 'length'])) } as GkTee
    })
    .filter((t): t is GkTee => !!t)
}

export interface GkHole {
  hole: number
  par: number | null
  yards: number | null
  index: number | null
}

export function readScorecard(r: GkResult): GkHole[] {
  return list(r.data, ['holes', 'scorecard', 'rows', 'items'])
    .map((o, i) => ({
      hole: num(first(o, ['hole', 'number', 'holeNumber', 'n'])) ?? i + 1,
      par: num(o.par),
      yards: num(first(o, ['yards', 'yardage', 'length'])),
      index: num(first(o, ['strokeIndex', 'handicap', 'si', 'index', 'hcp'])),
    }))
    .sort((a, b) => a.hole - b.hole)
}

export interface GkDistances {
  front: number | null
  center: number | null
  back: number | null
}

export function readGreenDistances(r: GkResult): GkDistances {
  const d = isObj(r.data.yards) ? r.data.yards : isObj(r.data.distances) ? r.data.distances : r.data
  return { front: num(d.front), center: num(first(d, ['center', 'centre', 'middle', 'mid'])), back: num(d.back) }
}

export interface GkHazard {
  kind: string
  penalty: string | null
  side: string | null
  reach: number | null
  carry: number | null
}

export function readHazards(r: GkResult): GkHazard[] {
  return list(r.data, ['hazards', 'items', 'results'])
    .map(o => ({
      kind: str(first(o, ['kind', 'type'])) ?? 'hazard',
      penalty: str(o.penalty),
      side: str(o.side),
      reach: num(first(o, ['reachYards', 'reach', 'toReach', 'front'])),
      carry: num(first(o, ['carryYards', 'carry', 'toCarry', 'back'])),
    }))
    .filter(h => h.reach != null || h.carry != null)
    .sort((a, b) => (a.reach ?? a.carry ?? 0) - (b.reach ?? b.carry ?? 0))
}

export interface GkMap {
  src: string
  width: number | null
  height: number | null
}

export function readMap(r: GkResult): GkMap | null {
  const img = isObj(r.data.image) ? r.data.image : r.data
  const src = str(first(img, ['url', 'imageUrl', 'href', 'src', 'dataUrl'])) ?? (typeof r.data.image === 'string' ? r.data.image : null)
  if (!src) return null
  return { src, width: num(img.width), height: num(img.height) }
}

/** Yards → the player's unit. */
export const showYards = (yd: number | null, units: 'yards' | 'metres') => (yd == null ? '—' : units === 'yards' ? `${Math.round(yd)}` : `${Math.round(yd * 0.9144)}`)

/* ---- a small daily limit for GPS lookups, so a phone left running cannot spend credit ---- */

const DAY_KEY = 'miy.gk.lookups'
const DAY_MAX = 150

/** Counts one distance lookup. Returns false once today's limit is used. Stores only a count. */
export function countLookup(): boolean {
  const today = new Date().toISOString().slice(0, 10)
  let n = 0
  try {
    const s = JSON.parse(localStorage.getItem(DAY_KEY) ?? 'null') as { d: string; n: number } | null
    if (s?.d === today) n = s.n
  } catch {
    /* start again */
  }
  if (n >= DAY_MAX) return false
  localStorage.setItem(DAY_KEY, JSON.stringify({ d: today, n: n + 1 }))
  return true
}
