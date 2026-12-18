import { supabase } from './supabase'
import { makeSampleRound } from './sample'
import type { Round } from './types'

export type NoteKind = 'lesson' | 'comment'
export type LessonStatus = 'planned' | 'done' | 'cancelled'

/** A lesson, or a comment on one round, written by a coach for one student. */
export interface CoachNote {
  id: string
  coachId: string
  studentId: string
  kind: NoteKind
  roundId: string | null
  /** YYYY-MM-DD */
  date: string
  /** Topic. */
  title: string
  /** What we worked on (lesson) or the comment text. */
  body: string
  /** Practice before the next lesson (free text). */
  homework: string
  coachName: string
  createdAt: string
  updatedAt: string
  status: LessonStatus
  /** HH:MM, optional */
  time: string | null
  durationMin: number | null
  skills: string[]
  observations: string
  swing: string
  corrections: string
  objectives: string
  /** A video link (https://…) or an upload ("media:<path>"). */
  videoBefore: string
  videoAfter: string
  packageId: string | null
}

/** A coaching programme: 5 or 10 sessions, or custom. */
export interface CoachPackage {
  id: string
  coachId: string
  studentId: string
  name: string
  sessions: number
  startDate: string
  expiresOn: string | null
  focus: string
  closed: boolean
  createdAt: string
}

export interface Assessment {
  id: string
  coachId: string
  studentId: string
  kind: 'initial' | 'progress'
  date: string
  /** Skill id → score 1–10. */
  scores: Record<string, number>
  handicap: number | null
  strengths: string
  improvements: string
  recommendations: string
  notes: string
  coachName: string
  createdAt: string
}

export type DrillCategory = 'putting' | 'short_game' | 'full_swing' | 'on_course' | 'fitness' | 'other'

export interface Drill {
  id: string
  coachId: string
  studentId: string
  lessonId: string | null
  title: string
  category: DrillCategory
  instructions: string
  checklist: string[]
  /** Demonstration video: link or upload. */
  demo: string
  /** Balls or tries per session (null = no score). */
  attempts: number | null
  /** Target to make per session. */
  goal: number | null
  perWeek: number
  dueDate: string | null
  done: boolean
  coachName: string
  createdAt: string
  updatedAt: string
}

export interface PracticeLog {
  id: string
  drillId: string
  studentId: string
  coachId: string
  date: string
  made: number | null
  attempts: number | null
  checklist: boolean[]
  /** Self-assessment 1–5. */
  rating: number | null
  note: string
  video: string
  feedback: string
  reviewedAt: string | null
  createdAt: string
}

