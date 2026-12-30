import { useState, type FormEvent } from 'react'
import { myReceipts, redeemCode, usePro } from '../lib/pro'
import { receiptDay, type Receipt } from '../lib/receipt'
import ReceiptSheet from './ReceiptSheet'
import { Button, ButtonLink, Card, Field, inputCls, Notice } from './ui'

const plain = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Type a code. A code that was paid for brings its receipt at once. */
export function CodeCard() {
  const { uid } = usePro()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const use = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const r = await redeemCode(uid!, code)
      const used = plain(code)
      setCode('')
      setMsg({ tone: 'success', text: `Pro is on until ${receiptDay(r.until!)}.` })
      // Without it (no internet now) the receipt stays on the NGShot Pro page.
      const paid = (await myReceipts().catch(() => [])).find(x => plain(x.code) === used)
      if (paid) setReceipt(paid)
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }
  return (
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
      {receipt && <ReceiptSheet receipt={receipt} onClose={() => setReceipt(null)} />}
    </Card>
  )
}
