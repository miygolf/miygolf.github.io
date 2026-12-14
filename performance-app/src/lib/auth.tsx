import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { syncNow } from './sync'
import { disablePush, refreshPush } from './push'

interface AuthState {
  session: Session | null
  loading: boolean
  email: string | null
  /** Opened from a "reset your password" email: the app asks for a new password. */
  recovery: boolean
  endRecovery: () => void
}

const AuthCtx = createContext<AuthState>({ session: null, loading: false, email: null, recovery: false, endRecovery: () => {} })

// Read before Supabase tidies the address bar. The reset email links to …/profile?reset=1.
const openedFromReset =
  typeof window !== 'undefined' && (new URLSearchParams(window.location.search).has('reset') || /type=recovery/.test(window.location.hash))

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(!!supabase)
  const [recovery, setRecovery] = useState(openedFromReset && !!supabase)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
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

  return <AuthCtx.Provider value={{ session, loading, email: session?.user.email ?? null, recovery, endRecovery }}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)

const redirectTo = () => window.location.origin + import.meta.env.BASE_URL + 'profile'

export async function signInWithPassword(email: string, password: string) {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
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
  await supabase?.auth.signOut()
}
