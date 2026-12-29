import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, MessageCircle, Tickets } from 'lucide-react'
import { FREE_TOOLS, PRICE, PRO_TOOLS, redeemCode, usePro } from '../lib/pro'
import { cloudConfigured } from '../lib/supabase'
import { Button, ButtonLink, Card, Field, inputCls, Notice, PageHeader, SectionTitle } from '../components/ui'

const longDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const WHATSAPP = `https://wa.me/60198728829?text=${encodeURIComponent(`Hi, I would like NGShot Pro (RM ${PRICE} for one year).`)}`

export default function Pro() {
  const { uid, known, status: s, own, student, open } = usePro()
  const ended = !own && !!s.until
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const use = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const r = await redeemCode(uid!, code)
      setCode('')
      setMsg({ tone: 'success', text: `Pro is on until ${longDay(r.until!)}.` })
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }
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
        {!s.owner && (
          <a href={WHATSAPP} target="_blank" rel="noopener" className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-[15px] font-semibold text-ink-950 active:bg-silver-200">
            <MessageCircle className="size-4" aria-hidden /> {own || ended ? 'Renew on WhatsApp' : 'Buy on WhatsApp'}
          </a>
        )}
        {!s.owner && <p className="mt-2 text-center text-xs text-silver-500">You get a code after paying. Type it below.</p>}
      </Card>

      {!s.owner && (
        <>
          <SectionTitle>Your code</SectionTitle>
          <Card>
            {uid ? (
              <form onSubmit={use} className="space-y-3">
                <Field label="Pro code">
                  <input className={`${inputCls} font-mono uppercase tracking-[0.12em]`} value={code} onChange={e => setCode(e.target.value.toUpperCase())} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH-JKLM" maxLength={20} />
                </Field>
                <Button type="submit" className="w-full" disabled={busy || !code.trim()}>{busy ? 'Please wait…' : 'Use this code'}</Button>
              </form>
            ) : (
              <>
                <p className="text-sm text-silver-300">Pro belongs to your account, so it works on all your devices. Sign in first.</p>
                <ButtonLink to="/profile" className="mt-3 w-full">Sign in or create an account</ButtonLink>
              </>
            )}
            {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
          </Card>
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
