import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useLocation } from 'react-router-dom'
import { Cloud, Download, FileSpreadsheet, KeyRound, LogOut, Mail, RefreshCw, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import { useProfile, usePendingCount } from '../hooks/useData'
import { useOnline } from '../hooks/useOnline'
import { useInstall } from '../hooks/useInstall'
import { db, saveProfile } from '../lib/db'
import { changePassword, giveCode, sendMagicLink, sendPasswordReset, signInWithPassword, signOut, signUp, useAuth } from '../lib/auth'
import { cloudConfigured } from '../lib/supabase'
import { usePro } from '../lib/pro'
import { lastSync, syncNow } from '../lib/sync'
import { clearSampleRounds, loadSampleRounds } from '../lib/sample'
import type { Role, Units } from '../lib/types'
import { formatHandicap } from '../lib/stats'
import { Button, ButtonLink, Card, Field, Notice, PageHeader, SectionTitle, Segmented, inputCls } from '../components/ui'
import { localDay, makeBackup, readBackup, restoreBackup, roundsCsv, saveFile } from '../lib/backup'
import { loadTheme, saveTheme, type Theme } from '../lib/theme'
import { isIOS } from '../lib/platform'
import NotificationsCard from '../components/NotificationsCard'

export default function Profile() {
  return (
    <>
      <PageHeader title="Profile & Settings" />
      <PlayerForm />
      <UnitsCard />
      <SectionTitle>Appearance</SectionTitle>
      <ThemeCard />
      <SectionTitle>Account</SectionTitle>
      <div id="account" className="scroll-mt-20"><AccountCard /></div>
      <ProRow />
      {cloudConfigured && (
        <>
          <SectionTitle>Notifications</SectionTitle>
          <NotificationsCard />
        </>
      )}
      <SectionTitle>Data synchronisation</SectionTitle>
      <SyncCard />
      <SectionTitle>App</SectionTitle>
      <AppCard />
      <SectionTitle>Galaxy Watch</SectionTitle>
      <WatchCard />
      <SectionTitle>Your data</SectionTitle>
      <DataCard />
    </>
  )
}

function PlayerForm() {
  const p = useProfile()
  const [name, setName] = useState('')
  const [hcp, setHcp] = useState('')
  const [club, setClub] = useState('')
  const [role, setRole] = useState<Role>('player')
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const loadedAt = p.updatedAt
  // The fields the player edited: a sync arriving mid-edit never wipes them, and only they are saved.
  const dirty = useRef(new Set<'fullName' | 'handicap' | 'homeClub' | 'role'>())
  const edit = <T,>(field: 'fullName' | 'handicap' | 'homeClub' | 'role', set: (v: T) => void) => (v: T) => {
    dirty.current.add(field)
    set(v)
  }

  useEffect(() => {
    const own = dirty.current
    if (!own.has('fullName')) setName(p.fullName)
    if (!own.has('handicap')) setHcp(formatHandicap(p.handicap))
    if (!own.has('homeClub')) setClub(p.homeClub)
    if (!own.has('role')) setRole(p.role)
    // Refill only when the stored profile changes (e.g. after a sync).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedAt])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = hcp.trim().replace(',', '.').replace(/^\+/, '-')
    let handicap: number | null = null
    if (trimmed) {
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n < -10 || n > 54) return setMsg({ tone: 'error', text: 'Handicap must be a number between +10 and 54.' })
      handicap = Math.round(n * 10) / 10
    }
    const all = { fullName: name.trim().slice(0, 80), handicap, homeClub: club.trim().slice(0, 80), role }
    await saveProfile(Object.fromEntries(Object.entries(all).filter(([k]) => dirty.current.has(k as keyof typeof all))))
    dirty.current.clear()
    setMsg({ tone: 'success', text: 'Profile saved.' })
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold text-white">Player profile</h2>
        <Field label="Name">
          <input className={inputCls} value={name} onChange={e => edit('fullName', setName)(e.target.value)} autoComplete="name" placeholder="Your name" maxLength={80} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Handicap" hint="Plus handicap: use + (e.g. +2)">
            <input className={inputCls} value={hcp} onChange={e => edit('handicap', setHcp)(e.target.value)} inputMode="decimal" placeholder="e.g. 12.4" />
          </Field>
          <Field label="Home club">
            <input className={inputCls} value={club} onChange={e => edit('homeClub', setClub)(e.target.value)} placeholder="Optional" maxLength={80} />
          </Field>
        </div>
        <Field label="I use the app as" group>
          <Segmented<Role> label="Role" value={role} onChange={edit('role', setRole)} options={[{ value: 'player', label: 'Player' }, { value: 'coach', label: 'Coach' }]} />
        </Field>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <Button type="submit" variant="primary" className="w-full">
          Save profile
        </Button>
      </form>
    </Card>
  )
}

function ProRow() {
  const { known, status: s, own, student } = usePro()
  if (!known || s.off || !cloudConfigured) return null
  return (
    <Card className="mt-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="font-semibold text-white">NGShot Pro</div>
        <div className="text-sm text-silver-400">{s.owner ? 'Always on: you are the owner' : own ? `On until ${new Date(s.until!).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : student ? 'On, free for students' : s.until ? 'Ended' : 'Not on'}</div>
      </div>
      <ButtonLink to={s.owner ? '/pro/codes' : '/pro'} className="!h-10 shrink-0 !px-3.5 text-sm">{s.owner ? 'Pro codes' : own || student ? 'Details' : 'See Pro'}</ButtonLink>
    </Card>
  )
}

function UnitsCard() {
  const p = useProfile()
  return (
    <Card className="mt-3">
      <Field label="Distance units" group>
        <Segmented<Units> label="Distance units" value={p.units} onChange={units => saveProfile({ units })} options={[{ value: 'yards', label: 'Yards' }, { value: 'metres', label: 'Metres' }]} />
      </Field>
    </Card>
  )
}

function AccountCard() {
  // The "Sign in again" chip at the top of every screen leads here, also when Profile is already open.
  const { hash, key } = useLocation()
  useEffect(() => {
    if (hash !== '#account') return
    const t = window.setTimeout(() => document.getElementById('account')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300)
    return () => window.clearTimeout(t)
  }, [hash, key])
  const { session, email, ended, needsCode, loading, recovery, endRecovery } = useAuth()
  const online = useOnline()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [em, setEm] = useState('')
  useEffect(() => {
    if (ended) setEm(e => e || ended)
  }, [ended])
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null)

  if (!cloudConfigured)
    return (
      <Card>
        <div className="flex gap-3">
          <Cloud className="mt-0.5 size-5 shrink-0 text-silver-400" aria-hidden />
          <p className="text-sm text-silver-300">
            Accounts and cloud sync are not switched on in this version yet. Everything you enter is saved safely on this device and works offline.
          </p>
        </div>
      </Card>
    )
  if (loading) return <Card><p className="text-sm text-silver-400">Checking your account…</p></Card>
  if (session)
    return (
      <Card>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs uppercase tracking-[0.12em] text-silver-400">Signed in as</div>
            <div className="truncate font-semibold text-white">{email}</div>
          </div>
          <Button onClick={() => signOut()}>
            <LogOut className="size-4" aria-hidden /> Sign out
          </Button>
        </div>
        {needsCode && <CodeForm />}
        <PasswordForm recovery={recovery} onDone={endRecovery} />
      </Card>
    )

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true)
    setMsg(null)
    try {
      const text = await fn()
      if (text) setMsg({ tone: 'success', text })
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Please try again.' })
    } finally {
      setBusy(false)
    }
  }
  const valid = /^\S+@\S+\.\S+$/.test(em.trim())

  return (
    <Card>
      <form
        className="space-y-4"
        noValidate
        onSubmit={e => {
          e.preventDefault()
          if (!valid) return setMsg({ tone: 'error', text: 'Enter a valid email address.' })
          if (pw.length < 8) return setMsg({ tone: 'error', text: 'Password needs at least 8 characters.' })
          void run(async () => {
            if (mode === 'signin') {
              await signInWithPassword(em.trim(), pw)
              return void endRecovery()
            }
            const r = await signUp(em.trim(), pw)
            return r.needsConfirm ? 'Check your email to confirm your account, then sign in.' : 'Account created.'
          })
        }}
      >
        <Segmented label="Sign in or create account" value={mode} onChange={setMode} options={[{ value: 'signin', label: 'Sign in' }, { value: 'signup', label: 'Create account' }]} />
        {ended ? (
          <Notice tone="error">Your sign-in on this phone has ended, so new rounds are not being backed up. Sign in again to carry on. Everything is still on this phone.</Notice>
        ) : (
          <p className="text-sm text-silver-400">Sign in to back up your rounds and use them on more than one device.</p>
        )}
        <Field label="Email">
          <input className={inputCls} type="email" value={em} onChange={e => setEm(e.target.value)} autoComplete="email" inputMode="email" />
        </Field>
        <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
          <input className={inputCls} type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} />
        </Field>
        {mode === 'signin' && (
          <button
            type="button"
            className="-mt-2 text-sm font-semibold text-silver-200 underline-offset-4 hover:underline disabled:opacity-50"
            disabled={busy || !online}
            onClick={() => {
              if (!valid) return setMsg({ tone: 'error', text: 'Type your email above first, then tap Forgot password.' })
              void run(async () => {
                await sendPasswordReset(em.trim())
                return `Password reset link sent to ${em.trim()}. Open it on this phone, then choose a new password.`
              })
            }}
          >
            Forgot password?
          </button>
        )}
        {recovery && !msg && <Notice tone="error">This password reset link has expired or was already used. Type your email and tap Forgot password to get a new one.</Notice>}
        {!online && <Notice>You are offline. Signing in needs an internet connection.</Notice>}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <Button type="submit" variant="primary" className="w-full" disabled={busy || !online}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>
        {mode === 'signin' && (
          <Button
            variant="ghost"
            className="w-full"
            disabled={busy || !online}
            onClick={() => {
              if (!valid) return setMsg({ tone: 'error', text: 'Enter your email first.' })
              void run(async () => {
                await sendMagicLink(em.trim())
                return 'Sign-in link sent. Open it on this phone.'
              })
            }}
          >
            <Mail className="size-4" aria-hidden /> Email me a sign-in link instead
          </Button>
        )}
      </form>
    </Card>
  )
}

/** Two-step sign-in, switched on in Nusa Planner for the whole account: the code from the authenticator app. */
function CodeForm() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const online = useOnline()
  return (
    <form
      className="mt-4 space-y-4 border-t border-white/10 pt-4"
      noValidate
      onSubmit={async e => {
        e.preventDefault()
        const digits = code.replace(/\D/g, '')
        if (digits.length !== 6) return setMsg('Type the 6 digits.')
        setBusy(true)
        setMsg(null)
        try {
          await giveCode(digits)
        } catch (err) {
          setMsg(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
          setBusy(false)
        }
      }}
    >
      <h3 className="font-semibold text-white">Two-step sign-in</h3>
      <p className="text-sm text-silver-400">Open your authenticator app and type the code for Nusa Planner. Without it this phone is signed out again soon and stops syncing. Lost that phone? Message us on WhatsApp, 019-872 8829.</p>
      <Field label="6-digit code">
        <input className={inputCls} value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
      </Field>
      {!online && <Notice>You are offline. Checking the code needs an internet connection.</Notice>}
      {msg && <Notice tone="error">{msg}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={busy || !online}>
        {busy ? 'Checking…' : 'Continue'}
      </Button>
    </form>
  )
}

/** Change password while signed in. Opens by itself after a "reset your password" email link. */
function PasswordForm({ recovery, onDone }: { recovery: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(recovery)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const online = useOnline()
  const ref = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!recovery) return
    setOpen(true)
    // The reset link lands on Profile: bring the form into view.
    setTimeout(() => ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)
  }, [recovery])

  const close = () => {
    setOpen(false)
    setPw('')
    setPw2('')
    onDone()
  }

  if (!open)
    return (
      <div className="mt-4 border-t border-white/10 pt-4">
        {msg && <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
        <Button variant="ghost" className="w-full" onClick={() => { setMsg(null); setOpen(true) }}>
          <KeyRound className="size-4" aria-hidden /> Change password
        </Button>
      </div>
    )

  return (
    <form
      ref={ref}
      className="mt-4 space-y-4 border-t border-white/10 pt-4"
      noValidate
      onSubmit={async e => {
        e.preventDefault()
        if (pw.length < 8) return setMsg({ tone: 'error', text: 'Password needs at least 8 characters.' })
        if (pw !== pw2) return setMsg({ tone: 'error', text: 'The two passwords do not match.' })
        setBusy(true)
        setMsg(null)
        try {
          await changePassword(pw)
          close()
          setMsg({ tone: 'success', text: 'Password changed. Use the new password next time you sign in.' })
        } catch (err) {
          setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Something went wrong. Please try again.' })
        } finally {
          setBusy(false)
        }
      }}
    >
      <h3 className="font-semibold text-white">{recovery ? 'Choose a new password' : 'Change password'}</h3>
      {recovery && <p className="text-sm text-silver-400">You opened a password reset link. Type a new password for this account.</p>}
      <Field label="New password" hint="At least 8 characters">
        <input className={inputCls} type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
      </Field>
      <Field label="Type it again">
        <input className={inputCls} type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" />
      </Field>
      {!online && <Notice>You are offline. Changing your password needs an internet connection.</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="grid grid-cols-2 gap-3">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || !online}>{busy ? 'Saving…' : 'Save password'}</Button>
      </div>
    </form>
  )
}

function SyncCard() {
  const { session, ended } = useAuth()
  const online = useOnline()
  const pending = usePendingCount()
  const last = useLiveQuery(() => lastSync(), [])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const status = !cloudConfigured ? 'Saved on this device only' : !session ? (ended ? 'Stopped — sign in again above' : 'Sign in to turn on sync') : !online ? 'Offline — will sync when back online' : pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : 'Up to date'

  return (
    <Card className="space-y-3">
      <Row label="Status" value={status} />
      <Row label="Last synced" value={last?.at ? new Date(last.at).toLocaleString() : 'Never'} />
      {(failure ?? last?.error) && session && <Notice tone="error">{failure ?? last?.error}</Notice>}
      {result && <Notice tone="success">{result}</Notice>}
      {cloudConfigured && session && (
        <Button
          className="w-full"
          disabled={busy || !online}
          onClick={async () => {
            setBusy(true)
            setResult(null)
            const r = await syncNow()
            setBusy(false)
            if (r.error) setResult(null)
            else setResult(r.pushed || r.pulled ? `Sent ${r.pushed}, received ${r.pulled}.` : 'Everything is up to date.')
            setFailure(r.error ?? null)
          }}
        >
          <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} aria-hidden /> {busy ? 'Syncing…' : 'Sync now'}
        </Button>
      )}
    </Card>
  )
}

function ThemeCard() {
  const [t, setT] = useState(loadTheme)
  return (
    <Card>
      <Segmented<Theme>
        label="Appearance"
        value={t}
        onChange={v => (saveTheme(v), setT(v))}
        options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }]}
      />
      <p className="mt-2 text-xs text-silver-500">Light is easiest to read in the sun. Auto follows your phone.</p>
    </Card>
  )
}

function AppCard() {
  const install = useInstall()
  return (
    <Card className="space-y-3">
      <Row label="Installed" value={install.installed ? 'Yes — running as an app' : 'No — running in the browser'} />
      {!install.installed && (
        install.canInstall ? (
          <Button variant="primary" className="w-full" onClick={() => install.install()}>
            <Download className="size-4" aria-hidden /> Install NGShot
          </Button>
        ) : (
          isIOS ? <p className="text-sm text-silver-400">To install: in Safari, tap the <b className="text-silver-200">Share</b> button, then <b className="text-silver-200">Add to Home Screen</b>.</p> : <p className="text-sm text-silver-400">To install: open the Chrome menu (⋮) and tap <b className="text-silver-200">Add to Home screen</b> or <b className="text-silver-200">Install app</b>.</p>
        )
      )}
      <Row label="Version" value={__APP_VERSION__} />
    </Card>
  )
}

/** The watch screen has no shop to come from: the player opens its address on the watch. */
function WatchCard() {
  const { session } = useAuth()
  return (
    <Card className="space-y-2 text-sm text-silver-300">
      <p>Distances and score on your wrist, for Galaxy Watch4 and later.</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>On the watch, open Samsung Internet. If it is not there, get it from the Play Store on the watch.</li>
        <li>Go to <b className="break-all text-white">{location.host}{import.meta.env.BASE_URL}watch</b> and allow location.</li>
        {cloudConfigured && <li>Sign in there {session ? 'with the same account' : 'and on this phone with the same account'}. A round started here is then on the watch too.</li>}
      </ol>
      <p className="text-xs text-silver-400">The watch screen is new and uses the watch's own GPS. Keep the phone's GPS page at hand on your first round.</p>
    </Card>
  )
}

function DataCard() {
  const hasSample = useLiveQuery(async () => (await db.rounds.toArray()).some(r => r.sample && !r.deleted), []) ?? false
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const today = localDay(new Date().toISOString())
  const report = (how: 'shared' | 'saved' | 'cancelled') => how === 'saved' && setMsg({ tone: 'success', text: 'Saved to your downloads.' })
  const exportData = async () => report(await saveFile(new Blob([await makeBackup()], { type: 'application/json' }), `ngshot-backup-${today}.json`, 'NGShot backup'))
  const exportCsv = async () => {
    const rounds = (await db.rounds.toArray()).filter(r => !r.deleted && !r.sample)
    if (!rounds.length) return setMsg({ tone: 'error', text: 'There are no rounds to export yet.' })
    report(await saveFile(new Blob([roundsCsv(rounds)], { type: 'text/csv' }), `ngshot-rounds-${today}.csv`, 'NGShot rounds'))
  }
  const restore = async (f: File) => {
    setMsg(null)
    try {
      const b = readBackup(await f.text())
      const when = b.exportedAt ? ` from ${new Date(b.exportedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''
      if (!confirm(`This backup${when} has ${b.rounds.length} rounds and ${b.courses.length} courses. Add them to this phone? Nothing here is removed, and newer copies are kept.`)) return
      const r = await restoreBackup(b)
      setMsg({ tone: 'success', text: (r.rounds + r.courses ? `Added ${r.rounds} rounds and ${r.courses} courses.` : 'Everything in that backup is already here.') + (b.skipped ? ` ${b.skipped} damaged entries were left out.` : '') })
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : 'That file could not be read.' })
    }
  }
  const erase = async () => {
    if (!confirm('Erase all rounds and settings on this device? Anything not synced to your account will be lost.')) return
    await signOut()
    await db.delete()
    location.reload()
  }
  return (
    <Card className="space-y-2.5">
      <Button className="w-full" onClick={exportData}>
        <Download className="size-4" aria-hidden /> Save a backup
      </Button>
      <Button className="w-full" onClick={() => file.current?.click()}>
        <RotateCcw className="size-4" aria-hidden /> Restore a backup
      </Button>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Backup file"
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void restore(f)
        }}
      />
      <Button className="w-full" onClick={exportCsv}>
        <FileSpreadsheet className="size-4" aria-hidden /> Rounds for Excel (CSV)
      </Button>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {hasSample ? (
        <Button className="w-full" onClick={() => clearSampleRounds()}>
          <Trash2 className="size-4" aria-hidden /> Remove sample rounds
        </Button>
      ) : (
        <Button className="w-full" onClick={() => loadSampleRounds()}>
          <Sparkles className="size-4" aria-hidden /> Load sample rounds
        </Button>
      )}
      <Button variant="danger" className="w-full" onClick={erase}>
        <Trash2 className="size-4" aria-hidden /> Erase all data on this device
      </Button>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <span className="text-silver-400">{label}</span>
      <span className="text-right font-medium text-silver-100">{value}</span>
    </div>
  )
}