/** Everything in one student's (or one coach's) coaching programme. */
export interface CoachingFile {
  notes: CoachNote[]
  packages: CoachPackage[]
  assessments: Assessment[]
  drills: Drill[]
  logs: PracticeLog[]
  /** True when the database has not had 006_coaching_programme.sql yet. */
  needsUpdate: boolean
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

/** Where a student–coach link stands: pending (waiting for the coach), approved, or suspended (paused by the coach). */
export type LinkStatus = 'pending' | 'approved' | 'suspended'

export interface MyCoach {
  id: string
  name: string
  homeClub: string
  linkedAt: string
  status: LinkStatus
}

/** A student as the coach sees them in the approval list (any status). */
export interface ClientEntry {
  id: string
  name: string
  homeClub: string
  requestedAt: string
  status: LinkStatus
  decidedAt: string | null
}

type Draft<T> = Omit<T, 'id' | 'coachId' | 'coachName' | 'createdAt' | 'updatedAt'> & { id?: string }
export type NoteDraft = Draft<CoachNote>
export type PackageDraft = Draft<CoachPackage>
export type AssessmentDraft = Draft<Assessment>
export type DrillDraft = Draft<Drill>
export type LogDraft = Omit<PracticeLog, 'id' | 'studentId' | 'coachId' | 'feedback' | 'reviewedAt' | 'createdAt'>

export interface CoachApi {
  /** True for the on-device preview with sample students (nothing is saved). */
  sample: boolean
  userId: string
  myCode(): Promise<string | null>
  newCode(): Promise<string>
  students(): Promise<Student[]>
  /** Declines a request or removes a student: ends the link. */
  removeStudent(id: string): Promise<void>
  /** Every student who has asked to join or is linked, in any state. */
  clients(): Promise<ClientEntry[]>
  /** Approve a request, pause (suspend) a student, or reactivate one. */
  setClientStatus(id: string, status: 'approved' | 'suspended'): Promise<void>
  notesFor(studentId: string): Promise<CoachNote[]>
  saveNote(n: NoteDraft): Promise<void>
  deleteNote(id: string): Promise<void>
  myCoaches(): Promise<MyCoach[]>
  linkCoach(code: string): Promise<MyCoach>
  stopSharing(coachId: string): Promise<void>
  myNotes(): Promise<CoachNote[]>
  /** Coach: one student's whole programme. */
  fileFor(studentId: string): Promise<CoachingFile>
  /** Coach: everything for all their students (dashboard). */
  coachFile(): Promise<CoachingFile>
  /** Student: their own programme, from all their coaches. */
  myFile(): Promise<CoachingFile>
  savePackage(p: PackageDraft): Promise<void>
  deletePackage(id: string): Promise<void>
  saveAssessment(a: AssessmentDraft): Promise<void>
  deleteAssessment(id: string): Promise<void>
  saveDrill(d: DrillDraft): Promise<string>
  deleteDrill(id: string): Promise<void>
  logPractice(l: LogDraft): Promise<void>
  deleteLog(id: string): Promise<void>
  reviewLog(id: string, feedback: string): Promise<void>
  /** Uploads a video or photo into the student's private folder; returns "media:<path>". */
  uploadMedia(studentId: string, file: File): Promise<string>
  /** A playable address for a link or an upload. */
  mediaUrl(ref: string): Promise<string>
  removeMedia(ref: string): Promise<void>
}

export const MEDIA_LIMIT = 50 * 1024 * 1024
export const isMedia = (ref: string) => ref.startsWith('media:')
export const UPDATE_MSG = 'This needs the new database update: run setup_all.sql (or 007_client_approval.sql) in Supabase (SQL Editor), then try again.'

export function blankNote(studentId: string, kind: NoteKind = 'lesson', roundId: string | null = null): NoteDraft {
  return { studentId, kind, roundId, date: today(), title: '', body: '', homework: '', status: 'done', time: null, durationMin: kind === 'lesson' ? 60 : null, skills: [], observations: '', swing: '', corrections: '', objectives: '', videoBefore: '', videoAfter: '', packageId: null }
}

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Errors from a database that has not had 006 run yet. */
const missingSchema = (e: { code?: string; message?: string } | null) =>
  !!e && (['PGRST204', 'PGRST205', '42P01', '42703'].includes(e.code ?? '') || /schema cache|does not exist/i.test(e.message ?? ''))

const fail = (e: { message: string; code?: string } | null) => {
  if (e) throw new Error(missingSchema(e) ? UPDATE_MSG : e.message)
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (v == null || v === '' ? null : Number(v))
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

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
  status: r.status === 'planned' || r.status === 'cancelled' ? r.status : 'done',
  time: (r.lesson_time as string | null) ?? null,
  durationMin: num(r.duration_min),
  skills: arr<string>(r.skills),
  observations: str(r.observations),
  swing: str(r.swing),
  corrections: str(r.corrections),
  objectives: str(r.objectives),
  videoBefore: str(r.video_before),
  videoAfter: str(r.video_after),
  packageId: (r.package_id as string | null) ?? null,
})

const packageFromRow = (r: Record<string, unknown>): CoachPackage => ({
  id: r.id as string, coachId: r.coach_id as string, studentId: r.student_id as string, name: str(r.name), sessions: Number(r.sessions),
  startDate: r.start_date as string, expiresOn: (r.expires_on as string | null) ?? null, focus: str(r.focus), closed: !!r.closed, createdAt: r.created_at as string,
})
const assessmentFromRow = (r: Record<string, unknown>): Assessment => ({
  id: r.id as string, coachId: r.coach_id as string, studentId: r.student_id as string, kind: r.kind === 'initial' ? 'initial' : 'progress', date: r.assessed_on as string,
  scores: (r.scores && typeof r.scores === 'object' ? r.scores : {}) as Record<string, number>, handicap: num(r.handicap), strengths: str(r.strengths), improvements: str(r.improvements),
  recommendations: str(r.recommendations), notes: str(r.notes), coachName: str(r.coach_name), createdAt: r.created_at as string,
})
const drillFromRow = (r: Record<string, unknown>): Drill => ({
  id: r.id as string, coachId: r.coach_id as string, studentId: r.student_id as string, lessonId: (r.lesson_id as string | null) ?? null, title: str(r.title),
  category: (r.category as DrillCategory) ?? 'other', instructions: str(r.instructions), checklist: arr<string>(r.checklist), demo: str(r.demo), attempts: num(r.attempts), goal: num(r.goal),
  perWeek: Number(r.per_week ?? 3), dueDate: (r.due_date as string | null) ?? null, done: !!r.done, coachName: str(r.coach_name), createdAt: r.created_at as string, updatedAt: r.updated_at as string,
})
const logFromRow = (r: Record<string, unknown>): PracticeLog => ({
  id: r.id as string, drillId: r.drill_id as string, studentId: r.student_id as string, coachId: r.coach_id as string, date: r.log_date as string, made: num(r.made), attempts: num(r.attempts),
  checklist: arr<boolean>(r.checklist), rating: num(r.rating), note: str(r.note), video: str(r.video), feedback: str(r.feedback), reviewedAt: (r.reviewed_at as string | null) ?? null, createdAt: r.created_at as string,
})

