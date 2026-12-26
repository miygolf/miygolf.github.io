import { useState } from 'react'

const KEY = 'ng.shotMode'

/** How the scorecard opens: only the score, or every shot. Remembered on the phone. */
export function useShotMode(): ['score' | 'shots', (m: 'score' | 'shots') => void] {
  const [mode, setMode] = useState<'score' | 'shots'>(() => (localStorage.getItem(KEY) === 'shots' ? 'shots' : 'score'))
  return [
    mode,
    m => {
      localStorage.setItem(KEY, m)
      setMode(m)
    },
  ]
}
