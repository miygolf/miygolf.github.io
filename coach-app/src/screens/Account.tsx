import { useState, type FormEvent } from 'react'
import { newPassword, say, sb, sendReset, signIn, signUp } from '../lib/cloud.ts'
import { toast } from '../lib/store.ts'
import { Btn, Field, Note } from '../ui/bits.tsx'

export function SignIn({ coach }: { coach?: boolean }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in'), [name, setName] = useState(''), [email, setEmail] = useState(''), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  if (!sb) return <Note>Accounts are not set up in this build.</Note>
  const go = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true)
    try {
      if (mode === 'in') await signIn(email.trim(), pw)
      else if (mode === 'up') { const r = await signUp(email.trim(), pw, name.trim()); if (r.needsConfirm) setMsg('Check your email and open the link to finish. Then sign in here.') }
      else { await sendReset(email.trim()); setMsg('If that email has an account, a link to set a new password is on its way.') }
    } catch (x) { setErr(say(x)) }
    setBusy(false)
  }
  return <form onSubmit={go} className="space-y-4">
    {mode === 'up' && <Field label="Your name"><input className="field" autoComplete="name" maxLength={80} required value={name} onChange={e => setName(e.target.value)} /></Field>}
    <Field label="Email"><input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
    {mode !== 'reset' && <Field label="Password" hint={mode === 'up' ? 'At least 8 characters' : undefined}><input className="field" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} minLength={mode === 'up' ? 8 : undefined} required value={pw} onChange={e => setPw(e.target.value)} /></Field>}
    {err && <p role="alert" className="text-coral">{err}</p>}{msg && <p role="status" className="text-lime">{msg}</p>}
    <Btn look="main" type="submit" className="w-full" disabled={busy}>{busy ? 'One moment...' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send the link'}</Btn>
    <div className="flex flex-wrap justify-between">{!coach && <Btn look="quiet" className="-ml-3" onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setErr('') }}>{mode === 'up' ? 'I have an account' : 'Create an account'}</Btn>}<Btn look="quiet" className="-mr-3" onClick={() => { setMode(mode === 'reset' ? 'in' : 'reset'); setErr('') }}>{mode === 'reset' ? 'Back to sign in' : 'Forgot password'}</Btn></div>
    <p className="text-sm text-dim">Same account as NGShot.</p>
  </form>
}
export function NewPassword() {
  const [pw, setPw] = useState(''), [err, setErr] = useState('')
  return <form className="space-y-4" onSubmit={async e => { e.preventDefault(); try { await newPassword(pw); toast('Password changed.'); history.replaceState(null, '', location.pathname + '#/me'); dispatchEvent(new HashChangeEvent('hashchange')) } catch (x) { setErr(say(x)) } }}><Field label="New password" hint="At least 8 characters"><input className="field" type="password" autoComplete="new-password" minLength={8} required value={pw} onChange={e => setPw(e.target.value)} /></Field>{err && <p role="alert" className="text-coral">{err}</p>}<Btn look="main" type="submit" className="w-full">Save password</Btn></form>
}