const noteRow = (n: NoteDraft) => ({
  id: n.id ?? crypto.randomUUID(), student_id: n.studentId, kind: n.kind, round_id: n.roundId, note_date: n.date, title: n.title.slice(0, 120), body: n.body.slice(0, 5000), homework: n.homework.slice(0, 2000),
  status: n.kind === 'comment' ? 'done' : n.status, lesson_time: n.time || null, duration_min: n.durationMin, skills: n.skills.slice(0, 20), observations: n.observations.slice(0, 3000), swing: n.swing.slice(0, 3000),
  corrections: n.corrections.slice(0, 3000), objectives: n.objectives.slice(0, 2000), video_before: n.videoBefore, video_after: n.videoAfter, package_id: n.packageId,
})
/** A plain comment only uses the columns from before 006, so it still saves on an older database. */
const isPlainComment = (n: NoteDraft) => n.kind === 'comment'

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
      let { data: links, error } = await sb.from('coach_links').select('student_id, created_at').eq('coach_id', userId).eq('status', 'approved')
      // A database that has not had 007_client_approval.sql yet has no status column: every link counts as approved.
      if (error && missingSchema(error)) ({ data: links, error } = await sb.from('coach_links').select('student_id, created_at').eq('coach_id', userId))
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
    async clients() {
      const { data, error } = await sb.rpc('coach_clients')
      fail(error)
      return ((data ?? []) as Record<string, string | null>[]).map(r => ({
        id: r.student_id as string,
        name: r.full_name || 'Student (no name yet)',
        homeClub: r.home_club ?? '',
        requestedAt: r.requested_at as string,
        status: r.status as LinkStatus,
        decidedAt: r.decided_at,
      }))
    },
    async setClientStatus(id, status) {
      const { error } = await sb.rpc('set_client_status', { p_student: id, p_status: status })
      fail(error)
    },
    async notesFor(studentId) {
      const { data, error } = await sb.from('coach_notes').select('*').eq('student_id', studentId).eq('coach_id', userId).order('note_date', { ascending: false })
      fail(error)
      return (data ?? []).map(noteFromRow).sort(byNewest)
    },
    async saveNote(n) {
      const row = noteRow(n)
      const { status: _s, lesson_time: _t, duration_min: _d, skills: _k, observations: _o, swing: _w, corrections: _c, objectives: _j, video_before: _b, video_after: _a, package_id: _p, ...old } = row
      const { error } = await sb.from('coach_notes').upsert(isPlainComment(n) ? old : row)
      fail(error)
    },
    async deleteNote(id) {
      const { error } = await sb.from('coach_notes').delete().eq('id', id)
      fail(error)
    },
    async myCoaches() {
      const { data, error } = await sb.rpc('my_coaches')
      fail(error)
      return ((data ?? []) as Record<string, string>[]).map(r => ({ id: r.coach_id, name: r.full_name || 'Coach', homeClub: r.home_club, linkedAt: r.linked_at, status: (r.status as LinkStatus) ?? 'approved' }))
    },
    async linkCoach(code) {
      const { data, error } = await sb.rpc('link_coach', { coach_code: code })
      fail(error)
      const r = ((data ?? []) as Record<string, string>[])[0]
      return { id: r.coach_id, name: r.full_name || 'Coach', homeClub: '', linkedAt: new Date().toISOString(), status: (r.status as LinkStatus) ?? 'approved' }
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
    fileFor: studentId => loadFile({ coach_id: userId, student_id: studentId }),
    coachFile: () => loadFile({ coach_id: userId }),
    myFile: () => loadFile({ student_id: userId }),
    async savePackage(p) {
      const { error } = await sb.from('coaching_packages').upsert({ id: p.id ?? crypto.randomUUID(), student_id: p.studentId, name: p.name.slice(0, 80), sessions: p.sessions, start_date: p.startDate, expires_on: p.expiresOn || null, focus: p.focus.slice(0, 1000), closed: p.closed })
      fail(error)
    },
    async deletePackage(id) {
      fail((await sb.from('coaching_packages').delete().eq('id', id)).error)
    },
    async saveAssessment(a) {
      const scores = Object.fromEntries(Object.entries(a.scores).filter(([, v]) => v >= 1 && v <= 10))
      const { error } = await sb.from('player_assessments').upsert({ id: a.id ?? crypto.randomUUID(), student_id: a.studentId, kind: a.kind, assessed_on: a.date, scores, handicap: a.handicap, strengths: a.strengths.slice(0, 2000), improvements: a.improvements.slice(0, 2000), recommendations: a.recommendations.slice(0, 2000), notes: a.notes.slice(0, 3000) })
      fail(error)
    },
    async deleteAssessment(id) {
      fail((await sb.from('player_assessments').delete().eq('id', id)).error)
    },
    async saveDrill(d) {
      const id = d.id ?? crypto.randomUUID()
      const { error } = await sb.from('practice_drills').upsert({ id, student_id: d.studentId, lesson_id: d.lessonId, title: d.title.slice(0, 120), category: d.category, instructions: d.instructions.slice(0, 2000), checklist: d.checklist.filter(Boolean).slice(0, 12), demo: d.demo, attempts: d.attempts, goal: d.goal, per_week: d.perWeek, due_date: d.dueDate || null, done: d.done })
      fail(error)
      return id
    },
    async deleteDrill(id) {
      fail((await sb.from('practice_drills').delete().eq('id', id)).error)
    },
    async logPractice(l) {
      const { error } = await sb.from('practice_logs').insert({ id: crypto.randomUUID(), drill_id: l.drillId, log_date: l.date, made: l.made, attempts: l.attempts, checklist: l.checklist, rating: l.rating, note: l.note.slice(0, 500), video: l.video })
      fail(error)
    },
    async deleteLog(id) {
      fail((await sb.from('practice_logs').delete().eq('id', id)).error)
    },
    async reviewLog(id, feedback) {
      fail((await sb.rpc('review_practice', { p_log: id, p_feedback: feedback.slice(0, 1000) })).error)
    },
    async uploadMedia(studentId, file) {
      if (file.size > MEDIA_LIMIT) throw new Error('That file is over 50 MB. Trim the video or record a shorter clip.')
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4'
      const path = `${studentId}/${crypto.randomUUID()}.${ext}`
      const { error } = await sb.storage.from('coaching-media').upload(path, file, { contentType: file.type || 'video/mp4', upsert: false })
      if (error) throw new Error(/bucket/i.test(error.message) ? UPDATE_MSG : error.message)
      return 'media:' + path
    },
    async mediaUrl(ref) {
      if (!isMedia(ref)) return ref
      const { data, error } = await sb.storage.from('coaching-media').createSignedUrl(ref.slice(6), 3600)
      if (error || !data) throw new Error(error?.message ?? 'Video not found.')
      return data.signedUrl
    },
    async removeMedia(ref) {
      if (isMedia(ref)) await sb.storage.from('coaching-media').remove([ref.slice(6)])
    },
  }

  async function loadFile(by: Record<string, string>) {
    const q = (table: string) => {
      let x = sb.from(table).select('*')
      for (const [k, v] of Object.entries(by)) x = x.eq(k, v)
      return x.limit(3000)
    }
    const res = await Promise.all([q('coach_notes'), q('coaching_packages'), q('player_assessments'), q('practice_drills'), q('practice_logs')])
    fail(res[0].error)
    let needsUpdate = false
    const rows = (i: number) => {
      const e = res[i].error
      if (e && missingSchema(e)) needsUpdate = true
      else fail(e)
      return (res[i].data ?? []) as Record<string, unknown>[]
    }
    const file: CoachingFile = {
      notes: rows(0).map(noteFromRow).sort(byNewest),
      packages: rows(1).map(packageFromRow).sort((a, b) => b.startDate.localeCompare(a.startDate)),
      assessments: rows(2).map(assessmentFromRow).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      drills: rows(3).map(drillFromRow).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      logs: rows(4).map(logFromRow).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      needsUpdate,
    }
    return file
  }
}

