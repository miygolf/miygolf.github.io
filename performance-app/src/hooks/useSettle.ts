import { useEffect, useState } from 'react'

/**
 * True for a moment after `key` changes. A panel that has just been swapped for the next question must not take
 * the second half of a double tap, so it takes no taps meanwhile. Not on first showing.
 */
export function useSettle(key: string | number, ms = 450) {
  const [settled, setSettled] = useState(key)
  useEffect(() => {
    if (settled === key) return
    const t = setTimeout(() => setSettled(key), ms)
    return () => clearTimeout(t)
  }, [key, settled, ms])
  return settled !== key
}
