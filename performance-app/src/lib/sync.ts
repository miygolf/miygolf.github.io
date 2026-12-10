import { db, getMeta, getProfile, setMeta } from './db'
import { supabase } from './supabase'
import type { Profile } from './types'

export interface SyncResult {
  pushed: number
  failed: number
  error?: string
}

let running: Promise<SyncResult> | null = null

/** Pushes queued changes, then pulls the latest profile. Safe to call often. */
export function syncNow(): Promise<SyncResult> {
  if (!running) running = doSync().finally(() => (running = null))
  return running
}

async function doSync(): Promise<SyncResult> {
  if (!supabase) return { pushed: 0, failed: 0, error: 'Cloud sync is not set up in this build.' }
  if (!navigator.onLine) return { pushed: 0, failed: 0, error: 'Offline — changes will sync when you are back online.' }
  const { data: auth } = await supabase.auth.getUser()
  const user = auth.user
  if (!user) return { pushed: 0, failed: 0, error: 'Sign in to sync.' }

  // Never mix two people's data: this device's data belongs to the first account that synced it.
  const owner = await getMeta<string | null>('ownerId', null)
  if (owner && owner !== user.id)
    return { pushed: 0, failed: 0, error: 'This device holds another account\'s data. Erase the data on this device (Settings) before syncing with this account.' }
  if (!owner) await setMeta('ownerId', user.id)

  let pushed = 0
  let failed = 0
  let lastError: string | undefined
  const items = await db.outbox.orderBy('id').toArray()
  for (const item of items) {
    try {
      if (item.table === 'profiles') {
        const p = await getProfile()
        const { error } = await supabase.from('profiles').upsert(toRow(p, user.id))
        if (error) throw error
      }
      // Rounds are pushed from Phase 2 onwards.
      else continue
      await db.outbox.delete(item.id!)
      pushed++
    } catch (e) {
      failed++
      lastError = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)
      await db.outbox.update(item.id!, { attempts: item.attempts + 1, lastError })
    }
  }

  // Pull: the newer copy of the profile wins.
  try {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (error) throw error
    if (data) {
      const local = await getProfile()
      const remote = fromRow(data)
      if (new Date(remote.updatedAt) > new Date(local.updatedAt)) await db.profile.put(remote)
    }
  } catch (e) {
    lastError = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)
  }

  await setMeta('lastSync', { at: new Date().toISOString(), error: lastError ?? null })
  return { pushed, failed, error: lastError }
}

export async function lastSync() {
  return getMeta<{ at: string; error: string | null } | null>('lastSync', null)
}

function toRow(p: Profile, userId: string) {
  return {
    id: userId,
    full_name: p.fullName,
    handicap: p.handicap,
    home_club: p.homeClub,
    units: p.units,
    role: p.role,
    updated_at: p.updatedAt,
  }
}

function fromRow(r: Record<string, unknown>): Profile {
  return {
    id: 'me',
    fullName: (r.full_name as string) ?? '',
    handicap: (r.handicap as number | null) ?? null,
    homeClub: (r.home_club as string) ?? '',
    units: r.units === 'metres' ? 'metres' : 'yards',
    role: r.role === 'coach' ? 'coach' : 'player',
    updatedAt: (r.updated_at as string) ?? new Date(0).toISOString(),
  }
}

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
