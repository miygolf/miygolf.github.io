/* The shapes stored in the database. */
import type { Drawing, Level, Miss, Positions, Report, View, Club } from '../analysis/types.ts'
import type { Saved } from './db.ts'
export interface AnalysisRow { id: string; user_id: string; swung_at: string; view: View; club: Club; score: number | null; confidence: number; report: Report; anchors: Positions & { ar: number }; drawings: Drawing[]; note: string; media_path: string; shared: boolean; review_asked_at: string | null; reviewed_at: string | null }
export interface Review { analysis_id: string; coach_id?: string; student_id: string; published: boolean; verdict: 'agree' | 'adjusted'; focus: string; hidden_faults: string[]; advice: Record<string, string>; comment: string; drawings: Drawing[]; coach_name?: string; updated_at?: string }
export interface Programme { id: string; student_id: string; title: string; goal: string; weeks: number; starts_on: string; status: 'active' | 'done'; created_at?: string }
export interface Assignment { id: string; student_id: string; programme_id: string | null; analysis_id: string | null; drill: string; note: string; reps: string; per_week: number; status: 'active' | 'done'; created_at?: string }
export interface Practice { id: string; drill: string; assignment_id: string | null; done_on: string; feel: number | null; note: string }
export interface Me { level: Level; mobility: 'normal' | 'limited'; miss: Miss | null; goal: string; name: string }
export interface Golfer { student_id: string; full_name: string; status: 'pending' | 'approved' | 'suspended'; requested_at: string }

export const toRow = (s: Saved, user: string) => ({
  id: s.id, user_id: user, swung_at: new Date(s.at).toISOString(), view: s.view, club: s.club, score: s.report.score, confidence: s.report.confidence, report: s.report,
  anchors: { ...s.pos, ar: s.ar }, drawings: s.drawings ?? [], note: s.note, media_path: `${user}/${s.id}.swing`, shared: s.shared, review_asked_at: s.asked ? new Date(s.asked).toISOString() : null,
})
export const fromRow = (r: AnalysisRow): Saved => {
  const { ar, ...pos } = r.anchors
  return { id: r.id, at: +new Date(r.swung_at), view: r.view, club: r.club, ar, pos, anchors: { address: pos.address, top: pos.top, impact: pos.impact, finish: pos.finish }, frames: [], heard: r.report.quality.heard, report: r.report,
    drawings: r.drawings, note: r.note, shared: r.shared, upload: 'saved', owner: r.user_id, mediaPath: r.media_path, asked: r.review_asked_at ? +new Date(r.review_asked_at) : undefined, reviewed: r.reviewed_at ? +new Date(r.reviewed_at) : undefined }
}
