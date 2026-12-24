/* Accounts and data are shared with NGShot, so one sign-in works in both. */
import { createClient, type Session } from '@supabase/supabase-js'
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined, key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const sb = url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null
export type { Session }
const need = () => { if (!sb) throw new Error('Accounts are not set up in this build.'); return sb }
const home = () => location.origin + location.pathname

export const signIn = async (email: string, password: string) => { const { error } = await need().auth.signInWithPassword({ email, password }); if (error) throw error }
export const signUp = async (email: string, password: string, name: string) => {
  const { data, error } = await need().auth.signUp({ email, password, options: { emailRedirectTo: home(), data: { full_name: name } } })
  if (error) throw error
  return { needsConfirm: !data.session }
}
export const sendReset = async (email: string) => { const { error } = await need().auth.resetPasswordForEmail(email, { redirectTo: home() + '?reset=1' }); if (error) throw error }
export const newPassword = async (password: string) => { const { error } = await need().auth.updateUser({ password }); if (error) throw error }
export const signOut = async () => { await sb?.auth.signOut({ scope: 'local' }) }

/** One plain sentence for any error. */
export function say(e: unknown): string {
  const x = e as { message?: string; code?: string; status?: number }, m = x?.message ?? ''
  if (/Invalid login/i.test(m)) return 'That email and password do not match.'
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.'
  if (/not confirmed/i.test(m)) return 'Open the link in your email first, then sign in.'
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a few minutes.'
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) return 'No internet right now. Try again when you are online.'
  if (x?.code === '42P01' || x?.code === 'PGRST205' || x?.code === 'PGRST202' || /Bucket not found/i.test(m)) return 'Cloud saving is not switched on yet.'
  if (x?.code === '42501' || /row-level security/i.test(m)) return 'You do not have access to that.'
  return m || 'Something went wrong. Try again.'
}
/** True when the coach has not run the database setup yet. */
export const notSetUp = (e: unknown) => say(e) === 'Cloud saving is not switched on yet.'
