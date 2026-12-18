import { useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { useRemote } from '../../hooks/useCoach'
import { useOnline } from '../../hooks/useOnline'
import { addPayment, listPayments, methodLabel, METHODS, rm, totalPaid, voidPayment, type PayMethod } from '../../lib/payments'
import { today, type CoachPackage } from '../../lib/coach'
import { Badge, Button, Card, Field, inputCls, Notice, SectionTitle, Spinner } from '../ui'

const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Payments for one student. The coach (`studentId` given) records and voids; a student only reads.
 * A mistake is voided, never deleted, so the history stays honest.
 */
export default function Payments({ userId, studentId, packages }: { userId: string; studentId?: string; packages: CoachPackage[] }) {
  const online = useOnline()
  const coach = !!studentId
  const pays = useRemote(`${userId}.payments.${studentId ?? 'me'}`, () => listPayments(studentId), true)
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('bank_transfer')
  const [paidOn, setPaidOn] = useState(today())
  const [pkg, setPkg] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const list = pays.data ?? []

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      await addPayment({ studentId: studentId!, packageId: pkg || null, amount: Number(amount), method, paidOn, note })
      setAmount('')
      setNote('')
      setOpen(false)
      setMsg({ tone: 'success', text: 'Payment recorded.' })
      pays.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }
  const voidIt = async (id: string, label: string) => {
    const why = prompt(`Void the payment of ${label}? It stays in the list, marked void, and no longer counts. Add a reason (optional).`)
    if (why === null) return
    try {
      await voidPayment(id, why)
      pays.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <>
      <SectionTitle action={coach ? <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-300" onClick={() => setOpen(o => !o)}><Plus className="size-3.5" aria-hidden /> Record payment</button> : undefined}>
        Payments
      </SectionTitle>
      {pays.error && <Notice tone="error">{pays.error}</Notice>}
      {msg && <div className="mb-2"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      {coach && open && (
        <Card className="mb-3">
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (RM)"><input className={inputCls} type="number" inputMode="decimal" min="0.01" max="99999.99" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required /></Field>
              <Field label="Date received"><input className={inputCls} type="date" value={paidOn} max={today()} onChange={e => setPaidOn(e.target.value)} required /></Field>
            </div>
            <Field label="Method">
              <select className={inputCls} value={method} onChange={e => setMethod(e.target.value as PayMethod)}>{METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
            </Field>
            {packages.length > 0 && (
              <Field label="For package (optional)">
                <select className={inputCls} value={pkg} onChange={e => setPkg(e.target.value)}>
                  <option value="">Single lesson / none</option>
                  {packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Note (optional)"><input className={inputCls} maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></Field>
            <Button type="submit" variant="primary" className="w-full" disabled={busy || !online || !amount}>{busy ? 'Saving…' : 'Save payment'}</Button>
          </form>
        </Card>
      )}
      {pays.data === undefined ? (
        pays.loading ? <Spinner /> : null
      ) : list.length === 0 ? (
        <p className="text-sm text-silver-400">{coach ? 'No payments recorded yet.' : 'Your coach has not recorded any payments yet.'}</p>
      ) : (
        <>
          <Card className="mb-2 flex items-baseline justify-between !py-3">
            <span className="text-sm text-silver-300">Received</span>
            <span className="tabular text-xl font-semibold text-white">{rm(totalPaid(list))}</span>
          </Card>
          <ul className="space-y-2">
            {list.map(p => (
              <Card as="li" key={p.id} className="!py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`font-semibold ${p.voidedAt ? 'text-silver-500 line-through' : 'text-white'}`}>{rm(p.amount)}</div>
                    <div className="text-xs text-silver-400">
                      {day(p.paidOn)} · {methodLabel(p.method)}
                      {p.packageId ? ` · ${packages.find(k => k.id === p.packageId)?.name ?? 'package'}` : ''}
                    </div>
                    {p.note && <div className="mt-0.5 text-xs text-silver-300">{p.note}</div>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {p.voidedAt && <Badge tone="warn">Void</Badge>}
                    {coach && !p.voidedAt && <button type="button" className="text-xs font-semibold text-bad" onClick={() => voidIt(p.id, rm(p.amount))} disabled={!online}>Void</button>}
                  </div>
                </div>
              </Card>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
