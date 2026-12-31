import { liveQuery } from 'dexie'
import { db, defaultProfile, getMeta, getProfile, queue, setMeta, uid } from './db'
import { mergeCourse, mergeProfile, mergeRound } from './merge'
import { same, sameRecord } from './same'
import { syncMaps } from './sharemap'
import { supabase } from './supabase'
import type { Course, Profile, Rev, Round } from './types'

export interface SyncResult {
  pushed: number
  pulled: number
  failed: number
  error?: string
}

let running: Promise<SyncResult> | null = null
let queued: Promise<SyncResult> | null = null

/**
 * Fetches what other devices sent, puts it together with what is new on this one, then sends that. Safe to call
 * often. A call made while a sync is running gets one more sync straight after
 * it, so a change saved mid-sync is not left waiting for the next timer.
 */
export function syncNow(): Promise<SyncResult> {
  if (!running) {
    running = alone(doSync).finally(() => (running = null))
    return running
  }
  queued ??= running.then(() => {
    queued = null
    return syncNow()
  })
  return queued
}

/** Two open tabs share one database: only one of them syncs at a time. */
const alone = <T,>(fn: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('ng-sync', fn) as Promise<T>) : fn())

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

  const step = async (fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      lastError = errText(e)
    }
  }

  // 1. The profile, and everything other devices sent since last time. What is still waiting here is merged with it.
  await step(async () => {
    const r = await syncProfile(user.id)
    pushed += r.pushed
    pulled += r.pulled
  })
  const me = await deviceId()
  await step(async () => void (pulled += await pull(ROUNDS as Kind<Doc>, user.id, me)))
  await step(async () => {
    pulled += await pull(COURSES as Kind<Doc>, user.id, me)
    // Course maps shared by a coach. Only on top of the newest courses, so an older map is never sent to the students.
    pulled += await syncMaps()
  })

  // 2. Send what is new here.
  for (const item of await db.outbox.where('table').anyOf('rounds', 'courses').sortBy('id')) {
    try {
      if (await push((item.table === 'rounds' ? ROUNDS : COURSES) as Kind<Doc>, item.key, user.id, me)) pushed++
    } catch (e) {
      failed++
      lastError = errText(e)
      await db.outbox.where({ table: item.table, key: item.key }).modify({ attempts: item.attempts + 1, lastError })
    }
  }

  await setMeta('lastSync', { at: new Date().toISOString(), error: lastError ?? null })
  return { pushed, pulled, failed, error: lastError }
}

type Doc = Round | Course

/** What differs between syncing rounds and syncing courses. */
interface Kind<T extends Doc> {
  table: 'rounds' | 'courses'
  store: { get(id: string): Promise<T | undefined>; put(x: T): Promise<unknown>; delete(id: string): Promise<void> }
  local: (x: T) => boolean
  merge: (base: T | undefined, mine: T, theirs: T) => T
  row: (x: T) => Record<string, unknown>
}
const ROUNDS: Kind<Round> = {
  table: 'rounds',
  store: db.rounds,
  local: r => !!r.sample,
  merge: mergeRound,
  row: r => ({ data: r, played_at: r.playedAt, status: r.status, deleted: !!r.deleted, updated_at: r.updatedAt }),
}
const COURSES: Kind<Course> = {
  table: 'courses',
  store: db.courses,
  local: c => c.source === 'sample',
  merge: mergeCourse,
  row: c => ({ data: c, deleted: !!c.deleted, updated_at: c.updatedAt }),
}

interface Row {
  id: string
  user_id: string
  data: Doc
  deleted: boolean
  updated_at: string
  synced_at: string
}
const COLUMNS = 'id, user_id, data, deleted, updated_at, synced_at'

/** A random name for this device, so it knows its own changes when they come back. */
async function deviceId() {
  const known = await getMeta<string>('deviceId', '')
  if (known) return known
  const id = uid().slice(0, 8)
  await setMeta('deviceId', id)
  return id
}

/** Counts up with every send and never repeats, so an old message that arrives late is not taken for the latest one. */
const nextSend = () =>
  db.transaction('rw', db.meta, async () => {
    const n = (await getMeta<number>('sends', 0)) + 1
    await setMeta('sends', n)
    return n
  })

/** Every record that another device sent since the last look. */
async function pull(kind: Kind<Doc>, userId: string, me: string) {
  // A name of its own since 1.4: the first sync after the update looks at everything once.
  const cursorKey = `seen.${kind.table}`
  const cursor = await getMeta<string>(cursorKey, '')
  // Two changes sent in the same moment can arrive out of order, so look a little further back each time.
  const since = cursor ? new Date(Date.parse(cursor) - 2 * 60_000).toISOString() : '1970-01-01T00:00:00Z'
  const want: string[] = []
  let last = cursor
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!.from(kind.table).select('id, synced_at').eq('user_id', userId).gt('synced_at', since).order('synced_at').order('id').range(from, from + 999)
    if (error) throw error
    for (const r of data) {
      if ((await db.base.get([kind.table, r.id]))?.v !== r.synced_at) want.push(r.id)
      last = r.synced_at
    }
    if (data.length < 1000) break
  }
  let count = 0
  for (let i = 0; i < want.length; i += 50) {
    const { data, error } = await supabase!.from(kind.table).select(COLUMNS).eq('user_id', userId).in('id', want.slice(i, i + 50))
    if (error) throw error
    for (const row of data as Row[]) if (await absorb(kind, row, me)) count++
  }
  if (last !== cursor) await setMeta(cursorKey, last)
  return count
}

