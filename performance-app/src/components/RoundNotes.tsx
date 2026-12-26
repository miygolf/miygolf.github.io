import { useEffect, useRef, useState } from 'react'
import { mutateRound } from '../lib/db'
import type { Round } from '../lib/types'
import { inputCls, cx } from './ui'

/** Free text about the round. Saved a moment after typing stops, and when leaving the box. */
export default function RoundNotes({ round }: { round: Round }) {
  const [text, setText] = useState(round.notes ?? '')
  const [state, setState] = useState<'idle' | 'typing' | 'saved'>('idle')
  const latest = useRef<string | null>(null)
  const save = async () => {
    if (latest.current == null) return
    const v = latest.current.trim().slice(0, 2000)
    latest.current = null
    await mutateRound(round.id, r => {
      const n = { ...r, notes: v }
      if (!v) delete (n as Round).notes
      return n
    })
    setState('saved')
  }
  // Notes that arrive from another device show up, unless something is being typed here.
  const [shown, setShown] = useState(round.notes)
  if (round.notes !== shown && latest.current == null) {
    setShown(round.notes)
    setText(round.notes ?? '')
  }
  const saver = useRef(save)
  saver.current = save
  useEffect(() => {
    if (state !== 'typing') return
    const t = setTimeout(() => void saver.current(), 900)
    return () => clearTimeout(t)
  }, [text, state])
  useEffect(() => () => void saver.current(), [])
  return (
    <div>
      <textarea
        className={cx(inputCls, 'h-auto min-h-24 py-3 leading-relaxed')}
        aria-label="Notes about this round"
        placeholder="Wind, how you felt, what to practise next…"
        maxLength={2000}
        value={text}
        onChange={e => {
          latest.current = e.target.value
          setText(e.target.value)
          setState('typing')
        }}
        onBlur={() => void save()}
      />
      <p className="mt-1 text-xs text-silver-500" role="status">{state === 'saved' ? 'Saved.' : 'Saves by itself. A linked coach can read it.'}</p>
    </div>
  )
}
