import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { syncNow } from './sync'
import { disablePush, refreshPush } from './push'

interface AuthState {
  session: Session | null
  loading: boolean
  email: string | null
  /** The server ended this phone's sign-in (new password, or two-step switched on in Nusa Planner): the email to sign in with again. */
  ended: string | null
  /** Opened from a "reset your password" email: the app asks for a new password. */
  recovery: boolean
  /** The account has two-step sign-in (Nusa Planner) and this phone has only given the password so far. */
  needsCode: boolean
  endRecovery: () => void
}

const AuthCtx = createContext<AuthState>({ session: null, loading: false, email: null, ended: null, needsCode: false, recovery: false, endRecovery: () => {} })

// Read before Supabase tidies the address bar. The reset email links to …/profile?reset=1.
const openedFromReset =
  typeof window !== 'undefined' && (new URLSearchParams(window.location.search).has('reset') || /type=recovery/.test(window.location.hash))

// The account this phone should be signed in to. Only signing out by hand forgets it, so when it is
// still here without a sign-in, the sign-in was ended by the server and nothing uploads any more.
const ACCOUNT = 'ngshot.account'
/** Supabase keeps the sign-in here. It stays when the internet is just away and goes when the server refuses it. */
const savedSignIn = () => Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))
const endedAccount = () => (savedSignIn() ? null : localStorage.getItem(ACCOUNT))

// A sign-in without the code is cancelled by the server as soon as a code is typed on another phone or in Nusa Planner.
const hasTwoStep = (s: Session) => !!s.user.factors?.some(f => f.factor_type === 'totp' && f.status === 'verified')
function gaveCode(s: Session) {
  try {
    return JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal === 'aal2'
  } catch {
    return true
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(!!supabase)
  const [recovery, setRecovery] = useState(openedFromReset && !!supabase)
  const [ended, setEnded] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) return
    const take = (s: Session | null) => {
      setSession(s)
      if (s?.user.email) localStorage.setItem(ACCOUNT, s.user.email)
      setEnded(s ? null : endedAccount())
    }
    supabase.auth.getSession().then(({ data }) => {
      take(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      take(s)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_IN') {
        void syncNow()
        void refreshPush()
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const endRecovery = () => {
    setRecovery(false)
    const url = new URL(window.location.href)
    if (url.searchParams.has('reset')) {
      url.searchParams.delete('reset')
      window.history.replaceState(window.history.state, '', url.toString())
    }
  }

  return <AuthCtx.Provider value={{ session, loading, email: session?.user.email ?? null, ended, needsCode: !!session && hasTwoStep(session) && !gaveCode(session), recovery, endRecovery }}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)

const redirectTo = () => window.location.origin + import.meta.env.BASE_URL + 'profile'

export async function signInWithPassword(email: string, password: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
}

/** The 6-digit code from the player's authenticator app, on top of the password. */
export async function giveCode(code: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { data, error } = await supabase.auth.mfa.listFactors()
  if (error) throw error
  // Switched off meanwhile: a fresh sign-in no longer asks.
  if (!data.totp.length) {
    const { error } = await supabase.auth.refreshSession()
    if (error) throw error
    return
  }
  const r = await supabase.auth.mfa.challengeAndVerify({ factorId: data.totp[0].id, code })
  if (r.error) throw r.error.code === 'mfa_verification_failed' ? new Error('That code is not right. Wait for the next one and type it again.') : r.error
}

export async function signUp(email: string, password: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } })
  if (error) throw error
  return { needsConfirm: !data.session }
}

export async function sendMagicLink(email: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } })
  if (error) throw error
}

/** Emails a link that opens the app's Profile page, where the player picks a new password. */
export async function sendPasswordReset(email: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() + '?reset=1' })
  if (error) throw error
}

export async function changePassword(password: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}

export async function signOut() {
  // Stop this phone's notifications first, while still signed in.
  await disablePush().catch(() => undefined)
  localStorage.removeItem(ACCOUNT)
  // This phone only. Without a scope Supabase signs the account out everywhere: other phones, the coach portal, Nusa Planner.
  await supabase?.auth.signOut({ scope: 'local' })
}
