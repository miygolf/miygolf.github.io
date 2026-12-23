import type { Goal } from '../lib/insights'
import { Card } from './ui'

/** The next score to break and where the strokes go now. `full` lists every leak, else the biggest two. */
export default function GoalCard({ goal, full }: { goal: Goal; full?: boolean }) {
  const list = goal.leaks.slice(0, full ? 4 : 2)
  const top = Math.max(...goal.leaks.map(l => l.perRound), 0.1)
  return (
    <Card>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[13px] text-silver-400">Next goal</div>
          <div className="text-[28px] font-semibold leading-tight tracking-tight text-white">Break {goal.target}</div>
        </div>
        <div className="pb-1 text-right text-xs text-silver-400">
          Average <b className="tabular text-silver-100">{goal.average.toFixed(1)}</b>
          <br />
          {goal.done > 0 ? `Done ${goal.done} time${goal.done === 1 ? '' : 's'} in ${goal.rounds} rounds` : `${goal.gap.toFixed(1)} strokes to find`}
        </div>
      </div>
      {list.length > 0 && (
        <>
          <p className="mb-2 mt-4 text-xs font-medium text-silver-300">Where strokes go, per 18 holes</p>
          <ul className="space-y-2.5">
            {list.map(l => (
              <li key={l.label}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="text-silver-200">{l.label}</span>
                  <b className="tabular text-white">{l.perRound.toFixed(1)}</b>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                  <div className="h-full rounded-full bg-silver-300" style={{ width: `${Math.max(3, (l.perRound / top) * 100)}%` }} />
                </div>
                {full && <p className="mt-0.5 text-xs text-silver-500">{l.hint}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      {full && <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">From your last {goal.rounds} finished rounds. The rows overlap: a three-putt can also be part of a double bogey, so don't add them up.</p>}
    </Card>
  )
}
