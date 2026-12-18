import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import type { HoleScore } from './types'

/**
 * "What's new" for coaching, shown inside the app:
 *   student — new lessons, round comments, drills, practice reviews and
 *             assessments from their coaches;
 *   coach   — newly connected students, rounds their students finished and
 *             practice their students logged.
 * "Seen" times are kept on this phone, per account.
 */

export type NoticeKind = 'lesson' | 'comment' | 'student' | 'round' | 'drill' | 'review' | 'assessment' | 'practice'

/** Kinds a student sees, cleared together when they open Coaching. */
const STUDENT_KINDS: NoticeKind[] = ['lesson', 'comment', 'drill', 'review', 'assessment']

export interface AppNotice {
  id: string
  kind: NoticeKind
  title: string
  body: string
  /** In-app link. */
  to: string
  at: string
  studentId?: string
}

interface Seen {
  base: string
  notes?: string
  links?: string
  students?: Record<string, string>
}

interface State {
  uid: string | null
  items: AppNotice[]
}

let state: State = { uid: null, items: [] }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const set = (s: State) => {
  state = s
  emit()
}

const key = (uid: string) => `miy.seen.${uid}`
function loadSeen(uid: string): Seen {
  try {
    const s = JSON.parse(localStorage.getItem(key(uid)) ?? 'null') as Seen | null
    if (s?.base) return s
  } catch {
    /* start fresh */
  }
  // First time on this phone: start from now, so old items are not all "new".
  const fresh = { base: new Date().toISOString() }
  localStorage.setItem(key(uid), JSON.stringify(fresh))
  return fresh
}
const saveSeen = (uid: string, s: Seen) => localStorage.setItem(key(uid), JSON.stringify(s))
const later = (a: string, b?: string) => (b && b > a ? b : a)

function scoreLine(courseName: string, holes: HoleScore[] = []) {
  const played = holes.filter(h => h.strokes != null)
  if (!played.length) return courseName
  const strokes = played.reduce((n, h) => n + (h.strokes ?? 0), 0)
  const toPar = strokes - played.reduce((n, h) => n + h.par, 0)
  return `${courseName} · ${strokes} (${toPar === 0 ? 'E' : toPar > 0 ? '+' + toPar : toPar})`
}

let running: Promise<void> | null = null

/** Fetches what is new for `uid`. Safe to call often; calls made while one is running share it. */
export function refreshNotices(uid: string | null): Promise<void> {
  if (!uid || !supabase) {
    if (state.uid !== null || state.items.length) set({ uid: null, items: [] })
    return Promise.resolve()
  }
  if (state.uid !== uid) set({ uid, items: [] })
  running ??= load(uid).finally(() => (running = null))
  return running
}

