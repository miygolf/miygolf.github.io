import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { cloudCoach, sampleCoach, type CoachApi } from '../lib/coach'
import { getMeta, setMeta } from '../lib/db'
import { cloudConfigured } from '../lib/supabase'

const SAMPLE_KEY = 'miy.coachSample'

export const sampleOn = () => sessionStorage.getItem(SAMPLE_KEY) === '1'
export const setSample = (on: boolean) => (on ? sessionStorage.setItem(SAMPLE_KEY, '1') : sessionStorage.removeItem(SAMPLE_KEY))

/**
 * The coaching data source: the cloud for a signed-in person, the sample
 * preview when it is turned on, otherwise null (with the reason).
 */
export function useCoachApi(): { api: CoachApi | null; reason: 'no-cloud' | 'signed-out' | 'loading' | null } {
  const { session, loading } = useAuth()
  useLocation() // re-read the preview flag after navigation
  const sample = sampleOn()
  const uid = session?.user.id ?? null
  const api = useMemo(() => (sample ? sampleCoach() : uid ? cloudCoach(uid) : null), [sample, uid])
  if (api) return { api, reason: null }
  if (!cloudConfigured) return { api: null, reason: 'no-cloud' }
  return { api: null, reason: loading ? 'loading' : 'signed-out' }
}

export interface Remote<T> {
  data: T | undefined
  error: string | null
  loading: boolean
  /** Set when the data shown is the copy saved on this device, not fresh from the cloud. */
  savedAt: string | null
  reload: () => void
}

/**
 * Loads cloud data and, when `save` is on, keeps a copy on the device so it
 * can still be read offline. `key` names the data and must include the
 * account id; a null key loads nothing.
 */
export function useRemote<T>(key: string | null, load: () => Promise<T>, save = true): Remote<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    let live = true
    const fn = loadRef.current
    if (!key) {
      setLoading(false)
      return
    }
    setLoading(true)
    ;(async () => {
      if (save && tick === 0) {
        const saved = await getMeta<{ at: string; data: T } | null>(`cache.${key}`, null)
        if (live && saved) {
          setData(saved.data)
          setSavedAt(saved.at)
        }
      }
      try {
        const fresh = await fn()
        if (!live) return
        setData(fresh)
        setSavedAt(null)
        setError(null)
        if (save) await setMeta(`cache.${key}`, { at: new Date().toISOString(), data: fresh })
      } catch (e) {
        if (!live) return
        setError(!navigator.onLine ? "You're offline." : e instanceof Error ? e.message : String(e))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [key, tick, save])

  const reload = useCallback(() => setTick(t => t + 1), [])
  return { data, error, loading, savedAt, reload }
}
