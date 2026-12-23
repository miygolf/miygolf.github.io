import { db, getMeta, getProfile, setMeta } from './db'
import { supabase } from './supabase'
import type { Course, Profile, Round } from './types'

export interface SyncResult {
  pushed: number
  pulled: number
  failed: number
  error?: string
}

let running: Promise<SyncResult> | null = null
let queued: Promise<SyncResult> | null = null

/**
 * Pushes queued changes, then pulls anything newer from the cloud. Safe to call
 * often. A call made while a sync is running gets one more sync straight after
 * it, so a change saved mid-sync is not left waiting for the next timer.
 */
export function syncNow(): Promise<SyncResult> {
  if (!running) {
    running = doSync().finally(() => (running = null))
    return running
  }
  queued ??= running.then(() => {
    queued = null
    return syncNow()
  })
  return queued
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))

export const OTHER_ACCOUNT_MSG =
  "This phone still holds another account's data (for example the coach's). To sync this account here, tap “Erase all data on this device” at the bottom of this page, then sign in again. Or use a different phone or browser for this account."

async function doSync(): Promise<SyncResult> {
  const none = { pushed: 0, pulled: 0, failed: 0 }
  // A reason the sync could not even start is remembered, so the Settings page shows it (not only right after the button).
  const stop = async (error: string, remember = true): Promise<SyncResult> => {
    if (remember) {
      const prev = await lastSync()
      await setMeta('lastSync', { at: prev?.at ?? '', error })
    }
    return { ...none, error }
  }
  if (!supabase) return { ...none, error: 'Cloud sync is not set up in this build.' }
  if (!navigator.onLine) return { ...none, error: 'Offline — changes will sync when you are back online.' }
  let user
  try {
    user = (await supabase.auth.getUser()).data.user
  } catch (e) {
    return stop(`Could not reach your account: ${errText(e)}`)
  }
  if (!user) return { ...none, error: 'Sign in to sync.' }

  // Never mix two people's data: this device's data belongs to the first account that synced it.
  const owner = await getMeta<string | null>('ownerId', null)
  if (owner && owner !== user.id) return stop(OTHER_ACCOUNT_MSG)
  if (!owner) await setMeta('ownerId', user.id)

  // Before 0.7.1 a coach's phone also downloaded the students' rounds (a coach may read them)
  // and kept them as the coach's own. Remove those copies once; they stay safe in the cloud.
  if (!(await getMeta<boolean>(`cleanRounds.${user.id}`, false))) {
    try {
      await dropOthersRounds(user.id)
      await setMeta(`cleanRounds.${user.id}`, true)
    } catch {
      // Try again at the next sync.
    }
  }

  let pushed = 0
  let pulled = 0
  let failed = 0
  let lastError: string | undefined

  // 1. Push
  const items = await db.outbox.orderBy('id').toArray()
  for (const item of items) {
    try {
      let error: { message: string } | null = null
      if (item.table === 'profiles') {
        ;({ error } = await supabase.from('profiles').upsert(profileRow(await getProfile(), user.id)))
      } else if (item.table === 'rounds') {
        const r = await db.rounds.get(item.key)
        if (r && !r.sample) {
          ;({ error } = await supabase.from('rounds').upsert(roundRow(r, user.id)))
          // Row Level Security refused it. Only when the cloud shows that this round belongs to someone
          // else (a student's round that reached a coach's phone) is the local copy dropped. In every
          // other case the round stays on this phone and is tried again.
          if (error && isRlsError(error) && (await belongsToOther(item.key, user.id))) {
            await db.transaction('rw', db.rounds, db.outbox, async () => {
              await db.rounds.delete(item.key)
              await db.outbox.where({ table: 'rounds', key: item.key }).delete()
            })
            continue
          }
        }
      } else if (item.table === 'courses') {
        const c = await db.courses.get(item.key)
        if (c && c.source !== 'sample') ({ error } = await supabase.from('courses').upsert(courseRow(c, user.id)))
      }
      if (error) throw error
      await db.outbox.delete(item.id!)
      pushed++
    } catch (e) {
      failed++
      lastError = errText(e)
      await db.outbox.update(item.id!, { attempts: item.attempts + 1, lastError })
    }
  }

  // 2. Pull — newest copy wins, but never overwrite a change still waiting to be sent.
  try {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (error) throw error
    if (data) {
      const remote = profileFromRow(data)
      // One transaction, so a profile saved on the phone mid-sync is never overwritten.
      await db.transaction('rw', db.profile, db.outbox, async () => {
        const local = await getProfile()
        const waiting = await db.outbox.where({ table: 'profiles', key: 'me' }).count()
        if (!waiting && new Date(remote.updatedAt) > new Date(local.updatedAt)) await db.profile.put(remote)
      })
    }
    pulled += await pullTable<Round>('rounds', db.rounds, user.id)
    pulled += await pullTable<Course>('courses', db.courses, user.id)
  } catch (e) {
    lastError = errText(e)
  }

  await setMeta('lastSync', { at: new Date().toISOString(), error: lastError ?? null })
  return { pushed, pulled, failed, error: lastError }
}