async function load(uid: string) {
  const sb = supabase!
  const seen = loadSeen(uid)
  const notesSince = later(seen.base, seen.notes)
  // The programme tables come with 006_coaching_programme.sql; until then their errors are ignored.
  const [notes, linksWithStatus, drills, reviews, assessments, bookings] = await Promise.all([
    sb.from('coach_notes').select('*').eq('student_id', uid).gt('updated_at', notesSince).order('updated_at', { ascending: false }).limit(20),
    sb.from('coach_links').select('student_id, created_at, status').eq('coach_id', uid),
    sb.from('practice_drills').select('id, title, coach_name, created_at').eq('student_id', uid).gt('created_at', notesSince).limit(20),
    sb.from('practice_logs').select('id, drill_id, feedback, reviewed_at').eq('student_id', uid).gt('reviewed_at', notesSince).limit(20),
    sb.from('player_assessments').select('id, kind, coach_name, created_at').eq('student_id', uid).gt('created_at', notesSince).limit(5),
    // 008_lesson_bookings.sql; errors are ignored until it has been run.
    sb.from('bookings').select('id, coach_id, student_id, status, starts_at, created_at, decided_at, cancelled_by').order('created_at', { ascending: false }).limit(40),
  ])
  // Before 007_client_approval.sql there is no status column: read the links the old way, all approved.
  const links = linksWithStatus.error ? await sb.from('coach_links').select('student_id, created_at').eq('coach_id', uid) : linksWithStatus
  if (notes.error || links.error) return // offline or not set up: keep what we had

  const items: AppNotice[] = []
  for (const n of notes.data ?? []) {
    const coach = (n.coach_name as string) || 'your coach'
    const Coach = coach[0].toUpperCase() + coach.slice(1)
    const lesson = n.kind === 'lesson'
    const status = (n.status as string | undefined) ?? 'done'
    const isNew = (n.created_at as string) > notesSince
    if (status === 'cancelled' || (!isNew && status === 'planned')) continue
    items.push({
      id: 'note:' + n.id,
      kind: lesson ? 'lesson' : 'comment',
      title: !lesson ? `${Coach} commented on your round` : status === 'planned' ? `Lesson booked with ${coach}` : isNew ? `New lesson from ${coach}` : `${Coach} updated your lesson`,
      body: (status === 'planned' ? `${n.note_date}${n.lesson_time ? ' ' + n.lesson_time : ''}${n.title ? ' · ' + n.title : ''}` : (lesson ? (n.title as string) || (n.body as string) : (n.body as string)) || '').slice(0, 140),
      to: lesson ? '/coaching?tab=lessons' : '/coaching',
      at: n.updated_at as string,
    })
  }
  for (const d of drills.error ? [] : drills.data ?? []) {
    items.push({ id: 'drill:' + d.id, kind: 'drill', title: `New practice from ${(d.coach_name as string) || 'your coach'}`, body: (d.title as string) ?? '', to: '/coaching?tab=practice', at: d.created_at as string })
  }
  for (const r of reviews.error ? [] : reviews.data ?? []) {
    if (!r.feedback) continue
    items.push({ id: 'review:' + r.id + ':' + r.reviewed_at, kind: 'review', title: 'Your coach reviewed your practice', body: (r.feedback as string).slice(0, 140), to: '/coaching?tab=practice', at: r.reviewed_at as string })
  }
  for (const a of assessments.error ? [] : assessments.data ?? []) {
    items.push({ id: 'assessment:' + a.id, kind: 'assessment', title: `${a.kind === 'initial' ? 'Your first assessment' : 'New assessment'} from ${(a.coach_name as string) || 'your coach'}`, body: 'See your skill scores and what to work on next.', to: '/coaching?tab=progress', at: a.created_at as string })
  }

  // A pending request is not yet a student: the coach only gets a nudge to open Coaching and decide.
  const statusOf = (l: unknown) => (l as { status?: string }).status
  for (const l of links.data ?? []) {
    if (statusOf(l) === 'pending' && (l.created_at as string) > later(seen.base, seen.links)) {
      items.push({ id: 'request:' + l.student_id, kind: 'student', title: 'New student request', body: 'Someone asked to join your coaching. Open Coaching to approve or decline.', to: '/coaching', at: l.created_at as string, studentId: l.student_id as string })
    }
  }
  // Bookings: a coach is told about new requests and student cancellations; a student about the coach's answer.
  for (const b of bookings.error ? [] : bookings.data ?? []) {
    const when = new Date(b.starts_at as string).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    if (b.coach_id === uid) {
      if (b.status === 'requested' && (b.created_at as string) > later(seen.base, seen.links)) {
        items.push({ id: 'booking-request:' + b.id, kind: 'student', title: 'New lesson request', body: when, to: '/coaching/bookings', at: b.created_at as string, studentId: b.student_id as string })
      } else if (b.status === 'cancelled' && b.cancelled_by === 'student' && b.decided_at && (b.decided_at as string) > later(seen.base, seen.links)) {
        items.push({ id: 'booking-cancel:' + b.id, kind: 'student', title: 'A student cancelled', body: when, to: '/coaching/bookings', at: b.decided_at as string, studentId: b.student_id as string })
      }
    } else if (b.student_id === uid && b.decided_at && (b.decided_at as string) > later(seen.base, seen.notes)) {
      const title = b.status === 'confirmed' ? 'Lesson confirmed' : b.status === 'declined' ? 'Lesson request declined' : b.cancelled_by === 'coach' ? 'Lesson cancelled by your coach' : ''
      if (title) items.push({ id: 'booking:' + b.id + ':' + b.status, kind: 'lesson', title, body: when, to: '/coaching/bookings', at: b.decided_at as string })
    }
  }
  const linkRows = (links.data ?? []).filter(l => statusOf(l) !== 'pending' && statusOf(l) !== 'suspended')
  if (linkRows.length) {
    const ids = linkRows.map(l => l.student_id as string)
    // A student's rounds count from when they connected (or when this phone started watching).
    const since = (id: string, linkedAt: string) => later(later(seen.base, linkedAt), seen.students?.[id])
    const oldest = linkRows.map(l => since(l.student_id as string, l.created_at as string)).sort()[0]
    const [profiles, rounds, practice] = await Promise.all([
      sb.from('profiles').select('id, full_name').in('id', ids),
      sb.from('rounds').select('id, user_id, synced_at, data').in('user_id', ids).eq('status', 'complete').eq('deleted', false).gt('synced_at', oldest).order('synced_at', { ascending: false }).limit(40),
      sb.from('practice_logs').select('id, student_id, drill_id, made, attempts, created_at').eq('coach_id', uid).gt('created_at', oldest).order('created_at', { ascending: false }).limit(40),
    ])
    const name = (id: string) => ((profiles.data ?? []).find(p => p.id === id)?.full_name as string) || 'A student'
    for (const l of linkRows) {
      if (l.created_at > later(seen.base, seen.links)) {
        items.push({ id: 'link:' + l.student_id, kind: 'student', title: 'New student connected', body: `${name(l.student_id)} is now sharing their rounds with you.`, to: `/coaching/students/${l.student_id}`, at: l.created_at as string, studentId: l.student_id as string })
      }
    }
    for (const r of rounds.data ?? []) {
      const link = linkRows.find(l => l.student_id === r.user_id)
      if (!link || (r.synced_at as string) <= since(r.user_id as string, link.created_at as string)) continue
      const d = r.data as { courseName?: string; holes?: HoleScore[] }
      items.push({ id: 'round:' + r.id, kind: 'round', title: `${name(r.user_id)} finished a round`, body: scoreLine(d.courseName || 'Round', d.holes), to: `/coaching/students/${r.user_id}`, at: r.synced_at as string, studentId: r.user_id as string })
    }
    for (const l of practice.error ? [] : practice.data ?? []) {
      const link = linkRows.find(k => k.student_id === l.student_id)
      if (!link || (l.created_at as string) <= since(l.student_id as string, link.created_at as string)) continue
      const score = l.made != null && l.attempts ? ` · ${l.made} of ${l.attempts}` : ''
      items.push({ id: 'practice:' + l.id, kind: 'practice', title: `${name(l.student_id)} logged practice`, body: `Waiting for your review${score}`, to: `/coaching/students/${l.student_id}?tab=practice`, at: l.created_at as string, studentId: l.student_id as string })
    }
  }

  items.sort((a, b) => b.at.localeCompare(a.at))
  // Something may have been marked as seen while this was loading: honour it.
  const now = loadSeen(uid)
  const fresh = items.filter(i =>
    STUDENT_KINDS.includes(i.kind) ? i.at > later(now.base, now.notes)
    : i.kind === 'student' ? i.at > later(now.base, now.links) && i.at > (now.students?.[i.studentId!] ?? '')
    : i.at > (now.students?.[i.studentId!] ?? ''),
  )
  if (state.uid === uid) set({ uid, items: fresh })
}

