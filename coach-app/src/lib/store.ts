import { useSyncExternalStore } from 'react'
import { say, notSetUp, sb, type Session } from './cloud.ts'
import { allSwings, deleteSwing, putSwing, wipeSwings, type Saved } from './db.ts'
import type { Club, Player, View } from '../analysis/types.ts'
import type { Found } from '../analysis/engine.ts'
import { packFrames, unpackFrames } from './pack.ts'
import { fromRow, toRow, type AnalysisRow, type Assignment, type Me, type Practice, type Programme, type Review } from './rows.ts'

export interface CoachLink { coach_id: string; full_name: string; status: string }
export interface Job { file: Blob; view: View; club: Club; player: Player; again?: { found: Found[]; pick: number }; replaces?: string }
export interface State {
  job: Job | null; recent: { id: string; job: Job; found: Found[]; picked: number } | null
  ready: boolean; demo: boolean; swings: Saved[]; me: Me; practice: (Practice & { sent?: boolean })[]
  session: Session | null; share: boolean; coaches: CoachLink[]; reviews: Review[]; assignments: Assignment[]; programmes: Programme[]
  sync: 'idle' | 'busy' | 'off' | 'error'; syncNote: string; toast: string; insight: boolean; full: boolean
}
const LS = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('iac-' + k); return v ? JSON.parse(v) as T : d } catch { return d } },
  set(k: string, v: unknown) { try { localStorage.setItem('iac-' + k, JSON.stringify(v)) } catch { /* private mode: nothing to remember */ } },
}
const NEW_ME: Me = { level: 'beginner', mobility: 'normal', miss: null, goal: '', name: '' }
let state: State = { job: null, recent: null, ready: false, demo: false, swings: [], me: LS.get('me', NEW_ME), practice: LS.get('practice', []), session: null, share: LS.get('share', false), coaches: [], reviews: [], assignments: [], programmes: [], sync: 'idle', syncNote: '', toast: '', insight: false, full: false }
const subs = new Set<() => void>()
export const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const get = () => state
export const useStore = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, get)
let tt = 0
export const toast = (t: string) => { set({ toast: t }); clearTimeout(tt); tt = window.setTimeout(() => set({ toast: '' }), 4000) }
export const profileAnswered = () => LS.get('asked', false)
export const uid = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16))

/** The swing before this one, same club and same camera angle: anything else is not a fair comparison. */
export const before = (s: Saved, all: Saved[]) => all.find(x => x.id !== s.id && x.at < s.at && x.club === s.club && x.view === s.view && x.report.score !== null)

