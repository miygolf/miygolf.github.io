import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { syncNow } from './sync'
import { disablePush, refreshPush } from './push'

interface AuthState {
  session: Session | null
  loading: boolean
  email: string | null
}

const AuthCtx = createContext<AuthState>({ session: null, loading: false, email: null })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(!!supabase)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN') {
        void syncNow()
        void refreshPush()
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return <AuthCtx.Provider value={{ session, loading, email: session?.user.email ?? null }}>{children}</AuthCtx.Provider>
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

export async function signOut() {
  // Stop this phone's notifications first, while still signed in.
  await disablePush().catch(() => undefined)
  await supabase?.auth.signOut()
}
