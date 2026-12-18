import { supabase } from './supabase'

export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'cancelled'

export interface Booking {
  id: string
  coachId: string
  studentId: string
  startsAt: string
  endsAt: string
  location: string
  status: BookingStatus
  studentNote: string
  coachNote: string
  cancelledBy: 'student' | 'coach' | null
  lateCancel: boolean
  createdAt: string
  decidedAt: string | null
}

export interface Slot {
  startsAt: string
  endsAt: string
  location: string
}

export interface Window {
  id: string
  weekday: number
  start: string
  end: string
  location: string
}

export interface BookingSettings {
  lessonMin: number
  noticeHours: number
  maxDays: number
  timezone: string
}

export const DEFAULT_SETTINGS: BookingSettings = { lessonMin: 60, noticeHours: 12, maxDays: 30, timezone: 'Asia/Kuala_Lumpur' }
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const BOOKING_UPDATE_MSG = 'Booking needs the new database update: run setup_all.sql (or 008_lesson_bookings.sql) in Supabase (SQL Editor), then try again.'
/** A student cancelling a confirmed lesson inside this many hours is marked late. */
export const LATE_HOURS = 24

const missing = (e: { code?: string; message?: string }) =>
  ['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42883'].includes(e.code ?? '') || /schema cache|does not exist/i.test(e.message ?? '')

/** Database messages are already written for people; only the machine prefix is removed. */
function fail(e: { message: string; code?: string } | null): void {
  if (!e) return
  if (missing(e)) throw new Error(BOOKING_UPDATE_MSG)
  const text = e.message.replace(/^slot_unavailable:\s*/, '')
  throw new Error(text.charAt(0).toUpperCase() + text.slice(1))
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const hhmm = (v: unknown) => str(v).slice(0, 5)

const bookingFrom = (r: Record<string, unknown>): Booking => ({
  id: r.id as string,
  coachId: r.coach_id as string,
  studentId: r.student_id as string,
  startsAt: r.starts_at as string,
  endsAt: r.ends_at as string,
  location: str(r.location),
  status: r.status as BookingStatus,
  studentNote: str(r.student_note),
  coachNote: str(r.coach_note),
  cancelledBy: (r.cancelled_by as 'student' | 'coach' | null) ?? null,
  lateCancel: !!r.late_cancel,
  createdAt: r.created_at as string,
  decidedAt: (r.decided_at as string | null) ?? null,
})

const sb = () => {
  if (!supabase) throw new Error('Booking needs a cloud account.')
  return supabase
}

export async function listBookings(): Promise<Booking[]> {
  const { data, error } = await sb().from('bookings').select('*').order('starts_at', { ascending: false }).limit(300)
  fail(error)
  return (data ?? []).map(bookingFrom)
}

export async function openSlots(coachId: string, from: string, to: string): Promise<Slot[]> {
  const { data, error } = await sb().rpc('open_slots', { p_coach: coachId, p_from: from, p_to: to })
  fail(error)
  return ((data ?? []) as Record<string, string>[]).map(r => ({ startsAt: r.starts_at, endsAt: r.ends_at, location: str(r.location) }))
}

export async function requestBooking(coachId: string, slot: Slot, note: string): Promise<void> {
  const { error } = await sb().rpc('request_booking', { p_coach: coachId, p_starts_at: slot.startsAt, p_location: slot.location, p_note: note.trim() })
  fail(error)
}

export async function respondBooking(id: string, action: 'confirm' | 'decline', reason = ''): Promise<void> {
  const { error } = await sb().rpc('respond_booking', { p_id: id, p_action: action, p_reason: reason.trim() })
  fail(error)
}

export async function cancelBooking(id: string, reason = ''): Promise<void> {
  const { error } = await sb().rpc('cancel_booking', { p_id: id, p_reason: reason.trim() })
  fail(error)
}

export async function listWindows(coachId: string): Promise<Window[]> {
  const { data, error } = await sb().from('coach_availability').select('id, weekday, start_time, end_time, location').eq('coach_id', coachId).order('weekday').order('start_time')
  fail(error)
  return (data ?? []).map(r => ({ id: r.id as string, weekday: r.weekday as number, start: hhmm(r.start_time), end: hhmm(r.end_time), location: str(r.location) }))
}

export async function addWindow(w: Omit<Window, 'id'>): Promise<void> {
  const { error } = await sb().from('coach_availability').insert({ weekday: w.weekday, start_time: w.start, end_time: w.end, location: w.location.trim() })
  if (error && error.code === '23P01') throw new Error('That overlaps another window on the same day.')
  if (error && error.code === '23514') throw new Error('The end time must be after the start time.')
  fail(error)
}

export async function deleteWindow(id: string): Promise<void> {
  const { error } = await sb().from('coach_availability').delete().eq('id', id)
  fail(error)
}

export async function getSettings(coachId: string): Promise<BookingSettings> {
  const { data, error } = await sb().from('booking_settings').select('*').eq('coach_id', coachId).maybeSingle()
  fail(error)
  if (!data) return DEFAULT_SETTINGS
  return { lessonMin: data.lesson_min as number, noticeHours: data.notice_hours as number, maxDays: data.max_days as number, timezone: data.timezone as string }
}

export async function saveSettings(coachId: string, s: BookingSettings): Promise<void> {
  const { error } = await sb().from('booking_settings').upsert({ coach_id: coachId, lesson_min: s.lessonMin, notice_hours: s.noticeHours, max_days: s.maxDays, timezone: s.timezone, updated_at: new Date().toISOString() })
  fail(error)
}

/** YYYY-MM-DD in this phone's local time. */
export const localDay = (iso: string | Date) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
/** Hours from now until the lesson starts (negative once it has begun). */
export const hoursUntil = (iso: string) => (new Date(iso).getTime() - Date.now()) / 3_600_000

const calStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

/** A "add to Google Calendar" link: opens Google's own event form, filled in. Nothing is sent to Google until the person taps Save there. */
export function googleCalendarUrl(b: Pick<Booking, 'startsAt' | 'endsAt' | 'location'>, title: string, details = ''): string {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${calStamp(b.startsAt)}/${calStamp(b.endsAt)}` })
  if (b.location) q.set('location', b.location)
  if (details) q.set('details', details)
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}
