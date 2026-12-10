import { supabase } from './supabase'
import { makeSampleRound } from './sample'
import type { Round } from './types'

export type NoteKind = 'lesson' | 'comment'

/** A lesson, or a comment on one round, written by a coach for one student. */
export interface CoachNote {
  id: string
  coachId: string
  studentId: string
  kind: NoteKind
  roundId: string | null
  /** YYYY-MM-DD */
  date: string
  title: string
  body: string
  homework: string
  coachName: string
  createdAt: string
  updatedAt: string
}

export interface Student {
  id: string
  name: string
  handicap: number | null
  homeClub: string
  linkedAt: string
  /** Rounds the student's phone has synced (newest first, deleted ones left out). */
  rounds: Round[]
  sample?: boolean
}

export interface MyCoach {
  id: string
  name: string
  homeClub: string
  linkedAt: string
}

export type NoteDraft = Pick<CoachNote, 'studentId' | 'kind' | 'roundId' | 'date' | 'title' | 'body' | 'homework'> & { id?: string }

export interface CoachApi {
  /** True for the on-device preview with sample students (nothing is saved). */
  sample: boolean
  userId: string
  myCode(): Promise<string | null>
  newCode(): Promise<string>
  students(): Promise<Student[]>
  removeStudent(id: string): Promise<void>
  notesFor(studentId: string): Promise<CoachNote[]>
  saveNote(n: NoteDraft): Promise<void>
  deleteNote(id: string): Promise<void>
  myCoaches(): Promise<MyCoach[]>
  linkCoach(code: string): Promise<MyCoach>
  stopSharing(coachId: string): Promise<void>
  myNotes(): Promise<CoachNote[]>
}

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message)
}

