import { useSyncExternalStore } from 'react'
import { useAuth } from './auth'
import type { Receipt } from './receipt'
import { cloudConfigured, supabase } from './supabase'

/**
 * NGShot Pro: one year at a time, opened with a code. Who has it is kept in the cloud (011_pro.sql).
 * The coach's tools are locked there too. The other Pro tools work on the phone, so that they work
 * without signal, and are locked on the screen only.
 */
export const PRICE = 49
/** The owner's promise, shown before paying and printed on the receipt. */
export const REFUND = 'Full refund within 7 days of paying.'

export type ProTool = 'sg' | 'tracker' | 'replay' | 'share' | 'trends' | 'coaching'
export const PRO_TOOLS: { id: ProTool; name: string; what: string }[] = [
  { id: 'sg', name: 'Strokes gained', what: 'See which part of your game costs you strokes, against a mid-handicapper or the PGA Tour.' },
  { id: 'tracker', name: 'Shot Tracker', what: 'What to work on first, with a drill. How far and how straight each club goes. Approach, chipping and putting by distance.' },
  { id: 'replay', name: 'Shot by shot replay', what: 'Play every hole again and see what each shot gained or lost, and why.' },
  { id: 'trends', name: 'Trends and reports', what: 'Charts of your score, fairways, greens and putts, your next goal, what stood out in each round, and a report to print.' },
  { id: 'share', name: 'Share cards', what: 'Your round or a hole as a story, a post, or a see-through layer for your video.' },
  { id: 'coaching', name: 'Coaching', what: 'The coach’s tools: your students and their rounds, lessons, practice, assessments, bookings, packages and reports.' },
]
export const FREE_TOOLS = ['GPS to the green and the pin', 'Scorecard for the whole flight, with games', 'Recording every shot', 'Handicap and averages', 'My Bag and My Courses', 'Backup and sync']

export interface ProStatus {
  /** Pro is not switched on in this cloud: everything is open. */
  off?: boolean
  owner?: boolean
  /** Approved by the coach who owns NGShot: free. */
  student?: boolean
  kind?: 'paid' | 'gift' | null
  until?: string | null
}
interface Kept {
  uid: string
  at: string
  status: ProStatus
}

/** How long a student's free Pro lasts without hearing from the cloud (it has no end date of its own). */
const TRUST_DAYS = 30

/** What a kept answer opens now. Kept on the phone, so Pro also works without signal. */
export function readPro(k: Kept | null, uid: string | null, now = Date.now()) {
  const s = k && uid && k.uid === uid ? k.status : null
  if (!k || !s) return { open: false, canCoach: false, own: false, student: false }
  if (s.off) return { open: true, canCoach: true, own: false, student: false }
  const own = !!s.owner || (!!s.until && Date.parse(s.until) > now)
  const student = !!s.student && now - Date.parse(k.at) < TRUST_DAYS * 86400_000
  return { open: own || student, canCoach: own, own, student }
}

const KEY = 'ng.pro'
function load(): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null
    return k?.uid && k.status ? k : null
  } catch {
    return null
  }
}

interface State {
  kept: Kept | null
  error: string | null
}
let state: State = { kept: null, error: null }
let started = false
const get = () => {
  if (!started) {
    started = true
    state = { kept: load(), error: null }
  }
  return state
}
const listeners = new Set<() => void>()
const set = (s: State) => {
  state = s
  listeners.forEach(l => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
const keep = (uid: string, status: ProStatus) => {
  const kept = { uid, at: new Date().toISOString(), status }
  localStorage.setItem(KEY, JSON.stringify(kept))
  set({ kept, error: null })
}

/** The cloud has not had 011_pro.sql yet. */
const missing = (e: { code?: string } | null) => e?.code === 'PGRST202' || e?.code === '42883'

let running: { uid: string; job: Promise<void> } | null = null
/** Asks the cloud. A failure keeps the last answer. */
export function refreshPro(uid: string | null, force = false): Promise<void> {
  const sb = supabase
  if (!uid || !sb) return Promise.resolve()
  if (running?.uid === uid) return running.job
  const k = get().kept
  if (!force && k?.uid === uid && Date.now() - Date.parse(k.at) < 60_000) return Promise.resolve()
  const job = (async () => {
    const { data, error } = await sb.rpc('ng_pro_status')
    if (error && !missing(error)) return set({ ...get(), error: navigator.onLine ? error.message : "You're offline." })
    keep(uid, error ? { off: true } : (data as ProStatus))
  })().finally(() => {
    running = null
  })
  running = { uid, job }
  return job
}

const WHY: Record<string, string> = {
  wrong: 'This code is not right. Check it and try again.',
  used: 'This code was already used by someone else.',
  yours: 'You have already used this code.',
  wait: 'Too many wrong codes. Try again in an hour.',
}
/** Uses a code. Throws a sentence for the player when it does not work. */
export async function redeemCode(uid: string, code: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  if (code.replace(/[^a-z0-9]/gi, '').length !== 12) throw new Error('A code has 12 letters and numbers.')
  const { data, error } = await supabase.rpc('ng_redeem', { p_code: code })
  if (error) throw new Error(missing(error) ? 'Pro is not switched on yet.' : navigator.onLine ? error.message : 'You’re offline. Connect to the internet to use a code.')
  const { ok, why, ...status } = data as ProStatus & { ok: boolean; why?: string }
  if (!ok) throw new Error(WHY[why ?? ''] ?? WHY.wrong)
  keep(uid, status)
  return status
}

export interface ProCode {
  code: string
  kind: 'paid' | 'gift'
  note: string
  made: string
  used: string | null
  stopped: string | null
  email: string | null
  until: string | null
  /** Paid codes only (012_pro_receipts.sql): the receipt number, what was paid, and the name printed on it. */
  no?: number | null
  amount?: number | null
  payer?: string | null
  days?: number
}
const call = async <T,>(fn: string, args?: object) => {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
export const makeCode = (kind: ProCode['kind'], note: string) => call<string>('ng_make_code', { p_kind: kind, p_note: note, p_amount: PRICE })
/** The receipts of the person signed in, newest first. */
export const myReceipts = () => call<(Receipt & { code: string })[]>('ng_receipts')
export const listCodes = () => call<ProCode[]>('ng_list_codes')
export const stopCode = (code: string) => call<boolean>('ng_stop_code', { p_code: code })

/** What is open for the person using the app now. `known` is false until there is a first answer. */
export function usePro() {
  const { session, loading } = useAuth()
  const { kept, error } = useSyncExternalStore(subscribe, get)
  const uid = session?.user.id ?? null
  if (!cloudConfigured) return { uid, known: true, error: null, status: {} as ProStatus, open: true, canCoach: true, own: false, student: false }
  const mine = kept && kept.uid === uid ? kept : null
  return { uid, known: !loading && (!uid || !!mine), error, status: mine?.status ?? {}, ...readPro(kept, uid) }
}
