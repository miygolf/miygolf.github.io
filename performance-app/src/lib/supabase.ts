import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Null when the app is built without Supabase settings. The app then runs in
 * "device only" mode: everything works and is kept on this phone, but there
 * is no account or cloud sync.
 */
export const supabase: SupabaseClient | null =
  url && anonKey && !url.includes('YOUR-PROJECT')
    ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null

export const cloudConfigured = supabase !== null
