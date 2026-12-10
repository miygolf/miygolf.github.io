import { useSyncExternalStore } from 'react'
import type { Bench } from '../lib/sg'

/** The strokes-gained benchmark (8–16 handicap or PGA Tour), remembered on this device and shared by every screen. */
const KEY = 'miy.sgBench'
const EVENT = 'miy-sg-bench'

const read = (): Bench => (localStorage.getItem(KEY) === 'tour' ? 'tour' : 'hcp')
const subscribe = (cb: () => void) => {
  const onStorage = (e: StorageEvent) => e.key === KEY && cb()
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', onStorage)
  }
}

export function useSgBench(): [Bench, (b: Bench) => void] {
  const bench = useSyncExternalStore(subscribe, read, () => 'hcp' as Bench)
  const set = (b: Bench) => {
    localStorage.setItem(KEY, b)
    window.dispatchEvent(new Event(EVENT))
  }
  return [bench, set]
}
