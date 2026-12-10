import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { refreshNotices } from '../lib/notices'

/**
 * Keeps the coaching "New" notices fresh: on start, every 3 minutes, when the
 * app comes back to the front or online, and when a phone notification arrives.
 * Also follows a tapped notification when the app was already open.
 */
export function useNoticeRunner() {
  const { session } = useAuth()
  const uid = session?.user.id ?? null
  const nav = useNavigate()

  useEffect(() => {
    const run = () => void refreshNotices(uid)
    run()
    if (!uid) return
    const timer = setInterval(run, 3 * 60 * 1000)
    const onVisible = () => document.visibilityState === 'visible' && run()
    const base = import.meta.env.BASE_URL
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'miy-push') run()
      if (e.data?.type === 'miy-open' && typeof e.data.url === 'string') {
        const u = new URL(e.data.url)
        if (u.origin === location.origin && u.pathname.startsWith(base)) nav('/' + u.pathname.slice(base.length))
      }
    }
    window.addEventListener('online', run)
    document.addEventListener('visibilitychange', onVisible)
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', onVisible)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [uid, nav])
}
