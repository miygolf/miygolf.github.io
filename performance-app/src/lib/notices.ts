import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import type { HoleScore } from './types'

/**
 * "What's new" for coaching, shown inside the app:
 *   student — new lessons and round comments from their coaches;
 *   coach   — newly connected students and rounds their students finished.
 * "Seen" times are kept on this phone, per account.
 */

export type NoticeKind = 'lesson' | 'comment' | 'student' | 'round'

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
  const [notes, links] = await Promise.all([
    sb.from('coach_notes').select('id, kind, title, body, coach_name, created_at').eq('student_id', uid).gt('created_at', later(seen.base, seen.notes)).order('created_at', { ascending: false }).limit(20),
    sb.from('coach_links').select('student_id, created_at').eq('coach_id', uid),
  ])
  if (notes.error || links.error) return // offline or not set up: keep what we had

  const items: AppNotice[] = []
  for (const n of notes.data ?? []) {
    const coach = (n.coach_name as string) || 'your coach'
    const lesson = n.kind === 'lesson'
    items.push({
      id: 'note:' + n.id,
      kind: lesson ? 'lesson' : 'comment',
      title: lesson ? `New lesson from ${coach}` : `${coach[0].toUpperCase() + coach.slice(1)} commented on your round`,
      body: ((lesson ? (n.title as string) || (n.body as string) : (n.body as string)) || '').slice(0, 140),
      to: '/coaching',
      at: n.created_at as string,
    })
  }

  const linkRows = links.data ?? []
  if (linkRows.length) {
    const ids = linkRows.map(l => l.student_id as string)
    // A student's rounds count from when they connected (or when this phone started watching).
    const since = (id: string, linkedAt: string) => later(later(seen.base, linkedAt), seen.students?.[id])
    const oldest = linkRows.map(l => since(l.student_id as string, l.created_at as string)).sort()[0]
    const [profiles, rounds] = await Promise.all([
      sb.from('profiles').select('id, full_name').in('id', ids),
      sb.from('rounds').select('id, user_id, synced_at, data').in('user_id', ids).eq('status', 'complete').eq('deleted', false).gt('synced_at', oldest).order('synced_at', { ascending: false }).limit(40),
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
  }

  items.sort((a, b) => b.at.localeCompare(a.at))
  // Something may have been marked as seen while this was loading: honour it.
  const now = loadSeen(uid)
  const fresh = items.filter(i =>
    i.kind === 'lesson' || i.kind === 'comment' ? i.at > later(now.base, now.notes)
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
    if (what.notes && (i.kind === 'lesson' || i.kind === 'comment')) return false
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
