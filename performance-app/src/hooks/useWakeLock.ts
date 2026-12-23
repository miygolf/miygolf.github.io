import { useCallback, useEffect, useState } from 'react'

const KEY = 'ng.keepOn'
export const wakeLockSupported = 'wakeLock' in navigator

/** "Keep screen on", remembered on the phone. Off by default: it uses battery. */
export function useWakeLock(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => wakeLockSupported && localStorage.getItem(KEY) === '1')
  useEffect(() => {
    if (!on) return
    let lock: WakeLockSentinel | null = null
    let gone = false
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const l = await navigator.wakeLock.request('screen')
        if (gone) void l.release()
        else lock = l
      } catch {
        // Battery saver can refuse; the screen then behaves as usual.
      }
    }
    // The phone drops the lock whenever the app is hidden, so ask again on return.
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
  const set = useCallback((v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0')
    setOn(v)
  }, [])
  return [on, set]
}