const noteFromRow = (r: Record<string, unknown>): CoachNote => ({
  id: r.id as string,
  coachId: r.coach_id as string,
  studentId: r.student_id as string,
  kind: r.kind === 'comment' ? 'comment' : 'lesson',
  roundId: (r.round_id as string | null) ?? null,
  date: r.note_date as string,
  title: (r.title as string) ?? '',
  body: (r.body as string) ?? '',
  homework: (r.homework as string) ?? '',
  coachName: (r.coach_name as string) ?? '',
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

const byNewest = (a: CoachNote, b: CoachNote) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)

/** Coaching through the cloud. Row Level Security on the server decides what each person can see. */
export function cloudCoach(userId: string): CoachApi {
  const sb = supabase!
  return {
    sample: false,
    userId,
    async myCode() {
      const { data, error } = await sb.from('coach_codes').select('code').eq('coach_id', userId).maybeSingle()
      fail(error)
      return (data?.code as string | undefined) ?? null
    },
    async newCode() {
      const { data, error } = await sb.rpc('new_coach_code')
      fail(error)
      return data as string
    },
    async students() {
      const { data: links, error } = await sb.from('coach_links').select('student_id, created_at').eq('coach_id', userId)
      fail(error)
      const ids = (links ?? []).map(l => l.student_id as string)
      if (!ids.length) return []
      const [{ data: profiles, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
        sb.from('profiles').select('id, full_name, handicap, home_club').in('id', ids),
        sb.from('rounds').select('id, user_id, data, deleted, updated_at').in('user_id', ids).eq('deleted', false).order('played_at', { ascending: false }).limit(2000),
      ])
      fail(e1)
      fail(e2)
      return (links ?? []).map(l => {
        const p = profiles?.find(x => x.id === l.student_id)
        return {
          id: l.student_id as string,
          name: (p?.full_name as string) || 'Student (no name yet)',
          handicap: p?.handicap == null ? null : Number(p.handicap),
          homeClub: (p?.home_club as string) ?? '',
          linkedAt: l.created_at as string,
          rounds: (rows ?? []).filter(r => r.user_id === l.student_id).map(r => ({ ...(r.data as Round), id: r.id as string, deleted: false, updatedAt: r.updated_at as string })),
        }
      })
    },
    async removeStudent(id) {
      const { error } = await sb.from('coach_links').delete().eq('coach_id', userId).eq('student_id', id)
      fail(error)
    },
    async notesFor(studentId) {
      const { data, error } = await sb.from('coach_notes').select('*').eq('student_id', studentId).eq('coach_id', userId).order('note_date', { ascending: false })
      fail(error)
      return (data ?? []).map(noteFromRow).sort(byNewest)
    },
    async saveNote(n) {
      const row = { id: n.id ?? crypto.randomUUID(), student_id: n.studentId, kind: n.kind, round_id: n.roundId, note_date: n.date, title: n.title.slice(0, 120), body: n.body.slice(0, 5000), homework: n.homework.slice(0, 2000) }
      const { error } = await sb.from('coach_notes').upsert(row)
      fail(error)
    },
    async deleteNote(id) {
      const { error } = await sb.from('coach_notes').delete().eq('id', id)
      fail(error)
    },
    async myCoaches() {
      const { data, error } = await sb.rpc('my_coaches')
      fail(error)
      return ((data ?? []) as Record<string, string>[]).map(r => ({ id: r.coach_id, name: r.full_name || 'Coach', homeClub: r.home_club, linkedAt: r.linked_at }))
    },
    async linkCoach(code) {
      const { data, error } = await sb.rpc('link_coach', { coach_code: code })
      fail(error)
      const r = ((data ?? []) as Record<string, string>[])[0]
      return { id: r.coach_id, name: r.full_name || 'Coach', homeClub: '', linkedAt: new Date().toISOString() }
    },
    async stopSharing(coachId) {
      const { error } = await sb.from('coach_links').delete().eq('coach_id', coachId).eq('student_id', userId)
      fail(error)
    },
    async myNotes() {
      const { data, error } = await sb.from('coach_notes').select('*').eq('student_id', userId).order('note_date', { ascending: false })
      fail(error)
      return (data ?? []).map(noteFromRow).sort(byNewest)
    },
  }
}

/* ---------- Sample preview: made-up students kept in memory only ---------- */

let sampleState: { code: string; students: Student[]; notes: CoachNote[] } | null = null

function makeSampleState() {
  const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString()
  const mk = (id: string, name: string, handicap: number, seed: number, every: number) => ({
    id,
    name,
    handicap,
    homeClub: 'Sample Club',
    linkedAt: day(120),
    sample: true,
    rounds: Array.from({ length: 9 }, (_, i) => makeSampleRound(seed + i * 7, 3 + i * every, i === 4 ? 9 : 18)).sort((a, b) => b.playedAt.localeCompare(a.playedAt)),
  })
  const students = [mk('sample-a', 'Student A (sample)', 8.4, 501, 6), mk('sample-b', 'Student B (sample)', 18.2, 733, 9), mk('sample-c', 'Student C (sample)', 26, 911, 12)]
  const d = (n: number) => day(n).slice(0, 10)
  const note = (id: string, studentId: string, date: string, title: string, body: string, homework: string): CoachNote => ({
    id, coachId: 'sample-coach', studentId, kind: 'lesson', roundId: null, date, title, body, homework, coachName: 'You (sample)', createdAt: date, updatedAt: date,
  })
  return {
    code: 'SAMPLE',
    students,
    notes: [
      note('sn1', 'sample-a', d(5), 'Wedge distances', 'Worked on three-quarter swings with the 52° and 56°.', 'Ladder drill, 30 balls, three times this week.'),
      note('sn2', 'sample-a', d(19), 'Driver set-up', 'Ball a little further forward; wider stance.', ''),
      note('sn3', 'sample-b', d(8), 'Putting: start line', 'Gate drill from 6 feet.', 'Gate drill, 20 putts a day.'),
    ],
  }
}

export function sampleCoach(): CoachApi {
  sampleState ??= makeSampleState()
  const s = sampleState
  const wait = <T,>(v: T) => new Promise<T>(r => setTimeout(() => r(structuredClone(v)), 120))
  return {
    sample: true,
    userId: 'sample-coach',
    myCode: () => wait(s.code),
    newCode: async () => {
      s.code = 'SAMPLE'
      return wait(s.code)
    },
    students: () => wait(s.students),
    removeStudent: async id => {
      s.students = s.students.filter(x => x.id !== id)
      await wait(null)
    },
    notesFor: studentId => wait(s.notes.filter(n => n.studentId === studentId).sort(byNewest)),
    saveNote: async n => {
      const now = new Date().toISOString()
      const old = s.notes.find(x => x.id === n.id)
      const next: CoachNote = { ...n, id: n.id ?? crypto.randomUUID(), coachId: 'sample-coach', coachName: 'You (sample)', createdAt: old?.createdAt ?? now, updatedAt: now }
      s.notes = [next, ...s.notes.filter(x => x.id !== next.id)]
      await wait(null)
    },
    deleteNote: async id => {
      s.notes = s.notes.filter(x => x.id !== id)
      await wait(null)
    },
    myCoaches: () => wait([]),
    linkCoach: () => Promise.reject(new Error('The sample preview has no coach to link to.')),
    stopSharing: () => wait(undefined),
    myNotes: () => wait([]),
  }
}

/** For tests and "Leave preview": start the sample again from scratch. */
export const resetSampleCoach = () => {
  sampleState = null
}
