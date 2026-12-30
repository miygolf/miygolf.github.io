import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Tickets } from 'lucide-react'
import { FREE_TOOLS, myReceipts, PRICE, PRO_TOOLS, REFUND, usePro } from '../lib/pro'
import { receiptDay, receiptNo, type Receipt } from '../lib/receipt'
import { cloudConfigured } from '../lib/supabase'
import ReceiptSheet from '../components/ReceiptSheet'
import { CodeCard } from '../components/ProCode'
import { ButtonLink, Card, Notice, PageHeader, SectionTitle } from '../components/ui'

const longDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

export default function Pro() {
  const { uid, known, status: s, own, student, open } = usePro()
  const ended = !own && !!s.until
  const now = !cloudConfigured || s.off ? 'Everything is open in this version of the app.'
    : s.owner ? 'You are the owner, so Pro is always on.'
    : own ? `Pro is on until ${longDay(s.until!)}.`
    : student ? 'Pro is on, free, because your coach has approved you as a student.'
    : ended ? `Pro ended on ${longDay(s.until!)}. Everything you recorded is still here.` : null
  return (
    <>
      <PageHeader title="NGShot Pro" subtitle="Find out where your strokes go." />
      {now && <div className="mb-3"><Notice tone={open ? 'success' : 'info'}>{now}</Notice></div>}
      {s.owner && <ButtonLink to="/pro/codes" variant="primary" className="mb-3 w-full"><Tickets className="size-4" aria-hidden /> Pro codes</ButtonLink>}
      <Card>
        <p className="tabular text-[34px] font-bold leading-none text-white">RM {PRICE} <span className="text-base font-medium text-silver-400">for one year</span></p>
        <ul className="mt-5 space-y-4">
          {PRO_TOOLS.map(t => (
            <li key={t.id} className="flex gap-3">
              <Check className="mt-0.5 size-[18px] shrink-0 text-good" aria-hidden />
              <span>
                <span className="block font-semibold text-white">{t.name}</span>
                <span className="block text-sm text-silver-400">{t.what}</span>
              </span>
            </li>
          ))}
        </ul>
        {!s.owner && <ButtonLink to="/pro/buy" variant="primary" className="mt-5 w-full">{own || ended ? 'Renew for one year' : 'Buy Pro'}</ButtonLink>}
        {!s.owner && <p className="mt-2 text-center text-xs text-silver-500">Pay with DuitNow. You get a code and a receipt. {REFUND}</p>}
      </Card>

      {!s.owner && (
        <>
          <SectionTitle>Your code</SectionTitle>
          <CodeCard />
          {uid && s.kind && <Receipts until={s.until} />}
          {!student && known && (
            <>
              <SectionTitle>Our golf students</SectionTitle>
              <Card>
                <p className="text-sm text-silver-300">Pro is free while you are a student of Coach Iqbal. Type the coach code under <Link to="/coaching" className="font-semibold text-white underline underline-offset-2">Coaching</Link>. Pro opens when your coach approves you.</p>
              </Card>
            </>
          )}
        </>
      )}

      <SectionTitle>Always free</SectionTitle>
      <Card>
        <ul className="space-y-2 text-sm text-silver-300">
          {FREE_TOOLS.map(t => <li key={t} className="flex gap-3"><Check className="mt-0.5 size-4 shrink-0 text-silver-400" aria-hidden />{t}</li>)}
        </ul>
        <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">Shots you record now are kept, so Pro can look back at them later.</p>
      </Card>
    </>
  )
}

/** What this person has paid. A free code has no receipt. */
function Receipts({ until }: { until?: string | null }) {
  const [list, setList] = useState<Receipt[]>([])
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<Receipt | null>(null)
  // A new end date means that a code was used or taken back.
  useEffect(() => {
    let on = true
    myReceipts().then(l => on && (setList(l), setFailed(false)), () => on && setFailed(true))
    return () => {
      on = false
    }
  }, [until])
  if (!list.length && !failed) return null
  return (
    <>
      <SectionTitle>Your receipts</SectionTitle>
      {!list.length ? <Notice>Your receipts need internet. Open this page again when you are online.</Notice> : (
        <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
          {list.map(x => (
            <li key={x.no}>
              <button type="button" onClick={() => setOpen(x)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-ink-800">
                <span>
                  <span className="block font-semibold text-white">{receiptNo(x.no)}</span>
                  <span className="block text-sm text-silver-400">{x.stopped ? `Cancelled on ${receiptDay(x.stopped)}` : `${receiptDay(x.made)} · RM ${Number(x.amount)}`}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-silver-500" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <ReceiptSheet receipt={open} onClose={() => setOpen(null)} />}
    </>
  )
}
