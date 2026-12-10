import type { ReactNode } from 'react'
import { Printer, Share2 } from 'lucide-react'
import { analyse, improvement, type RangeKey } from '../lib/analytics'
import type { CoachNote } from '../lib/coach'
import { fmt, formatHandicap, type PlayerStats } from '../lib/stats'
import { fromMetres, unitShort } from '../lib/units'
import type { Round, Units } from '../lib/types'
import TrendChart from './TrendChart'
import Bars from './Bars'
import SgBars, { SgBenchSwitch, SgScale } from './SgBars'
import { benchNote, benchVs, fmtSg } from '../lib/sg'
import { useSgBench } from '../hooks/useSgBench'
import { Button, Card, EmptyState, Segmented } from './ui'

const longDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const signed = (n: number | null, d = 1) => (n == null ? '—' : Number(n.toFixed(d)) === 0 ? 'E' : n > 0 ? `+${n.toFixed(d)}` : n.toFixed(d))

type Row = { label: string; now: string; before: string; change: number | null; unit: string; digits: number }

function rows(s: PlayerStats, p: PlayerStats | null): Row[] {
  return [
    { label: 'Scoring average (per 18)', now: fmt.num(s.scoringAvg), before: p ? fmt.num(p.scoringAvg) : '—', change: p ? improvement(s.scoringAvg, p.scoringAvg, 'lower') : null, unit: '', digits: 1 },
    { label: 'To par (per 18)', now: signed(s.avgToPar), before: p ? signed(p.avgToPar) : '—', change: p ? improvement(s.avgToPar, p.avgToPar, 'lower') : null, unit: '', digits: 1 },
    { label: 'Fairways hit', now: fmt.pct(s.fairwayPct), before: p ? fmt.pct(p.fairwayPct) : '—', change: p ? improvement(s.fairwayPct, p.fairwayPct, 'higher') : null, unit: '%', digits: 0 },
    { label: 'Greens in regulation', now: fmt.pct(s.girPct), before: p ? fmt.pct(p.girPct) : '—', change: p ? improvement(s.girPct, p.girPct, 'higher') : null, unit: '%', digits: 0 },
    { label: 'Putts per round (per 18)', now: fmt.num(s.puttsPerRound), before: p ? fmt.num(p.puttsPerRound) : '—', change: p ? improvement(s.puttsPerRound, p.puttsPerRound, 'lower') : null, unit: '', digits: 1 },
  ]
}

function changeText(r: Row) {
  if (r.change == null) return '—'
  if (Math.abs(r.change) < (r.digits === 0 ? 0.5 : 0.05)) return 'Same'
  return `${Math.abs(r.change).toFixed(r.digits)}${r.unit} ${r.change > 0 ? 'better' : 'worse'}`
}

/**
 * A one-page performance report built from real rounds only. Used by a coach
 * for a student, and by a player for themselves. Prints cleanly (Print / Save as PDF).
 */