/** Marks things as seen on this phone. */
export function markSeen(uid: string | null, what: { notes?: true; links?: true; student?: string; all?: true }) {
  if (!uid) return
  const s = loadSeen(uid)
  const now = new Date().toISOString()
  if (what.notes || what.all) s.notes = now
  if (what.links || what.all) s.links = now
  if (what.student) s.students = { ...s.students, [what.student]: now }
  if (what.all) s.students = Object.fromEntries([...new Set(state.items.filter(i => i.studentId).map(i => i.studentId!)), ...Object.keys(s.students ?? {})].map(id => [id, now]))
  saveSeen(uid, s)
  if (state.uid !== uid) return
  const keep = (i: AppNotice) => {
    if (what.all) return false
    if (what.notes && STUDENT_KINDS.includes(i.kind)) return false
    if (what.links && i.kind === 'student') return false
    if (what.student && i.studentId === what.student) return false
    return true
  }
  set({ uid, items: state.items.filter(keep) })
}

/** When `uid` last looked at lessons (before this visit), for "New" tags. */
export const notesSeenAt = (uid: string | null) => (uid ? later(loadSeen(uid).base, loadSeen(uid).notes) : '')

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => state

export function useNotices() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot)
  const perStudent: Record<string, number> = {}
  for (const i of s.items) if (i.studentId) perStudent[i.studentId] = (perStudent[i.studentId] ?? 0) + 1
  return { items: s.items, count: s.items.length, perStudent }
}