/* ---------- Sample preview: made-up students kept in memory only ---------- */

type SampleState = { code: string; students: Student[]; file: CoachingFile; media: Map<string, string> }
let sampleState: SampleState | null = null

function makeSampleState(): SampleState {
  const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString()
  const d = (n: number) => {
    const t = new Date(Date.now() - n * 86400000)
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  }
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
  const base = { coachId: 'sample-coach', coachName: 'You (sample)' }
  const lesson = (id: string, studentId: string, ago: number, title: string, body: string, more: Partial<CoachNote> = {}): CoachNote => ({
    ...base, ...blankNote(studentId), id, date: d(ago), title, body, createdAt: day(Math.max(ago, 0)), updatedAt: day(Math.max(ago, 0)), ...more,
  } as CoachNote)
  const notes: CoachNote[] = [
    lesson('sl0', 'sample-a', -3, 'Wedge distances: check-up', '', { status: 'planned', time: '09:00', packageId: 'sp1' }),
    lesson('sn1', 'sample-a', 5, 'Wedge distances', 'Worked on three-quarter swings with the 52° and 56°.', { homework: 'Ladder drill, 30 balls, three times this week.', skills: ['Wedges', 'Distance control'], observations: 'Good rhythm; lands short when he decelerates.', swing: 'Arms run ahead of the body on shorter swings.', corrections: 'Turn through with the chest; same tempo for every length.', objectives: 'Carry 50/60/70 yd within 5 yd.', time: '09:00', packageId: 'sp1' }),
    lesson('sl3', 'sample-a', 12, 'Putting: start line', 'Gate drill, then 20-footers for pace.', { skills: ['Putting'], observations: 'Face slightly open at impact.', corrections: 'Ball a touch forward; quiet wrists.', objectives: '8 of 10 through the gate from 6 ft.', packageId: 'sp1' }),
    lesson('sn2', 'sample-a', 19, 'Driver set-up', 'Ball a little further forward; wider stance.', { skills: ['Driving', 'Set-up'], swing: 'Steep downswing, out-to-in path.', corrections: 'Tilt away from target at address.', objectives: 'Find 9 of 14 fairways on the range test.', packageId: 'sp1' }),
    lesson('sl1', 'sample-a', 33, 'First lesson: full assessment', 'Went through every club and the short game.', { skills: ['Assessment'], objectives: 'Fix set-up first, then wedges.', packageId: 'sp1' }),
    lesson('sn3', 'sample-b', 8, 'Putting: start line', 'Gate drill from 6 feet.', { homework: 'Gate drill, 20 putts a day.', skills: ['Putting'], packageId: 'sp2' }),
    lesson('sl4', 'sample-b', 30, 'Bunker basics', 'Open face, splash the sand.', { skills: ['Bunker'], packageId: 'sp2' }),
  ]
  const packages: CoachPackage[] = [
    { ...base, id: 'sp1', studentId: 'sample-a', name: '10-session programme', sessions: 10, startDate: d(34), expiresOn: d(-150), focus: 'Lower scoring through wedges and putting; handicap under 7.', closed: false, createdAt: day(34) },
    { ...base, id: 'sp2', studentId: 'sample-b', name: '5-session programme', sessions: 5, startDate: d(80), expiresOn: d(-10), focus: 'Short game basics.', closed: false, createdAt: day(80) },
  ]
  const assessments: Assessment[] = [
    { ...base, id: 'sa1', studentId: 'sample-a', kind: 'initial', date: d(34), scores: { driving: 5, irons: 6, short_game: 4, bunker: 4, putting: 5, course: 6, mental: 6, fitness: 7 }, handicap: 10.2, strengths: 'Good tempo; fit and keen.', improvements: 'Wedge distance control; start line on short putts.', recommendations: 'Two short-game sessions a week.', notes: '', createdAt: day(34) },
    { ...base, id: 'sa2', studentId: 'sample-a', kind: 'progress', date: d(4), scores: { driving: 6, irons: 6, short_game: 6, bunker: 5, putting: 7, course: 6, mental: 7, fitness: 7 }, handicap: 8.4, strengths: 'Putting much better; wedges more consistent.', improvements: 'Driver accuracy under pressure.', recommendations: 'Keep wedge ladder; add the fairway-finder drill.', notes: '', createdAt: day(4) },
    { ...base, id: 'sa3', studentId: 'sample-b', kind: 'initial', date: d(80), scores: { driving: 4, irons: 4, short_game: 3, bunker: 2, putting: 4, course: 4, mental: 5, fitness: 6 }, handicap: 19.5, strengths: 'Long hitter.', improvements: 'Short game and bunkers.', recommendations: 'Chip and putt practice daily.', notes: '', createdAt: day(80) },
  ]
  const drill = (id: string, studentId: string, ago: number, more: Partial<Drill>): Drill => ({
    ...base, id, studentId, lessonId: null, title: '', category: 'other', instructions: '', checklist: [], demo: '', attempts: null, goal: null, perWeek: 3, dueDate: null, done: false, createdAt: day(ago), updatedAt: day(ago), ...more,
  })
  const drills: Drill[] = [
    drill('sd1', 'sample-a', 5, { lessonId: 'sn1', title: 'Wedge ladder 50–60–70 yd', category: 'full_swing', instructions: 'Hit 5 balls to each of 50, 60 and 70 yd, then back down. Count balls that land within 5 yd of the target.', checklist: ['Warm up 10 balls', 'Same tempo for every length', 'Write down the carries'], attempts: 30, goal: 20, perWeek: 3 }),
    drill('sd2', 'sample-a', 12, { lessonId: 'sl3', title: 'Gate drill (6 ft)', category: 'putting', instructions: 'Two tees just wider than the ball, 10 cm in front of it. Count putts that pass the gate and drop.', checklist: ['Set the gate', '20 putts'], attempts: 20, goal: 16, perWeek: 4 }),
    drill('sd3', 'sample-a', 30, { title: 'Set-up checklist in the mirror', category: 'full_swing', perWeek: 7, done: true }),
    drill('sd4', 'sample-b', 8, { lessonId: 'sn3', title: 'Gate drill (6 ft)', category: 'putting', instructions: 'Count putts that pass the gate and drop.', attempts: 20, goal: 14, perWeek: 7 }),
  ]
  const log = (id: string, drillId: string, studentId: string, ago: number, made: number | null, attempts: number | null, more: Partial<PracticeLog> = {}): PracticeLog => ({
    id, drillId, studentId, coachId: 'sample-coach', date: d(ago), made, attempts, checklist: [], rating: 3, note: '', video: '', feedback: '', reviewedAt: null, createdAt: day(ago), ...more,
  })
  const logs: PracticeLog[] = [
    log('sg1', 'sd1', 'sample-a', 0, 22, 30, { rating: 4, note: '70 yd felt easy today.', checklist: [true, true, false] }),
    log('sg2', 'sd2', 'sample-a', 1, 17, 20, { rating: 4 }),
    log('sg3', 'sd1', 'sample-a', 2, 18, 30, { rating: 3, note: 'Kept coming up short at 50.', feedback: 'Same speed back and through. Better.', reviewedAt: day(1) }),
    log('sg4', 'sd2', 'sample-a', 3, 15, 20, { feedback: 'Watch the face at impact.', reviewedAt: day(2) }),
    log('sg5', 'sd2', 'sample-a', 8, 13, 20, { reviewedAt: day(7) }),
    log('sg6', 'sd1', 'sample-a', 9, 15, 30, { reviewedAt: day(8) }),
    log('sg7', 'sd2', 'sample-a', 11, 12, 20, { reviewedAt: day(10) }),
    log('sg8', 'sd4', 'sample-b', 1, 11, 20, { rating: 2, note: 'Pulled a lot.' }),
    log('sg9', 'sd4', 'sample-b', 4, 9, 20),
  ]
  return { code: 'SAMPLE', students, file: { notes, packages, assessments, drills, logs, needsUpdate: false }, media: new Map() }
}