/** True when a copy was made without having seen a version that was in the cloud before it. */
const behind = (theirs: Doc, was: Doc | undefined) => Object.entries(was?.rev ?? {}).some(([device, n]) => (theirs.rev?.[device] ?? 0) < n)

/** The newest version that both this device and the cloud's copy have been through. */
function common(data: Doc | undefined, sent: Doc | undefined, theirs: Doc, me: string): Doc | undefined {
  const [was, is] = [data?.rev ?? {}, theirs.rev ?? {}]
  // It holds what this device sent without ever hearing back.
  if (sent && (is[me] ?? 0) >= (sent.rev?.[me] ?? Infinity)) return sent
  // Nobody but this device sent anything since: an older message of its own, arrived late.
  if (data && (is[me] ?? 0) > (was[me] ?? 0) && same({ ...is, [me]: 0 }, { ...was, [me]: 0 })) return theirs
  return data
}

/** Takes in the cloud's version of one record. What was changed here meanwhile is kept and stays in the queue. True when something changed here. */
async function absorb(kind: Kind<Doc>, row: Row, me: string) {
  const { table, store } = kind
  const theirs = { ...row.data, id: row.id, deleted: row.deleted, updatedAt: new Date(row.updated_at).toISOString() } as Doc
  return db.transaction('rw', [table === 'rounds' ? db.rounds : db.courses, db.outbox, db.base], async () => {
    const mine = await store.get(row.id)
    const known = await db.base.get([table, row.id])
    const waiting = await db.outbox.where({ table, key: row.id }).count()
    // A device still on 1.3 or older sends without looking. Its copy lacks what was already in the cloud, so that is put back.
    const over = behind(theirs, known?.data as Doc | undefined)
    const base = over ? undefined : common(known?.data as Doc | undefined, known?.sent as Doc | undefined, theirs, me)
    // Put back here, so the marks of what was overwritten count again too.
    const was = (over && (known?.data as Doc).rev) || {}
    const rev = Object.fromEntries([...Object.entries(theirs.rev ?? {}), ...Object.entries(was)].map(([d]) => [d, Math.max(theirs.rev?.[d] ?? 0, was[d] ?? 0)]))
    await db.base.put({ table, key: row.id, v: row.synced_at, data: over ? { ...theirs, rev } : theirs })
    // Before 1.4 an older copy could replace a newer one in the cloud. The phone that still has the newer one puts it right.
    const ahead = !known && !!mine && Date.parse(mine.updatedAt) > Date.parse(theirs.updatedAt)
    if (!mine || (!waiting && !ahead && !over)) {
      if (sameRecord(mine, theirs)) return false
      await store.put(theirs)
      return true
    }
    const merged = kind.merge(base, mine, theirs)
    if (sameRecord(merged, theirs)) {
      await db.outbox.where({ table, key: row.id }).delete()
      await store.put(theirs)
    } else {
      const now = new Date(Math.max(Date.now(), Date.parse(mine.updatedAt) || 0, Date.parse(theirs.updatedAt) || 0)).toISOString()
      await store.put({ ...merged, updatedAt: now })
      await queue(table, 'upsert', row.id)
    }
    return !sameRecord(merged, mine)
  })
}

/** Sends one record, but only on top of the version this device knows. Anything newer in the cloud is merged first. */
async function push(kind: Kind<Doc>, key: string, userId: string, me: string): Promise<boolean> {
  const { table, store } = kind
  const forget = (id: number) => db.outbox.delete(id)
  for (let tries = 0; tries < 6; tries++) {
    const item = await db.outbox.where({ table, key }).last()
    if (!item) return false
    const mine = await store.get(key)
    const base = await db.base.get([table, key])
    if (!mine || kind.local(mine) || (base?.v && !base.sent && sameRecord(mine, base.data as Doc))) {
      await forget(item.id!)
      return false
    }
    let found = !!base?.sent // Sent before without an answer: look first whether it arrived.
    if (!found) {
      const rev: Rev = { ...(base?.data as Doc | undefined)?.rev, [me]: await nextSend() }
      const next = { ...mine, rev } as Doc
      await db.base.put({ table, key, v: base?.v ?? null, data: base?.data ?? null, sent: next })
      const { data, error } = base?.v
        ? await supabase!.from(table).update(kind.row(next)).eq('id', key).eq('synced_at', base.v).select('synced_at')
        : await supabase!.from(table).insert({ id: key, user_id: userId, ...kind.row(next) }).select('synced_at')
      if (error && error.code !== '23505') {
        // The cloud answered: nothing was saved there.
        if (error.code) await db.base.put({ table, key, v: base?.v ?? null, data: base?.data ?? null })
        // Row Level Security refused it. Only when the cloud shows that this record belongs to someone
        // else (a student's round that reached a coach's phone) is the local copy dropped. In every
        // other case it stays on this phone and is tried again.
        if (table === 'rounds' && isRlsError(error) && (await belongsToOther(key, userId))) return drop(kind, key)
        throw error
      }
      if (data?.length) {
        await db.base.put({ table, key, v: data[0].synced_at as string, data: next })
        await forget(item.id!)
        return true
      }
      found = true
    }
    const { data: row, error } = await supabase!.from(table).select(COLUMNS).eq('id', key).maybeSingle()
    if (error) throw error
    if (row && row.user_id !== userId) return drop(kind, key)
    if (row) await absorb(kind, row as Row, me)
    // Not there: it never arrived, or it is gone from the cloud. Send it as new.
    else if (base?.v || base?.sent) await db.base.delete([table, key])
    else throw new Error('The cloud refused this change. It stays on this phone.')
  }
  throw new Error('Another device is changing the same round. It will be tried again.')
}

