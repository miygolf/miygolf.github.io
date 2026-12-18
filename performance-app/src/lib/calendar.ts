import { supabase } from './supabase'

/**
 * Google Calendar → busy times. The coach pastes the private "secret address in iCal format" once.
 * A Supabase Edge Function (`sync-calendar`) reads it and keeps only start/end times; open slots skip those.
 */
export const CAL_UPDATE_MSG = 'Google Calendar needs the new database update: run update_google_calendar.sql (or setup_all.sql) in Supabase (SQL Editor), then try again.'
export const CAL_FN_MSG = 'The calendar reader is not set up yet. In Supabase, open Edge Functions and create a function named sync-calendar (steps are in the README), then try again.'

/** Same rule the database and the function apply: only Google Calendar's own private/public iCal address. */
export const GCAL_URL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/(private-[A-Za-z0-9]+|public)\/basic\.ics$/

export interface CalendarLink {
  url: string
  lastSyncedAt: string | null
  lastError: string | null
  busyCount: number
}
export type SyncResult = { state: 'none' | 'fresh' | 'synced' | 'error'; busy?: number; error?: string }

const sb = () => {
  if (!supabase) throw new Error('Google Calendar needs a cloud account.')
  return supabase
}
const missing = (e: { code?: string; message?: string }) =>
  ['PGRST205', '42P01'].includes(e.code ?? '') || /schema cache|does not exist/i.test(e.message ?? '')

/** What a person pastes → the address we store (webcal:// is the same address). Null if it is not a Google Calendar address. */
export function cleanCalendarUrl(input: string): string | null {
  const u = input.trim().replace(/^webcal:\/\//i, 'https://')
  return GCAL_URL_RE.test(u) ? u : null
}

export async function getCalendarLink(coachId: string): Promise<CalendarLink | null> {
  const { data, error } = await sb().from('coach_calendar').select('ical_url, last_synced_at, last_error, busy_count').eq('coach_id', coachId).maybeSingle()
  if (error) throw new Error(missing(error) ? CAL_UPDATE_MSG : error.message)
  if (!data) return null
  return { url: data.ical_url as string, lastSyncedAt: (data.last_synced_at as string | null) ?? null, lastError: (data.last_error as string | null) ?? null, busyCount: (data.busy_count as number) ?? 0 }
}

export async function saveCalendarLink(coachId: string, url: string): Promise<void> {
  const clean = cleanCalendarUrl(url)
  if (!clean) throw new Error('That is not the Google Calendar secret address. It starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics.')
  const { error } = await sb().from('coach_calendar').upsert({ coach_id: coachId, ical_url: clean })
  if (error) throw new Error(missing(error) ? CAL_UPDATE_MSG : error.message)
}

export async function removeCalendarLink(coachId: string): Promise<void> {
  const { error } = await sb().from('coach_calendar').delete().eq('coach_id', coachId)
  if (error) throw new Error(missing(error) ? CAL_UPDATE_MSG : error.message)
}

/** Asks the Edge Function to read the calendar now (the database limits how often it really does). */
export async function syncCalendar(coachId: string, force = false): Promise<SyncResult> {
  const { data, error } = await sb().functions.invoke('sync-calendar', { body: { coachId, force } })
  if (error) {
    const status = (error as { context?: Response }).context?.status
    if (status === 404) throw new Error(CAL_FN_MSG)
    if (status === 401) throw new Error('Sign in again, then try again.')
    let text = ''
    try { text = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? '' } catch { /* not JSON */ }
    throw new Error(text || 'Could not reach the calendar reader. Check your internet and try again.')
  }
  return data as SyncResult
}

const lastTry = new Map<string, number>()
/**
 * Best effort, used before slots are shown: freshen the coach's calendar, but never get in the way.
 * Skips if tried in the last 3 minutes, gives up after 6 seconds, and ignores every error
 * (a coach without a calendar, a database or function not set up yet, no signal).
 */
export async function refreshCalendarQuietly(coachId: string): Promise<void> {
  if (!supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) return
  const now = Date.now()
  if (now - (lastTry.get(coachId) ?? 0) < 180_000) return
  lastTry.set(coachId, now)
  try {
    await Promise.race([syncCalendar(coachId), new Promise(resolve => setTimeout(resolve, 6000))])
  } catch {
    /* quiet on purpose */
  }
}