export function sampleCoach(): CoachApi {
  sampleState ??= makeSampleState()
  const s = sampleState
  const f = s.file
  const wait = <T,>(v: T) => new Promise<T>(r => setTimeout(() => r(structuredClone(v)), 120))
  const now = () => new Date().toISOString()
  const upsert = <T extends { id: string }>(list: T[], item: T) => [item, ...list.filter(x => x.id !== item.id)]
  const pick = (studentId?: string): CoachingFile => {
    const by = <T extends { studentId: string }>(l: T[]) => (studentId ? l.filter(x => x.studentId === studentId) : l)
    return { notes: by(f.notes).sort(byNewest), packages: by(f.packages), assessments: by(f.assessments).sort((a, b) => b.date.localeCompare(a.date)), drills: by(f.drills).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), logs: by(f.logs).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), needsUpdate: false }
  }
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
    clients: () => wait(s.students.map(x => ({ id: x.id, name: x.name, homeClub: x.homeClub, requestedAt: x.linkedAt, status: 'approved' as const, decidedAt: null }))),
    setClientStatus: () => Promise.reject(new Error('The sample preview cannot approve students.')),
    notesFor: studentId => wait(f.notes.filter(n => n.studentId === studentId).sort(byNewest)),
    saveNote: async n => {
      const old = f.notes.find(x => x.id === n.id)
      f.notes = upsert(f.notes, { ...n, id: n.id ?? crypto.randomUUID(), coachId: 'sample-coach', coachName: 'You (sample)', createdAt: old?.createdAt ?? now(), updatedAt: now() })
      await wait(null)
    },
    deleteNote: async id => {
      f.notes = f.notes.filter(x => x.id !== id)
      f.drills = f.drills.map(x => (x.lessonId === id ? { ...x, lessonId: null } : x))
      await wait(null)
    },
    myCoaches: () => wait([]),
    linkCoach: () => Promise.reject(new Error('The sample preview has no coach to link to.')),
    stopSharing: () => wait(undefined),
    myNotes: () => wait([]),
    fileFor: studentId => wait(pick(studentId)),
    coachFile: () => wait(pick()),
    myFile: () => wait({ notes: [], packages: [], assessments: [], drills: [], logs: [], needsUpdate: false }),
    savePackage: async p => {
      const old = f.packages.find(x => x.id === p.id)
      f.packages = upsert(f.packages, { ...p, id: p.id ?? crypto.randomUUID(), coachId: 'sample-coach', createdAt: old?.createdAt ?? now() })
      await wait(null)
    },
    deletePackage: async id => {
      f.packages = f.packages.filter(x => x.id !== id)
      f.notes = f.notes.map(n => (n.packageId === id ? { ...n, packageId: null } : n))
      await wait(null)
    },
    saveAssessment: async a => {
      const old = f.assessments.find(x => x.id === a.id)
      f.assessments = upsert(f.assessments, { ...a, id: a.id ?? crypto.randomUUID(), coachId: 'sample-coach', coachName: 'You (sample)', createdAt: old?.createdAt ?? now() })
      await wait(null)
    },
    deleteAssessment: async id => {
      f.assessments = f.assessments.filter(x => x.id !== id)
      await wait(null)
    },
    saveDrill: async dr => {
      const id = dr.id ?? crypto.randomUUID()
      const old = f.drills.find(x => x.id === id)
      f.drills = upsert(f.drills, { ...dr, id, coachId: 'sample-coach', coachName: 'You (sample)', createdAt: old?.createdAt ?? now(), updatedAt: now() })
      await wait(null)
      return id
    },
    deleteDrill: async id => {
      f.drills = f.drills.filter(x => x.id !== id)
      f.logs = f.logs.filter(x => x.drillId !== id)
      await wait(null)
    },
    logPractice: async () => Promise.reject(new Error('In the sample preview only the coach side can be tried.')),
    deleteLog: async id => {
      f.logs = f.logs.filter(x => x.id !== id)
      await wait(null)
    },
    reviewLog: async (id, feedback) => {
      f.logs = f.logs.map(x => (x.id === id ? { ...x, feedback, reviewedAt: now() } : x))
      await wait(null)
    },
    uploadMedia: async (_studentId, file) => {
      if (file.size > MEDIA_LIMIT) throw new Error('That file is over 50 MB. Trim the video or record a shorter clip.')
      const ref = 'media:sample/' + crypto.randomUUID()
      s.media.set(ref, URL.createObjectURL(file))
      return ref
    },
    mediaUrl: async ref => (isMedia(ref) ? (s.media.get(ref) ?? Promise.reject(new Error('Sample videos are not kept after the preview closes.'))) : ref),
    removeMedia: async ref => {
      s.media.delete(ref)
    },
  }
}

/** For tests and "Leave preview": start the sample again from scratch. */
export const resetSampleCoach = () => {
  sampleState = null
}