async function drop(kind: Kind<Doc>, key: string) {
  await db.transaction('rw', [db.rounds, db.courses, db.outbox, db.base], async () => {
    await kind.store.delete(key)
    await db.outbox.where({ table: kind.table, key }).delete()
    await db.base.delete([kind.table, key])
  })
  return false
}

/** The profile, column by column: only what was changed on this phone is sent. */
async function syncProfile(userId: string) {
  const at = ['profiles', 'me'] as [string, string]
  for (let tries = 0; tries < 4; tries++) {
    const { data, error } = await supabase!.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (error) throw error
    const item = await db.outbox.where({ table: 'profiles', key: 'me' }).last()
    if (!data) {
      if (!item) return { pushed: 0, pulled: 0 }
      const mine = await getProfile()
      const { error } = await supabase!.from('profiles').upsert(profileRow(mine, userId))
      if (error) throw error
      await db.base.put({ table: 'profiles', key: 'me', v: null, data: mine })
      await db.outbox.delete(item.id!)
      return { pushed: 1, pulled: 0 }
    }
    const theirs = profileFromRow(data)
    // One transaction, so a profile saved on the phone mid-sync is never overwritten.
    const { next, pulled } = await db.transaction('rw', db.profile, db.outbox, db.base, async () => {
      const mine = await getProfile()
      const known = await db.base.get(at)
      const waiting = await db.outbox.where({ table: 'profiles', key: 'me' }).count()
      const ahead = !known && Date.parse(mine.updatedAt) > Date.parse(theirs.updatedAt)
      const next = waiting || ahead ? mergeProfile((known?.data as Profile) ?? defaultProfile(), mine, theirs) : theirs
      await db.base.put({ table: 'profiles', key: 'me', v: null, data: theirs })
      if (!sameRecord(next, mine)) await db.profile.put(next)
      return { next, pulled: sameRecord(next, mine) ? 0 : 1 }
    })
    const [a, b] = [profileRow(next, userId) as Record<string, unknown>, profileRow(theirs, userId) as Record<string, unknown>]
    const changes = Object.fromEntries(Object.keys(a).filter(k => k !== 'updated_at' && !same(a[k], b[k])).map(k => [k, a[k]]))
    if (!Object.keys(changes).length) {
      if (item) await db.outbox.delete(item.id!)
      return { pushed: 0, pulled }
    }
    const sent = await supabase!.from('profiles').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', userId).eq('updated_at', data.updated_at).select('*')
    if (sent.error) throw sent.error
    if (sent.data.length) {
      await db.base.put({ table: 'profiles', key: 'me', v: null, data: profileFromRow(sent.data[0]) })
      if (item) await db.outbox.delete(item.id!)
      return { pushed: 1, pulled }
    }
  }
  throw new Error('Another device is changing the profile. It will be tried again.')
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

/** How long a change waits, so a run of taps goes out together. */
const SOON = 6000

/** Sync shortly after a change, when the app is opened or closed, when the phone comes back online and every few minutes while open. */
export function startAutoSync() {
  if (!supabase) return () => {}
  const run = () => void syncNow()
  let soon: number | undefined
  let seen = 0
  const flush = () => {
    window.clearTimeout(soon)
    soon = undefined
    run()
  }
  const changes = liveQuery(() => db.outbox.orderBy('id').lastKey()).subscribe({
    next: id => {
      // Only a new change starts a sync, not one that failed and is still waiting.
      if (typeof id !== 'number' || id <= seen) return
      seen = id
      soon ??= window.setTimeout(flush, SOON)
    },
    error: () => undefined,
  })
  // Another device may have been used meanwhile. On the way out, what is waiting is sent at once.
  const look = () => {
    if (document.visibilityState === 'visible') run()
    else if (soon) flush()
  }
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', look)
  const t = window.setInterval(run, 5 * 60 * 1000)
  run()
  return () => {
    changes.unsubscribe()
    window.clearTimeout(soon)
    window.removeEventListener('online', run)
    document.removeEventListener('visibilitychange', look)
    window.clearInterval(t)
  }
}
