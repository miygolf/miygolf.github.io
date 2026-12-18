import { supabase } from './supabase'

export type PayMethod = 'cash' | 'bank_transfer' | 'ewallet' | 'card' | 'other'

export interface Payment {
  id: string
  coachId: string
  studentId: string
  packageId: string | null
  amount: number
  method: PayMethod
  /** YYYY-MM-DD */
  paidOn: string
  note: string
  voidedAt: string | null
  createdAt: string
}

export const METHODS: { value: PayMethod; label: string }[] = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash' },
  { value: 'ewallet', label: 'E-wallet' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
]
export const methodLabel = (m: PayMethod) => METHODS.find(x => x.value === m)?.label ?? m
export const PAYMENTS_UPDATE_MSG = 'Payments need the new database update: run setup_all.sql (or 009_credits_payments.sql) in Supabase (SQL Editor), then try again.'
export const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const missing = (e: { code?: string; message?: string }) =>
  ['PGRST204', 'PGRST205', '42P01'].includes(e.code ?? '') || /schema cache|does not exist/i.test(e.message ?? '')

const fail = (e: { message: string; code?: string } | null) => {
  if (!e) return
  if (missing(e)) throw new Error(PAYMENTS_UPDATE_MSG)
  if (e.code === '42501') throw new Error('You can only record payments for students you coach right now.')
  throw new Error(e.message)
}

const from = (r: Record<string, unknown>): Payment => ({
  id: r.id as string,
  coachId: r.coach_id as string,
  studentId: r.student_id as string,
  packageId: (r.package_id as string | null) ?? null,
  amount: Number(r.amount),
  method: r.method as PayMethod,
  paidOn: r.paid_on as string,
  note: typeof r.note === 'string' ? r.note : '',
  voidedAt: (r.voided_at as string | null) ?? null,
  createdAt: r.created_at as string,
})

const sb = () => {
  if (!supabase) throw new Error('Payments need a cloud account.')
  return supabase
}

/** The coach passes a student; a student passes nothing (the database only returns their own). */
export async function listPayments(studentId?: string): Promise<Payment[]> {
  let q = sb().from('payments').select('*').order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(500)
  if (studentId) q = q.eq('student_id', studentId)
  const { data, error } = await q
  fail(error)
  return (data ?? []).map(from)
}

export async function addPayment(p: { studentId: string; packageId: string | null; amount: number; method: PayMethod; paidOn: string; note: string }): Promise<void> {
  if (!(p.amount > 0)) throw new Error('Enter an amount above 0.')
  const { error } = await sb().from('payments').insert({ student_id: p.studentId, package_id: p.packageId, amount: p.amount, method: p.method, paid_on: p.paidOn, note: p.note.trim() })
  if (error && error.code === '23514') throw new Error('Check the amount: it must be above 0 and under RM 100,000.')
  fail(error)
}

export async function voidPayment(id: string, note: string): Promise<void> {
  const { error } = await sb().from('payments').update({ voided_at: new Date().toISOString(), note: note.trim().slice(0, 200) }).eq('id', id)
  fail(error)
}

/** Money received, not counting voided payments. */
export const totalPaid = (list: Payment[]) => list.filter(p => !p.voidedAt).reduce((s, p) => s + p.amount, 0)
