import { useCallback, useEffect, useState } from 'react'

export const wakeLockSupported = 'wakeLock' in navigator

/** "Keep screen on", remembered on the device. Off by default on a phone: it uses battery. */
export function useWakeLock(key = 'ng.keepOn', standard = false): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => wakeLockSupported && (localStorage.getItem(key) ?? (standard ? '1' : '0')) === '1')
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
    localStorage.setItem(key, v ? '1' : '0')
    setOn(v)
  }, [key])
  return [on, set]
}
