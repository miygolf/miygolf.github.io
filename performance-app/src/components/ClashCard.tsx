import { GitMerge } from 'lucide-react'
import { mutateRound } from '../lib/db'
import { openClashes, settle } from '../lib/merge'
import { shotsOf } from '../lib/shots'
import type { Clash, HoleScore, Round } from '../lib/types'
import { Button } from './ui'

/** "5, 2 putts, 4 shots": enough to tell two versions of a hole apart. */
function words(c: Partial<HoleScore>) {
  const shots = shotsOf(c as HoleScore).length
  return [c.strokes != null ? `Score ${c.strokes}` : c.picked ? 'Picked up' : 'No score', c.putts != null && `${c.putts} putt${c.putts === 1 ? '' : 's'}`, shots > 0 && `${shots} shot${shots === 1 ? '' : 's'}`].filter(Boolean).join(', ')
}

function now(round: Round, c: Clash): Partial<HoleScore> {
  if (!c.who) return round.holes[c.hole]
  const p = round.partners?.find(x => x.id === c.who)
  return { strokes: p?.strokes[c.hole] ?? null, picked: p?.picked?.includes(c.hole) }
}

/** Two devices filled in the same hole differently. Both are kept until the player says which one is right. */
export default function ClashCard({ round, className = '' }: { round: Round; className?: string }) {
  const open = openClashes(round)
  if (!open.length || round.sample) return null
  const [c] = open
  const n = round.holes[c.hole].number
  const who = c.who && round.partners?.find(p => p.id === c.who)?.name
  const choose = (other: boolean) => void mutateRound(round.id, r => settle(r, c, other))
  const [here, there] = [words(now(round, c)), words(c.card)]
  // The same in words: then it is the details of the shots that differ.
  const alike = here === there
  return (
    <section className={`rounded-2xl border border-warn/40 bg-ink-900 p-4 text-sm ${className}`} aria-label={`Hole ${n} was changed on two devices`}>
      <p className="flex items-center gap-2 font-semibold text-white"><GitMerge className="size-4 shrink-0 text-warn" aria-hidden /> Hole {n}{who ? `, ${who}` : ''}: two different entries</p>
      <p className="mt-1 text-silver-300">It was changed on two of your devices. Which one is right?{alike ? ' The shots differ.' : ''}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="primary" className="!h-auto min-h-12 flex-col !gap-0 !px-2 py-2 text-sm" onClick={() => choose(false)}><span>{here}</span><span className="text-xs font-normal opacity-70">Shown now</span></Button>
        <Button className="!h-auto min-h-12 flex-col !gap-0 !px-2 py-2 text-sm" onClick={() => choose(true)}><span>{there}</span><span className="text-xs font-normal opacity-70">Other entry</span></Button>
      </div>
      {open.length > 1 && <p className="mt-2 text-xs text-silver-400">{open.length - 1} more to check after this.</p>}
    </section>
  )
}