async function pullTable<T extends { id: string; updatedAt: string }>(table: 'rounds' | 'courses', store: typeof db.rounds | typeof db.courses, userId: string) {
  const cursorKey = `cursor.${table}`
  let cursor = await getMeta<string>(cursorKey, '1970-01-01T00:00:00Z')
  let count = 0
  for (;;) {
    const { data, error } = await supabase!.from(table).select('id, data, deleted, updated_at, synced_at').eq('user_id', userId).gt('synced_at', cursor).order('synced_at').limit(200)
    if (error) throw error
    if (!data?.length) break
    for (const row of data) {
      const remote = { ...(row.data as T), id: row.id, deleted: row.deleted, updatedAt: row.updated_at } as T
      const took = await db.transaction('rw', store, db.outbox, async () => {
        const local = (await store.get(row.id)) as T | undefined
        const waiting = await db.outbox.where({ table, key: row.id }).count()
        if (waiting || (local && new Date(remote.updatedAt) < new Date(local.updatedAt))) return false
        await (store as unknown as { put: (x: T) => Promise<unknown> }).put(remote)
        return true
      })
      if (took) count++
      cursor = row.synced_at
    }
    await setMeta(cursorKey, cursor)
    if (data.length < 200) break
  }
  return count
}

async function belongsToOther(roundId: string, userId: string) {
  const { data, error } = await supabase!.from('rounds').select('user_id').eq('id', roundId).maybeSingle()
  return !error && !!data && data.user_id !== userId
}

const isRlsError = (e: { message: string; code?: string }) => e.code === '42501' && /row-level security/i.test(e.message)

/** Deletes rounds on this phone that are not this account's in the cloud and are not waiting to be sent. */
async function dropOthersRounds(userId: string) {
  const mine = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!.from('rounds').select('id').eq('user_id', userId).order('id').range(from, from + 999)
    if (error) throw error
    for (const r of data ?? []) mine.add(r.id as string)
    if (!data || data.length < 1000) break
  }
  const local = await db.rounds.toArray()
  for (const r of local) {
    if (r.sample || mine.has(r.id)) continue
    await db.transaction('rw', db.rounds, db.outbox, async () => {
      // A round still waiting in the outbox is new on this phone; the push decides about it.
      if (await db.outbox.where({ table: 'rounds', key: r.id }).count()) return
      await db.rounds.delete(r.id)
    })
  }
}

export async function lastSync() {
  return getMeta<{ at: string; error: string | null } | null>('lastSync', null)
}

function profileRow(p: Profile, userId: string) {
  return { id: userId, full_name: p.fullName, handicap: p.handicap, home_club: p.homeClub, units: p.units, role: p.role, bag: p.bag ?? null, updated_at: p.updatedAt }
}

function profileFromRow(r: Record<string, unknown>): Profile {
  return {
    id: 'me',
    fullName: (r.full_name as string) ?? '',
    handicap: r.handicap == null ? null : Number(r.handicap),
    homeClub: (r.home_club as string) ?? '',
    units: r.units === 'metres' ? 'metres' : 'yards',
    role: r.role === 'coach' ? 'coach' : 'player',
    ...(Array.isArray(r.bag) ? { bag: r.bag as Profile['bag'] } : {}),
    updatedAt: (r.updated_at as string) ?? new Date(0).toISOString(),
  }
}

const roundRow = (r: Round, userId: string) => ({ id: r.id, user_id: userId, data: r, played_at: r.playedAt, status: r.status, deleted: !!r.deleted, updated_at: r.updatedAt })
const courseRow = (c: Course, userId: string) => ({ id: c.id, user_id: userId, data: c, deleted: !!c.deleted, updated_at: c.updatedAt })

/** Sync when the phone comes back online and every few minutes while open. */
export function startAutoSync() {
  if (!supabase) return () => {}
  const run = () => void syncNow()
  window.addEventListener('online', run)
  const t = window.setInterval(run, 5 * 60 * 1000)
  run()
  return () => {
    window.removeEventListener('online', run)
    window.clearInterval(t)
  }
}
