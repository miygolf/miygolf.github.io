import Dexie, { type Table } from 'dexie'
import type { BaseItem, Club, Course, Meta, OutboxItem, Profile, Round } from './types'
import { bagOf } from './clubs'
import { same } from './same'

/**
 * Everything is stored on the device first (IndexedDB), so the app works
 * offline. Changes are queued in `outbox` and pushed to Supabase when the
 * user is signed in and online (see sync.ts).
 */
class MiyDB extends Dexie {
  profile!: Table<Profile, string>
  rounds!: Table<Round, string>
  courses!: Table<Course, string>
  outbox!: Table<OutboxItem, number>
  meta!: Table<Meta, string>
  base!: Table<BaseItem, [string, string]>

  constructor() {
    super('miy-golf-performance')
    this.version(1).stores({
      profile: 'id',
      rounds: 'id, playedAt, status, sample',
      outbox: '++id, table, key',
      meta: 'key',
    })
    this.version(2).stores({
      courses: 'id, name, source',
    })
    this.version(3).stores({
      outbox: '++id, table, key, [table+key]',
    })
    this.version(4).stores({
      base: '[table+key], table',
    })
  }
}

export const db = new MiyDB()

export const defaultProfile = (): Profile => ({
  id: 'me',
  fullName: '',
  handicap: null,
  homeClub: '',
  units: 'yards',
  role: 'player',
  updatedAt: new Date(0).toISOString(),
})

export async function getProfile(): Promise<Profile> {
  return (await db.profile.get('me')) ?? defaultProfile()
}

export async function saveProfile(patch: Partial<Omit<Profile, 'id'>>) {
  return db.transaction('rw', db.profile, db.outbox, async () => {
    const next: Profile = { ...(await getProfile()), ...patch, updatedAt: new Date().toISOString() }
    await db.profile.put(next)
    await queue('profiles', 'upsert', 'me')
    return next
  })
}

/** Adds a change to the sync queue, replacing an older entry for the same record. */
export async function queue(table: OutboxItem['table'], op: OutboxItem['op'], key: string) {
  await db.outbox.where({ table, key }).delete()
  await db.outbox.add({ table, op, key, createdAt: new Date().toISOString(), attempts: 0 })
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key)
  return row ? (row.value as T) : fallback
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}

export const uid = () =>
  (crypto.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  }))

/** Saves a round on the device and queues it for sync. */
export async function putRound(round: Round) {
  const next = { ...round, updatedAt: new Date().toISOString() }
  await db.transaction('rw', db.rounds, db.outbox, async () => {
    await db.rounds.put(next)
    if (!next.sample) await queue('rounds', 'upsert', next.id)
  })
  return next
}

/** Deleted rounds are kept as a marker so other devices learn about the delete. */
export async function deleteRound(id: string) {
  const r = await db.rounds.get(id)
  if (!r) return
  if (r.sample) return db.rounds.delete(id)
  await putRound({ ...r, deleted: true })
}

export async function putCourse(course: Course) {
  const next = { ...course, updatedAt: new Date().toISOString() }
  await db.transaction('rw', db.courses, db.outbox, async () => {
    await db.courses.put(next)
    if (next.source !== 'sample') await queue('courses', 'upsert', next.id)
  })
  return next
}

export async function deleteCourse(id: string) {
  const c = await db.courses.get(id)
  if (c) await putCourse({ ...c, deleted: true })
}

/** Notes when a hole was changed, for the day two devices change the same one. */
const stamp = (was: Round, r: Round, now: string): Round =>
  r.holes.length !== was.holes.length ? r : { ...r, holes: r.holes.map((h, i) => (h === was.holes[i] || same(h, was.holes[i]) ? h : { ...h, at: now })) }

/** Changes a round from its latest saved copy, so quick taps never lose an update. */
export async function mutateRound(id: string, fn: (r: Round) => Round) {
  return db.transaction('rw', db.rounds, db.outbox, async () => {
    const cur = await db.rounds.get(id)
    if (!cur) return undefined
    const now = new Date().toISOString()
    const next = { ...stamp(cur, fn(cur), now), updatedAt: now }
    await db.rounds.put(next)
    if (!next.sample) await queue('rounds', 'upsert', next.id)
    return next
  })
}

export async function mutateCourse(id: string, fn: (c: Course) => Course) {
  return db.transaction('rw', db.courses, db.outbox, async () => {
    const cur = await db.courses.get(id)
    if (!cur) return undefined
    const next = { ...fn(cur), updatedAt: new Date().toISOString() }
    await db.courses.put(next)
    if (next.source !== 'sample') await queue('courses', 'upsert', next.id)
    return next
  })
}

/** Changes the bag from its latest saved copy (quick taps never undo each other). */
export async function updateBag(fn: (bag: Club[]) => Club[]) {
  await db.transaction('rw', db.profile, db.outbox, async () => {
    const p = await getProfile()
    await db.profile.put({ ...p, bag: fn(bagOf(p.bag)), updatedAt: new Date().toISOString() })
    await queue('profiles', 'upsert', 'me')
  })
}
