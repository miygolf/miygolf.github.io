import { useEffect } from 'react'
import { useAuth } from '../lib/auth'
import { refreshPro } from '../lib/pro'

/** Keeps "who has Pro" fresh: on start, after signing in, and when the app comes back to the front or online. */
export function useProRunner() {
  const { session } = useAuth()
  const uid = session?.user.id ?? null
  useEffect(() => {
    void refreshPro(uid, true)
    const run = () => document.visibilityState === 'visible' && void refreshPro(uid)
    window.addEventListener('online', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [uid])
}
