import Dexie, { type Table } from 'dexie'
import type { Meta, OutboxItem, Profile, Round } from './types'

/**
 * Everything is stored on the device first (IndexedDB), so the app works
 * offline. Changes are queued in `outbox` and pushed to Supabase when the
 * user is signed in and online (see sync.ts).
 */
class MiyDB extends Dexie {
  profile!: Table<Profile, string>
  rounds!: Table<Round, string>
  outbox!: Table<OutboxItem, number>
  meta!: Table<Meta, string>

  constructor() {
    super('miy-golf-performance')
    this.version(1).stores({
      profile: 'id',
      rounds: 'id, playedAt, status, sample',
      outbox: '++id, table, key',
      meta: 'key',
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
  const next: Profile = { ...(await getProfile()), ...patch, updatedAt: new Date().toISOString() }
  await db.transaction('rw', db.profile, db.outbox, async () => {
    await db.profile.put(next)
    await queue('profiles', 'upsert', 'me')
  })
  return next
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
