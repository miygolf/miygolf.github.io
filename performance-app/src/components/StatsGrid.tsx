import { fmt, formatHandicap, type PlayerStats } from '../lib/stats'
import { StatTile } from './ui'

export default function StatsGrid({ stats, handicap, handicapHint }: { stats: PlayerStats; handicap?: number | null; handicapHint?: string }) {
  const none = stats.rounds === 0
  const hint = none ? 'No rounds yet' : undefined
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <StatTile label="Scoring avg" value={fmt.num(stats.scoringAvg)} hint={hint ?? (stats.avgToPar != null ? `${fmt.toPar(Math.round(stats.avgToPar))} to par · per 18` : undefined)} />
      <StatTile label="Handicap" value={handicap == null ? '—' : formatHandicap(handicap)} hint={handicapHint ?? (handicap == null ? 'After 3 full rounds' : 'From your profile')} />
      <StatTile label="Fairways" value={fmt.pct(stats.fairwayPct)} hint={hint ?? 'Tee shots, par 4/5'} />
      <StatTile label="Greens (GIR)" value={fmt.pct(stats.girPct)} hint={hint ?? 'In regulation'} />
      <StatTile label="Putts / round" value={fmt.num(stats.puttsPerRound)} hint={hint ?? 'Per 18 holes'} />
      <StatTile label="Best 18" value={stats.bestScore == null ? '—' : String(stats.bestScore)} hint={`${stats.rounds} round${stats.rounds === 1 ? '' : 's'} counted`} />
    </div>
  )
}
