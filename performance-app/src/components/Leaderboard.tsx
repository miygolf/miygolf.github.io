import type { Round } from '../lib/types'
import { GAMES, gameName, lines, match, playersOf, skins, standing } from '../lib/games'
import { hasStrokeIndex } from '../lib/handicap'
import { fmt } from '../lib/stats'
import { cx } from './ui'

/** Everyone in the flight, best first, by the game being played. */
export default function Leaderboard({ round, me = 'You' }: { round: Round; me?: string }) {
  const g = round.game ?? 'stroke'
  const ls = lines(round, me)
  const sk = g === 'skins' ? skins(round) : null
  const m = g === 'match' ? match(round) : null
  const order = ls
    .map((l, i) => ({ l, i }))
    .sort((a, b) => {
      if (!a.l.thru || !b.l.thru) return b.l.thru - a.l.thru
      if (m && a.i < 2 && b.i < 2) return a.i === 0 ? -m.up : m.up
      if (g === 'skins') return sk!.won[b.i] - sk!.won[a.i]
      if (g === 'stableford') return b.l.points - 2 * b.l.thru - (a.l.points - 2 * a.l.thru)
      return a.l.netToPar - b.l.netToPar
    })
  const usesHcp = ls.some(l => l.hcp)
  const names = playersOf(round, me)
  return (
    <div>
      <p className="font-semibold text-white">{standing(round, me) ?? 'No scores yet'}</p>
      <p className="mt-0.5 text-xs text-silver-400">{GAMES.find(x => x.value === g)!.note}</p>
      <div className="-mx-1 mt-3 overflow-x-auto px-1">
        <table className="tabular w-full text-sm">
          <thead className="text-[11px] uppercase tracking-[0.08em] text-silver-400">
            <tr>
              <th className="py-2 text-left font-medium">Player</th>
              <th className="px-2 py-2 text-right font-medium">Thru</th>
              <th className="px-2 py-2 text-right font-medium">Gross</th>
              {usesHcp && <th className="px-2 py-2 text-right font-medium">Net</th>}
              <th className="py-2 pl-2 text-right font-medium">{g === 'skins' ? 'Skins' : g === 'stableford' ? 'Points' : usesHcp ? 'Net to par' : 'To par'}</th>
            </tr>
          </thead>
          <tbody>
            {order.map(({ l, i }, k) => (
              <tr key={l.id} className="border-t border-white/[0.06]">
                <td className="max-w-[9rem] py-2.5">
                  <span className={cx('block truncate font-semibold', k === 0 && l.thru ? 'text-white' : 'text-silver-200')}>{l.name}</span>
                  <span className="text-xs text-silver-500">{l.hcp == null ? 'No handicap' : `Handicap ${l.hcp < 0 ? '+' + -l.hcp : l.hcp}`}</span>
                </td>
                <td className="px-2 text-right text-silver-400">{l.thru || '–'}</td>
                <td className="px-2 text-right text-silver-200">{l.thru ? l.gross : '–'}</td>
                {usesHcp && <td className="px-2 text-right text-silver-200">{l.thru ? l.net : '–'}</td>}
                <td className="pl-2 text-right text-lg font-bold text-white">{!l.thru ? '–' : g === 'skins' ? sk!.won[i] : g === 'stableford' ? l.points : fmt.toPar(l.netToPar)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {g === 'match' && names.length !== 2 && <p className="mt-3 text-xs text-warn">Match play is for two players{names.length > 2 ? ': only the first two count' : '. Add one under Details'}.</p>}
      {m && m.thru > 0 && <p className="mt-3 text-xs text-silver-500">{m.over ? 'The match is finished.' : `${m.left} hole${m.left === 1 ? '' : 's'} left.`}</p>}
      {sk && sk.holes.some(h => h.winner != null) && (
        <p className="mt-3 text-xs text-silver-400">
          {sk.holes.filter(h => h.winner != null).map(h => `Hole ${h.hole}: ${names[h.winner!].name}${h.worth > 1 ? ` (${h.worth})` : ''}`).join(' · ')}
        </p>
      )}
      {usesHcp && !hasStrokeIndex(round.holes) && <p className="mt-3 text-xs text-warn">Stroke index is missing for some holes, so handicap strokes are spread in a common order. Set it on the course page for the right holes.</p>}
      {(g === 'match' || g === 'skins') && usesHcp && <p className="mt-2 text-xs text-silver-500">In {gameName(g).toLowerCase()}, everyone plays off the lowest handicap.</p>}
    </div>
  )
}
