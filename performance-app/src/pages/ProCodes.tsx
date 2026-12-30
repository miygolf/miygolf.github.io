import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Copy, MessageCircle, Tickets } from 'lucide-react'
import { listCodes, makeCode, PRICE, stopCode, usePro, type ProCode } from '../lib/pro'
import { receiptNo, type Receipt } from '../lib/receipt'
import ReceiptSheet from '../components/ReceiptSheet'
import { shortDate } from '../components/RoundList'
import { Badge, Button, Card, EmptyState, Field, inputCls, Notice, PageHeader, SectionTitle, Segmented, Spinner, StatTile } from '../components/ui'

const site = () => location.origin + import.meta.env.BASE_URL + 'pro'
const message = (c: string, no?: number | null) => `Your NGShot Pro code: ${c}\n\nOpen ${site()}, sign in, and type the code. It opens Pro for one year.${no ? `\n\nYour receipt ${receiptNo(no)} opens when you use the code. It stays on the NGShot Pro page.` : ''}`
const asReceipt = (c: ProCode): Receipt => ({ no: c.no!, amount: c.amount ?? PRICE, payer: c.payer ?? null, email: c.email, made: c.made, stopped: c.stopped, days: c.days ?? 365 })

/** The owner makes, sends and stops codes here. */
export default function ProCodes() {
  const { status, known } = usePro()
  const owner = !!status.owner
  const [codes, setCodes] = useState<ProCode[]>()
  const [kind, setKind] = useState<ProCode['kind']>('paid')
  const [note, setNote] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(() => listCodes().then(setCodes, e => setErr(e.message)), [])
  useEffect(() => {
    if (owner) void load()
  }, [owner, load])
  const run = async (what: () => Promise<unknown>) => {
    setBusy(true)
    setErr(null)
    try {
      await what()
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const make = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setFresh(await makeCode(kind, note))
      setNote('')
      setCopied(false)
    })
  }
  const stop = (c: ProCode) => {
    if (confirm(c.used ? `Take back the year this code gave${c.email ? ` to ${c.email}` : ''}? Use this after a refund.` : 'Stop this code? Nobody can use it after that.')) void run(() => stopCode(c.code))
  }
  const header = <PageHeader title="Pro codes" subtitle="One code opens Pro for one year." back={<Link to="/pro" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400"><ChevronLeft className="size-4" aria-hidden /> NGShot Pro</Link>} />
  if (!known) return <Spinner />
  if (!owner) return <>{header}<Notice>Only the owner of NGShot can make codes.</Notice></>
  const freshNo = codes?.find(c => c.code === fresh)?.no
  const sold = codes?.filter(c => c.kind === 'paid' && c.used && !c.stopped).length ?? 0
  return (
    <>
      {header}
      <Card>
        <form onSubmit={make} className="space-y-4">
          <Field label="Kind of code" group>
            <Segmented label="Kind of code" value={kind} onChange={setKind} options={[{ value: 'paid', label: `Paid, RM ${PRICE}` }, { value: 'gift', label: 'Free' }]} />
          </Field>
          <Field label={kind === 'paid' ? 'Name of the buyer' : 'For whom'} hint={kind === 'paid' ? 'Printed on the receipt.' : 'Only you see this.'}>
            <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={80} placeholder="Name" />
          </Field>
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>Make a code</Button>
        </form>
        <p className="mt-3 text-xs text-silver-500">Students you have approved in Coaching have Pro already. They need no code.</p>
      </Card>
      {err && <div className="mt-3"><Notice tone="error">{err}</Notice></div>}
      {fresh && (
        <Card className="mt-3">
          <p className="text-sm text-silver-400">New code</p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-[0.06em] text-white" data-testid="new-code">{fresh}</p>
          {freshNo && <p className="mt-1 text-sm text-silver-400">Receipt {receiptNo(freshNo)}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(message(fresh, freshNo))}`} target="_blank" rel="noopener" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white text-[15px] font-semibold text-ink-950"><MessageCircle className="size-4" aria-hidden /> WhatsApp</a>
            <Button onClick={async () => (await navigator.clipboard?.writeText(message(fresh, freshNo)), setCopied(true))}><Copy className="size-4" aria-hidden /> {copied ? 'Copied' : 'Copy'}</Button>
          </div>
        </Card>
      )}
      <SectionTitle>Codes</SectionTitle>
      {!codes ? (err ? null : <Spinner />) : codes.length === 0 ? (
        <EmptyState icon={<Tickets className="size-5" />} title="No codes yet" body="Make one when someone has paid." />
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3">
            <StatTile label="Paid codes used" value={String(sold)} />
            <StatTile label="Waiting to be used" value={String(codes.filter(c => !c.used && !c.stopped).length)} />
          </div>
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {codes.map(c => (
              <li key={c.code} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><span className="font-mono text-sm font-semibold text-white">{c.code}</span><Badge tone={c.stopped ? 'warn' : c.used ? 'good' : 'neutral'}>{c.stopped ? 'Stopped' : c.used ? 'Used' : 'Not used'}</Badge></div>
                  <div className="truncate text-xs text-silver-400">{[c.kind === 'paid' ? 'Paid' : 'Free', c.no && receiptNo(c.no), c.note, `made ${shortDate(c.made)}`].filter(Boolean).join(' · ')}</div>
                  {c.used && <div className="truncate text-xs text-silver-500">{c.email ?? 'Account deleted'}{c.until && !c.stopped ? ` · until ${new Date(c.until).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</div>}
                </div>
                <div className="flex shrink-0 flex-col gap-1.5">
                  {c.no && <Button className="!h-10 !px-3 text-sm" aria-label={`Receipt ${receiptNo(c.no)}`} onClick={() => setReceipt(asReceipt(c))}>Receipt</Button>}
                  {!c.stopped && <Button variant="danger" className="!h-10 shrink-0 !px-3 text-sm" disabled={busy} onClick={() => stop(c)}>{c.used ? 'Take back' : 'Stop'}</Button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {receipt && <ReceiptSheet receipt={receipt} onClose={() => setReceipt(null)} />}
    </>
  )
}