export default function ReportView({
  name,
  handicap,
  homeClub,
  rounds,
  units,
  notes = [],
  coachName,
  range,
  onRange,
  top,
}: {
  name: string
  handicap: number | null
  homeClub?: string
  rounds: Round[]
  units: Units
  notes?: CoachNote[]
  coachName?: string
  range: RangeKey
  onRange: (r: RangeKey) => void
  top?: ReactNode
}) {
  const [bench] = useSgBench()
  const a = analyse(rounds, { range, holes: 'all', course: 'all' }, bench)
  const n = a.points.length
  const u = (m: number) => Math.round(fromMetres(m, units))
  const unit = unitShort(units)
  const lessons = notes.filter(x => x.kind === 'lesson').slice(0, 5)
  const table = rows(a.stats, a.previous?.stats ?? null)

  const share = async () => {
    const text = [
      `${name} — performance report (${n} rounds)`,
      ...table.map(r => `${r.label}: ${r.now}${r.change != null ? ` (${changeText(r)})` : ''}`),
      ...(a.sg.avg18 ? [`Strokes gained per 18 (${a.sg.holes} holes, vs ${benchVs(bench)}): total ${fmtSg(a.sg.avg18.total)}, off the tee ${fmtSg(a.sg.avg18.ott)}, approach ${fmtSg(a.sg.avg18.app)}, around the green ${fmtSg(a.sg.avg18.arg)}, putting ${fmtSg(a.sg.avg18.putt)}`] : []),
    ].join('\n')
    if (navigator.share) await navigator.share({ title: `${name} — performance report`, text }).catch(() => {})
    else {
      await navigator.clipboard?.writeText(text)
      alert('Report summary copied.')
    }
  }

  return (
    <>
      <div className="no-print mb-4 space-y-3">
        {top}
        <Segmented<RangeKey>
          label="Rounds in the report"
          value={range}
          onChange={onRange}
          options={[
            { value: '5', label: 'Last 5' },
            { value: '10', label: 'Last 10' },
            { value: '20', label: 'Last 20' },
            { value: 'all', label: 'All' },
          ]}
        />
        {a.sg.avg18 && <SgBenchSwitch />}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="primary" onClick={() => window.print()} disabled={n === 0}>
            <Printer className="size-4" aria-hidden /> Print / PDF
          </Button>
          <Button onClick={share} disabled={n === 0}>
            <Share2 className="size-4" aria-hidden /> Share summary
          </Button>
        </div>
      </div>

      <article className="report space-y-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-silver-400">MIY Golf Performance · Report</div>
          <h1 className="text-silver mt-1 text-[26px] font-bold leading-tight tracking-tight">{name}</h1>
          <p className="mt-1 text-sm text-silver-400">
            {[handicap != null ? `Handicap ${formatHandicap(handicap)}` : null, homeClub || null, coachName ? `Coach: ${coachName}` : null].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-0.5 text-xs text-silver-500">
            {n ? `${n} finished round${n === 1 ? '' : 's'}, ${longDate(a.points[0].playedAt)} – ${longDate(a.points[n - 1].playedAt)}` : 'No finished rounds'} · Made {longDate(new Date().toISOString())}
            {a.points.some(p => p.sample) ? ' · includes sample rounds' : ''}
          </p>
        </div>

        {n === 0 ? (
          <EmptyState icon={<Printer className="size-5" />} title="Nothing to report yet" body="The report uses finished rounds with every hole scored." />
        ) : (
          <>
            <Card as="section">
              <h2 className="font-semibold text-white">Summary</h2>
              <table className="tabular mt-2 w-full text-left text-sm">
                <thead className="text-xs text-silver-500">
                  <tr>
                    <th className="py-1.5 font-medium">Measure</th>
                    <th className="py-1.5 text-right font-medium">Last {n}</th>
                    {a.previous && <th className="py-1.5 text-right font-medium">{a.previous.rounds} before</th>}
                    {a.previous && <th className="py-1.5 text-right font-medium">Change</th>}
                  </tr>
                </thead>
                <tbody>
                  {table.map(r => (
                    <tr key={r.label} className="border-t border-white/[0.05]">
                      <td className="py-1.5 text-silver-300">{r.label}</td>
                      <td className="py-1.5 text-right font-semibold text-white">{r.now}</td>
                      {a.previous && <td className="py-1.5 text-right text-silver-400">{r.before}</td>}
                      {a.previous && <td className={`py-1.5 text-right text-xs ${r.change == null || changeText(r) === 'Same' ? 'text-silver-400' : r.change > 0 ? 'text-good' : 'text-bad'}`}>{changeText(r)}</td>}
                    </tr>
                  ))}
                  <tr className="border-t border-white/[0.05]">
                    <td className="py-1.5 text-silver-300">Best 18-hole score</td>
                    <td className="py-1.5 text-right font-semibold text-white">{a.stats.bestScore ?? '—'}</td>
                    {a.previous && <td className="py-1.5 text-right text-silver-400">{a.previous.stats.bestScore ?? '—'}</td>}
                    {a.previous && <td />}
                  </tr>
                  <tr className="border-t border-white/[0.05]">
                    <td className="py-1.5 text-silver-300">Driving distance (typical)</td>
                    <td className="py-1.5 text-right font-semibold text-white">{a.driving.stat ? `${u(a.driving.stat.median)} ${unit}` : '—'}</td>
                    {a.previous && <td className="py-1.5 text-right text-silver-400" />}
                    {a.previous && <td className="py-1.5 text-right text-xs text-silver-500">{a.driving.stat ? `${a.driving.stat.count} drives` : 'not tracked'}</td>}
                  </tr>
                </tbody>
              </table>
              {a.mixed && <p className="mt-2 text-xs text-silver-500">9-hole rounds are counted as half an 18-hole round.</p>}
            </Card>

            <div className="avoid-break">
              <TrendChart
                title={a.mixed ? 'Score to par, per 18 holes' : 'Score to par'}
                note="Each dot is one round, oldest on the left. Lower is better."
                points={a.points.map(r => ({ key: r.id, y: a.mixed ? r.toPar18 : r.toPar, label: new Date(r.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), tip: `${longDate(r.playedAt)} · ${r.courseName} · ${r.strokes}` }))}
                format={v => signed(v, a.mixed ? 1 : 0).replace(/\.0$/, '')}
                average={a.points.reduce((q, r) => q + (a.mixed ? r.toPar18 : r.toPar), 0) / n}
                column="To par"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card as="section">
                <h2 className="font-semibold text-white">Score on each hole</h2>
                <p className="mb-3 mt-0.5 text-xs text-silver-500">Share of {a.mix.reduce((q, m) => q + m.count, 0)} holes.</p>
                <Bars label="Score on each hole" rows={a.mix.map(m => ({ label: m.label, value: m.pct, text: `${Math.round(m.pct)}%` }))} />
              </Card>
              <Card as="section">
                <h2 className="font-semibold text-white">Par types and putting</h2>
                <table className="tabular mt-2 w-full text-left text-sm">
                  <tbody>
                    {a.byPar.map(b => (
                      <tr key={b.par} className="border-t border-white/[0.05] first:border-0">
                        <td className="py-1.5 text-silver-300">Par {b.par}s average</td>
                        <td className="py-1.5 text-right font-semibold text-white">{b.average.toFixed(2)}</td>
                        <td className="py-1.5 text-right text-xs text-silver-400">{signed(b.toPar, 2)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-white/[0.05]">
                      <td className="py-1.5 text-silver-300">1-putt holes</td>
                      <td className="py-1.5 text-right font-semibold text-white">{fmt.pct(a.putting.onePutt)}</td>
                      <td />
                    </tr>
                    <tr className="border-t border-white/[0.05]">
                      <td className="py-1.5 text-silver-300">3-putt holes</td>
                      <td className="py-1.5 text-right font-semibold text-white">{fmt.pct(a.putting.threePutt)}</td>
                      <td />
                    </tr>
                    <tr className="border-t border-white/[0.05]">
                      <td className="py-1.5 text-silver-300">Putts per green hit</td>
                      <td className="py-1.5 text-right font-semibold text-white">{fmt.num(a.putting.perGir, 2)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </Card>
            </div>

            {a.sg.avg18 && (
              <Card as="section" className="avoid-break">
                <h2 className="font-semibold text-white">Strokes gained, per 18 holes</h2>
                <p className="mb-3 mt-0.5 text-xs text-silver-500">
                  From {a.sg.holes} hole{a.sg.holes === 1 ? '' : 's'} in {a.sg.rounds} round{a.sg.rounds === 1 ? '' : 's'} entered shot by shot. {benchNote(bench)}
                </p>
                <SgBars split={a.sg.avg18} label="Strokes gained per 18 holes" />
                <SgScale />
              </Card>
            )}
          </>
        )}

        {lessons.length > 0 && (
          <Card as="section">
            <h2 className="font-semibold text-white">Recent lessons</h2>
            <ul className="mt-2 divide-y divide-white/[0.05]">
              {lessons.map(l => (
                <li key={l.id} className="avoid-break py-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold text-white">{l.title || 'Lesson'}</span>
                    <span className="shrink-0 text-xs text-silver-500">{longDate(l.date)}</span>
                  </div>
                  {l.body && <p className="mt-0.5 whitespace-pre-line text-silver-300">{l.body}</p>}
                  {l.homework && <p className="mt-1 text-silver-300"><b className="text-white">Practice:</b> {l.homework}</p>}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </article>
    </>
  )
}