/* ---------- this phone ---------- */
const mine = (s: Saved) => !s.owner || s.owner === state.session?.user.id
async function loadLocal() { try { return (await allSwings()).filter(mine) } catch { return [] } }
export async function start() {
  if (sb) {
    const { data } = await sb.auth.getSession().catch(() => ({ data: { session: null } }))
    set({ session: data.session })
    sb.auth.onAuthStateChange((ev, session) => {
      const was = state.session?.user.id; set({ session })
      if (ev === 'PASSWORD_RECOVERY') location.hash = '#/me/password'
      if (was !== session?.user.id && !state.demo) setTimeout(async () => { set({ coaches: [], reviews: [], assignments: [], programmes: [], swings: await loadLocal() }); void sync() })
    })
  }
  set({ swings: await loadLocal(), ready: true })
  if (new URLSearchParams(location.search).has('reset')) location.hash = '#/me/password'
  addEventListener('online', () => void sync())
  void sync()
}
const keep = (s: Saved) => set({ swings: [s, ...state.swings.filter(x => x.id !== s.id)].sort((a, b) => b.at - a.at) })
/** Saves on this phone first. The cloud copy follows when the player has switched it on. */
export async function save(s: Saved) {
  keep(s)
  if (state.demo) return
  try { await putSwing(s); set({ full: false }) } catch { set({ full: true }); toast('This phone is out of space, so this swing will be lost when you close the app. Delete an old one.') }
  void sync()
}
/** After a change to a swing that may already be in the cloud. */
export const change = (s: Saved) => save({ ...s, upload: s.upload === 'saved' ? 'waiting' : s.upload })
export async function remove(s: Saved) {
  if (state.demo) { set({ swings: state.swings.filter(x => x.id !== s.id) }); return }
  if (sb && state.session && (s.mediaPath || s.upload !== 'local')) {
    const { error } = await sb.from('swing_analyses').delete().eq('id', s.id); if (error) throw error
    await sb.storage.from('swing-media').remove([`${state.session.user.id}/${s.id}.swing`])
  }
  await deleteSwing(s.id); set({ swings: state.swings.filter(x => x.id !== s.id) })
}
/** Every swing, everywhere: this phone and the cloud copy. */
export async function wipe() {
  const user = state.session?.user.id
  if (sb && user && state.sync !== 'off') {
    const { data, error } = await sb.from('swing_analyses').select('media_path').eq('user_id', user); if (error && !notSetUp(error)) throw error
    if (data?.length) await sb.storage.from('swing-media').remove(data.map(d => d.media_path as string))
    for (const t of ['swing_analyses', 'swing_practice', 'swing_profiles']) { const r = await sb.from(t).delete().eq('user_id', user); if (r.error && !notSetUp(r.error)) throw r.error }
  }
  await wipeSwings(); LS.set('practice', []); LS.set('me', NEW_ME); LS.set('share', false); LS.set('asked', false)
  set({ swings: [], practice: [], me: NEW_ME, share: false, reviews: [] })
}
export function saveMe(p: Partial<Me>) {
  const me = { ...state.me, ...p }; set({ me }); if (state.demo) return
  LS.set('me', me); LS.set('asked', true); LS.set('me-sent', false); void sync()
}
/** On: swings are saved online and the approved coach may see them. Swings still waiting on this phone go too. */
export function setShare(share: boolean) {
  set({ share, swings: share ? state.swings.map(s => s.upload === 'local' ? { ...s, shared: true, upload: 'waiting' as const } : s) : state.swings })
  if (state.demo) return
  LS.set('share', share); LS.set('me-sent', false); void sync() }
export function logPractice(p: Omit<Practice, 'id' | 'done_on'>) {
  const d = new Date(), practice = [{ ...p, id: uid(), done_on: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }, ...state.practice]
  set({ practice }); if (state.demo) return
  LS.set('practice', practice); void sync()
}
export function undoPractice(id: string) {
  const p = state.practice.find(x => x.id === id), practice = state.practice.filter(x => x.id !== id)
  set({ practice }); if (state.demo) return
  LS.set('practice', practice); if (p?.sent && sb) void sb.from('swing_practice').delete().eq('id', id).then()
}

/** The pictures of a swing. Fetched from the cloud when they are not on this phone. */
export async function withFrames(s: Saved): Promise<Saved> {
  if (s.frames.length) return s
  if (!sb || !s.mediaPath) throw new Error('The pictures of this swing are not on this phone.')
  const { data, error } = await sb.storage.from('swing-media').download(s.mediaPath)
  if (error) throw error
  const { frames, ar } = await unpackFrames(data)
  return { ...s, frames, ar }
}
export async function open(s: Saved) { const f = await withFrames(s); if (f !== s && f.owner === state.session?.user.id) { keep(f); putSwing(f).catch(() => undefined) } return f }

