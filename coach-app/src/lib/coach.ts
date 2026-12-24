/* Everything the coach dashboard reads and writes. Demo mode uses the same interface with sample data in memory. */
import { sb } from './cloud.ts'
import type { Saved } from './db.ts'
import { unpackFrames } from './pack.ts'
import { fromRow, type AnalysisRow, type Assignment, type Golfer, type Me, type Practice, type Programme, type Review } from './rows.ts'
import { sampleCoach } from './samples.ts'

export interface GolferData { swings: Saved[]; reviews: Review[]; programmes: Programme[]; assignments: Assignment[]; practice: Practice[]; me: Me | null }
export interface CoachData {
  demo: boolean
  golfers(): Promise<Golfer[]>; status(id: string, s: 'approved' | 'suspended' | 'remove'): Promise<void>
  recent(): Promise<Saved[]>; golfer(id: string): Promise<GolferData>; pictures(s: Saved): Promise<Saved>
  saveReview(r: Review): Promise<void>; addProgramme(p: Programme, drills: Assignment[]): Promise<void>; saveProgramme(id: string, p: Partial<Programme>): Promise<void>
  addDrill(a: Assignment): Promise<void>; saveDrill(id: string, a: Partial<Assignment>): Promise<void>
  code(): Promise<string | null>; newCode(): Promise<string>
}
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data }
export function cloudCoach(me: string): CoachData {
  const c = sb!
  return {
    demo: false,
    golfers: async () => ok(await c.rpc('coach_clients')) as Golfer[],
    status: async (id, s) => { ok(s === 'remove' ? await c.from('coach_links').delete().eq('coach_id', me).eq('student_id', id) : await c.rpc('set_client_status', { p_student: id, p_status: s })) },
    recent: async () => (ok(await c.from('swing_analyses').select('*').neq('user_id', me).order('swung_at', { ascending: false }).limit(200)) as AnalysisRow[]).map(fromRow),
    golfer: async id => {
      const [a, r, p, s, l, m] = await Promise.all([c.from('swing_analyses').select('*').eq('user_id', id).order('swung_at', { ascending: false }).limit(200), c.from('swing_reviews').select('*').eq('student_id', id).eq('coach_id', me), c.from('swing_programmes').select('*').eq('student_id', id).eq('coach_id', me).order('created_at', { ascending: false }),
        c.from('swing_assignments').select('*').eq('student_id', id).eq('coach_id', me).order('created_at', { ascending: false }), c.from('swing_practice').select('id,drill,assignment_id,done_on,feel,note').eq('user_id', id).order('done_on', { ascending: false }).limit(200), c.from('swing_profiles').select('*').eq('user_id', id).maybeSingle()])
      return { swings: (ok(a) as AnalysisRow[]).map(fromRow), reviews: ok(r) as Review[], programmes: ok(p) as Programme[], assignments: ok(s) as Assignment[], practice: ok(l) as Practice[], me: ok(m) as Me | null }
    },
    pictures: async s => { if (s.frames.length) return s; const { frames, ar } = await unpackFrames(ok(await c.storage.from('swing-media').download(s.mediaPath!)) as Blob); return { ...s, frames, ar } },
    saveReview: async ({ coach_name: _, updated_at: _u, ...r }) => { ok(await c.from('swing_reviews').upsert({ ...r, coach_id: me })) },
    addProgramme: async (p, d) => { ok(await c.from('swing_programmes').insert(p)); if (d.length) ok(await c.from('swing_assignments').insert(d)) },
    saveProgramme: async (id, p) => { ok(await c.from('swing_programmes').update(p).eq('id', id)); if (p.status === 'done') ok(await c.from('swing_assignments').update({ status: 'done' }).eq('programme_id', id)) },
    addDrill: async a => { ok(await c.from('swing_assignments').insert(a)) },
    saveDrill: async (id, a) => { ok(await c.from('swing_assignments').update(a).eq('id', id)) },
    code: async () => (ok(await c.from('coach_codes').select('code').eq('coach_id', me).maybeSingle()) as { code: string } | null)?.code ?? null,
    newCode: async () => ok(await c.rpc('new_coach_code')) as string,
  }
}
export async function demoCoach(): Promise<CoachData> {
  const d = await sampleCoach(), patch = <T extends { id: string }>(l: T[], id: string, p: Partial<T>) => l.map(x => x.id === id ? { ...x, ...p } : x)
  return {
    demo: true, golfers: async () => d.golfers, recent: async () => d.swings, pictures: async s => s,
    status: async (id, s) => { d.golfers = s === 'remove' ? d.golfers.filter(g => g.student_id !== id) : d.golfers.map(g => g.student_id === id ? { ...g, status: s } : g) },
    golfer: async id => ({ swings: d.swings.filter(s => s.owner === id), reviews: d.reviews.filter(r => r.student_id === id), programmes: d.programmes.filter(p => p.student_id === id), assignments: d.assignments.filter(p => p.student_id === id), practice: d.practice[id] ?? [], me: d.profiles[id] ?? null }),
    saveReview: async r => { d.reviews = [...d.reviews.filter(x => x.analysis_id !== r.analysis_id), r]; d.swings = patch(d.swings, r.analysis_id, { reviewed: r.published ? Date.now() : undefined }) },
    addProgramme: async (p, l) => { d.programmes = [p, ...d.programmes]; d.assignments = [...l, ...d.assignments] },
    saveProgramme: async (id, p) => { d.programmes = patch(d.programmes, id, p); if (p.status === 'done') d.assignments = d.assignments.map(a => a.programme_id === id ? { ...a, status: 'done' } : a) },
    addDrill: async a => { d.assignments = [a, ...d.assignments] }, saveDrill: async (id, a) => { d.assignments = patch(d.assignments, id, a) },
    code: async () => 'SAMPLE', newCode: async () => 'SAMPLE',
  }
}
