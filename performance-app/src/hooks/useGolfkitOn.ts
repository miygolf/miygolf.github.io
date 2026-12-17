import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { golfkitConfigured } from '../lib/golfkit'

const FLAG = 'miy.gk.on' // only "1"/"0": whether the owner switched the guide on. No GolfKit data.

/** True when the player is signed in and the owner has switched the Course guide on. */
export function useGolfkitOn(): boolean {
  const { session } = useAuth()
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(FLAG) === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (!session) return
    let live = true
    void golfkitConfigured().then(v => {
      if (!live) return
      setOn(v)
      try {
        localStorage.setItem(FLAG, v ? '1' : '0')
      } catch {
        /* ignore */
      }
    })
    return () => {
      live = false
    }
  }, [session])
  return !!session && on
}
