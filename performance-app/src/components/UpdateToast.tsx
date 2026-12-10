import { useEffect } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from './ui'

/** Tells the user when a new version is ready, or when the app can work offline. */
export default function UpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW()

  // "Ready offline" is just information: hide it by itself after a few seconds.
  useEffect(() => {
    if (!offlineReady || needRefresh) return
    const t = setTimeout(() => setOfflineReady(false), 4000)
    return () => clearTimeout(t)
  }, [offlineReady, needRefresh, setOfflineReady])

  if (!needRefresh && !offlineReady) return null
  return (
    <div role="status" className="fixed inset-x-3 bottom-[88px] z-40 mx-auto max-w-md rounded-2xl border border-white/10 bg-ink-800/95 p-4 shadow-2xl backdrop-blur md:bottom-6">
      <p className="text-sm text-silver-100">{needRefresh ? 'A new version of MIY Golf is ready.' : 'MIY Golf is ready to work offline.'}</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button
          variant="ghost"
          className="h-10"
          onClick={() => {
            setNeedRefresh(false)
            setOfflineReady(false)
          }}
        >
          {needRefresh ? 'Later' : 'OK'}
        </Button>
        {needRefresh && (
          <Button variant="primary" className="h-10" onClick={() => updateServiceWorker(true)}>
            Update now
          </Button>
        )}
      </div>
    </div>
  )
}