/* ---------- cloud ---------- */
let running = false, again = false
export async function sync() {
  if (!sb || !state.session || state.demo) return
  if (running) { again = true; return }
  running = true; set({ sync: 'busy', syncNote: '' })
  try { await syncOnce(state.session.user.id); set({ sync: 'idle' }) }
  catch (e) { set({ sync: notSetUp(e) ? 'off' : 'error', syncNote: say(e) }) }
  running = false
  if (again) { again = false; void sync() }
}
const ok = <T,>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data }
async function syncOnce(user: string) {
  const c = sb!
  /* my golf profile: the newer side wins */
  const row = ok(await c.from('swing_profiles').select('*').eq('user_id', user).maybeSingle()) as (Me & { share: boolean }) | null
  const name = (ok(await c.from('profiles').select('full_name').eq('id', user).maybeSingle()) as { full_name: string } | null)?.full_name ?? ''
  if (row && LS.get('me-sent', true)) { const me = { level: row.level, mobility: row.mobility, miss: row.miss, goal: row.goal, name: name || state.me.name }; set({ me, share: row.share }); LS.set('me', me); LS.set('share', row.share); LS.set('asked', true) }
  else {
    const { level, mobility, miss, goal } = state.me
    ok(await c.from('swing_profiles').upsert({ user_id: user, level, mobility, miss, goal, share: state.share, updated_at: new Date().toISOString() }))
    if (state.me.name && state.me.name !== name) ok(await c.from('profiles').update({ full_name: state.me.name.slice(0, 80) }).eq('id', user))
    LS.set('me-sent', true)
  }
  /* send swings, one at a time, only when the player has switched sharing on */
  if (state.share) for (const s of [...state.swings].reverse()) {
    if (s.upload === 'saved' || !s.frames.length && !s.mediaPath) continue
    const path = `${user}/${s.id}.swing`
    try {
      if (!s.mediaPath) {
        const up = await c.storage.from('swing-media').upload(path, await packFrames(s.frames, s.ar), { contentType: 'application/octet-stream', upsert: false })
        if (up.error && !/exists|Duplicate/i.test(up.error.message)) throw up.error
      }
      const { id, ...rest } = toRow(s, user)
      if (s.mediaPath) { const { user_id: _u, media_path: _m, ...edit } = rest; ok(await c.from('swing_analyses').update(edit).eq('id', id)) } else ok(await c.from('swing_analyses').upsert({ id, ...rest }))
      const now = state.swings.find(x => x.id === s.id)
      if (now) { const next: Saved = { ...now, owner: user, mediaPath: path, upload: now === s ? 'saved' : 'waiting' }; keep(next); await putSwing(next).catch(() => undefined); if (now !== s) again = true }
    } catch (e) { const f: Saved = { ...s, upload: 'failed' }; keep(f); throw e }
  }
  /* bring in swings from another phone, and what the coach did */
  const rows = ok(await c.from('swing_analyses').select('*').eq('user_id', user).order('swung_at', { ascending: false }).limit(300)) as AnalysisRow[]
  const here = new Map(state.swings.map(s => [s.id, s]))
  for (const r of rows) { const l = here.get(r.id), cloud = fromRow(r); if (!l) here.set(r.id, cloud); else if (l.upload === 'saved') here.set(r.id, { ...l, reviewed: cloud.reviewed, asked: cloud.asked, shared: cloud.shared }) }
  set({ swings: [...here.values()].sort((a, b) => b.at - a.at) })
  const unsent = state.practice.filter(p => !p.sent)
  if (unsent.length) ok(await c.from('swing_practice').upsert(unsent.map(({ sent: _, ...p }) => ({ ...p, user_id: user }))))
  const pr = ok(await c.from('swing_practice').select('id,drill,assignment_id,done_on,feel,note').eq('user_id', user).order('done_on', { ascending: false }).limit(500)) as Practice[]
  const local = state.practice.filter(p => !p.sent && !pr.some(q => q.id === p.id)), practice = [...local, ...pr.map(p => ({ ...p, sent: true }))]
  LS.set('practice', practice)
  const [rv, as, pg, co, li] = await Promise.all([
    c.from('swing_reviews').select('*').eq('student_id', user).eq('published', true), c.from('swing_assignments').select('*').eq('student_id', user).order('created_at', { ascending: false }),
    c.from('swing_programmes').select('*').eq('student_id', user).order('created_at', { ascending: false }), c.rpc('my_coaches'), c.from('coach_links').select('coach_id,status').eq('student_id', user)])
  const st = new Map((ok(li) as { coach_id: string; status: string }[]).map(l => [l.coach_id, l.status]))
  set({ practice, reviews: ok(rv) as Review[], assignments: ok(as) as Assignment[], programmes: ok(pg) as Programme[], coaches: (ok(co) as CoachLink[]).map(x => ({ ...x, status: st.get(x.coach_id) ?? 'pending' })) })
  if (!insightAsked) { insightAsked = true; const r = await c.functions.invoke('swing-insight', { body: { check: true } }).catch(() => null); set({ insight: !!r?.data?.on }) }
}
let insightAsked = false
export async function linkCoach(code: string) { const { error } = await sb!.rpc('link_coach', { coach_code: code }); if (error) throw error; await sync() }
