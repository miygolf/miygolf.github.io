import { blanks } from '../lib/games'
import { onlyNine } from '../lib/rounds'
import type { Round } from '../lib/types'
import Sheet from './Sheet'
import { Button } from './ui'

/** Nothing left to ask before the round is finished. */
export const readyToFinish = (r: Round) => !blanks(r).length && !r.holes.some(h => h.guess)

/** Shown when a round is finished with something missing: what, for whom, and what it costs. */
export default function FinishSheet({ round, onClose, onGo, onFinish }: { round: Round; onClose: () => void; onGo: (idx: number) => void; onFinish: (nine?: 0 | 9) => void }) {
  const nine = onlyNine(round)
  const all = nine == null ? blanks(round) : []
  const size = 1 + (round.partners?.length ?? 0)
  // Holes nobody has played are said once, not once per player.
  const nobody = size > 1 && all.length === size ? all[0].holes.filter(n => all.every(b => b.holes.includes(n))) : []
  const empty = all.map(b => ({ ...b, holes: b.holes.filter(n => !nobody.includes(n)) })).filter(b => b.holes.length)
  const mine = all.some(b => b.id === 'me')
  const others = empty.some(b => b.id !== 'me')
  const guess = round.holes.filter((h, i) => h.guess && (nine == null || (i >= nine && i < nine + 9))).map(h => h.number)
  const game = round.game ?? 'stroke'
  const holes = (ns: number[], label: string) => (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {ns.map(n => (
        <button key={n} type="button" aria-label={`${label}: go to hole ${n}`} onClick={() => onGo(n - 1)} className="tabular grid h-11 min-w-11 place-items-center rounded-xl border border-white/10 bg-ink-850 px-2 font-semibold text-white active:bg-ink-700">{n}</button>
      ))}
    </div>
  )
  return (
    <Sheet title="Finish the round?" onClose={onClose}>
      <div className="space-y-4">
        {nine != null && (
          <div className="rounded-2xl border border-white/10 bg-ink-900 p-4">
            <p className="font-semibold text-white">You played the {nine ? 'back' : 'front'} nine only</p>
            <p className="mt-1 text-sm text-silver-400">Save it as a 9-hole round and it counts in your averages, and for your handicap together with another nine. Course handicaps are halved.</p>
            <Button variant="primary" className="mt-3 w-full" onClick={() => onFinish(nine)}>Finish as 9 holes</Button>
          </div>
        )}
        {nobody.length > 0 && (
          <div>
            <p className="font-semibold text-white">{nobody.length === 1 ? 'One hole has' : `${nobody.length} holes have`} no scores at all</p>
            {holes(nobody, 'No scores')}
          </div>
        )}
        {empty.map(b => (
          <div key={b.id}>
            <p className="font-semibold text-white">{b.name}: {b.holes.length === 1 ? 'one hole has' : `${b.holes.length} holes have`} no score</p>
            {holes(b.holes, b.name)}
          </div>
        ))}
        {guess.length > 0 && (
          <div>
            <p className="font-semibold text-white">Par not checked</p>
            <p className="mt-0.5 text-sm text-silver-400">There is no par on the map for {guess.length === 1 ? 'this hole' : 'these holes'}, so a common one was used.</p>
            {holes(guess, 'Check par')}
          </div>
        )}
        {mine && <p className="text-sm text-warn">With a hole empty, this round does not count for your handicap or averages. If you picked up, tap the hole and choose “Pick up”: then it counts.</p>}
        {others && <p className="text-sm text-silver-400">{game === 'stableford' ? 'An empty hole gives 0 points.' : game === 'stroke' ? 'A player without a full card gets no result.' : 'An empty hole counts as lost.'}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Button onClick={onClose}>Keep scoring</Button>
          <Button variant={nine == null ? 'primary' : undefined} onClick={() => onFinish()}>{nine != null ? 'Keep 18 holes' : 'Finish anyway'}</Button>
        </div>
      </div>
    </Sheet>
  )
}
