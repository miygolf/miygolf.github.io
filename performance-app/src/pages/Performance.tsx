import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowUpRight, FileText, LineChart, Minus, Sparkles } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import { analyse, courseOptions, DEFAULT_FILTER, improvement, SG_MIN_HOLES, type HolesKey, type PerfFilter, type RangeKey, type RoundPoint } from '../lib/analytics'
import { fmt } from '../lib/stats'
import { leaks, nextGoal, records } from '../lib/insights'
import { usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import GoalCard from '../components/GoalCard'
import { fromMetres, unitShort } from '../lib/units'
import { loadSampleRounds } from '../lib/sample'
import TrendChart, { type TrendPoint } from '../components/TrendChart'
import ClubRange from '../components/ClubRange'
import Bars from '../components/Bars'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { useSgBench } from '../hooks/useSgBench'
import { benchNote, fmtSg, SG_CATS, type Bench } from '../lib/sg'
import { Button, ButtonLink, Card, EmptyState, Field, inputCls, PageHeader, SectionTitle, Segmented, Spinner, StatTile } from '../components/ui'

const KEY = 'miy.perfFilter'

function loadFilter(): PerfFilter {
  try {
    return { ...DEFAULT_FILTER, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULT_FILTER
  }
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const signed = (n: number, d = 1) => {
  const v = Number(n.toFixed(d))
  return v === 0 ? 'E' : v > 0 ? `+${v.toFixed(d)}` : v.toFixed(d)
}

/** "1.2 better than the 5 rounds before", with an arrow and words, never colour alone. */
function Change({ value, unit = '', rounds, digits = 1 }: { value: number | null; unit?: string; rounds: number; digits?: number }) {
  if (value == null) return null
  const small = Math.abs(value) < (digits === 0 ? 0.5 : 0.05)
  const than = `the ${rounds} round${rounds === 1 ? '' : 's'} before`
  if (small)
    return (
      <span className="inline-flex items-center gap-1 text-silver-400">
        <Minus className="size-3" aria-hidden /> Same as {than}
      </span>
    )
  const good = value > 0
  const Icon = good ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`inline-flex items-center gap-1 ${good ? 'text-good' : 'text-bad'}`}>
      <Icon className="size-3 shrink-0" aria-hidden />
      {Math.abs(value).toFixed(digits)}
      {unit} {good ? 'better' : 'worse'} than {than}
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      {children}
    </>
  )
}

export default function Performance() {
  const rounds = useRounds()
  const { units } = useProfile()
  const [filter, setFilterState] = useState<PerfFilter>(loadFilter)
  const setFilter = (p: Partial<PerfFilter>) =>
    setFilterState(f => {
      const n = { ...f, ...p }
      localStorage.setItem(KEY, JSON.stringify(n))
      return n
    })

  const courses = useMemo(() => (rounds ? courseOptions(rounds) : []), [rounds])
  const course = courses.some(c => c.key === filter.course) ? filter.course : 'all'
  const [bench] = useSgBench()
  const pro = usePro()
  const a = useMemo(() => (rounds ? analyse(rounds, { ...filter, course }, bench) : null), [rounds, filter, course, bench])

  const goal = useMemo(() => (rounds ? nextGoal(rounds) : null), [rounds])
  const best = useMemo(() => (rounds ? records(rounds) : []), [rounds])
  const lk = useMemo(() => {
    const ids = new Set(a?.points.map(x => x.id))
    return leaks((rounds ?? []).filter(r => ids.has(r.id)).flatMap(r => r.holes))
  }, [rounds, a])

  if (!rounds || !a) return <Spinner />

  const header = (
    <PageHeader
      title="Performance"
      subtitle="Trends from your finished rounds."
      action={
        courses.length > 0 ? (
          <ButtonLink to="/report" className="!h-10 shrink-0 !px-3 text-sm">
            <FileText className="size-4" aria-hidden /> Report
          </ButtonLink>
        ) : undefined
      }
    />
  )

  if (courses.length === 0)
    return (
      <>
        {header}
        <EmptyState
          icon={<LineChart className="size-5" />}
          title="No finished rounds yet"
          body="Charts and trends appear after your first finished round. Rounds still in play are not counted. Want to see how it looks first? Load sample rounds — you can remove them in Settings."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink to="/round/new" variant="primary">
                Start a round
              </ButtonLink>
              <Button onClick={() => loadSampleRounds()}>
                <Sparkles className="size-4" aria-hidden /> Load sample rounds
              </Button>
            </div>
          }
        />
      </>
    )

  // Sample rounds show everything, so players can look before they buy.
  const open = pro.open || rounds.every(r => r.sample || r.status !== 'complete')
  const s = a.stats
  const p = a.previous
  const u = (m: number) => Math.round(fromMetres(m, units))
  const unit = unitShort(units)
  const n = a.points.length
  const scaled = a.mixed

  const tip = (r: RoundPoint) => `${day(r.playedAt)} · ${r.courseName}${r.holes === 9 ? ' (9)' : ''} · ${r.strokes} (${fmt.toPar(r.toPar)})`
  const series = (f: (r: RoundPoint) => number | null): TrendPoint[] => a.points.map(r => ({ key: r.id, y: f(r), label: day(r.playedAt), tip: tip(r) }))
  const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null)
    return v.length ? v.reduce((q, b) => q + b, 0) / v.length : null
  }
  const scoreSeries = series(r => (scaled ? r.toPar18 : r.toPar))
  const puttSeries = series(r => (scaled ? r.putts18 : r.putts))
  const fwSeries = series(r => r.fairwayPct)
  const girSeries = series(r => r.girPct)
  const per18Note = scaled ? '9-hole rounds are doubled so they compare with 18.' : undefined
  const holesWord = filter.holes === '9' ? '9-hole' : filter.holes === '18' ? '18-hole' : ''

  return (
    <>
      {header}

      <div className="space-y-3" role="group" aria-label="Filters">
        <Segmented<RangeKey>
          label="Rounds to include"
          value={filter.range}
          onChange={range => setFilter({ range })}
          options={[
            { value: '5', label: 'Last 5' },
            { value: '10', label: 'Last 10' },
            { value: '20', label: 'Last 20' },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          <Segmented<HolesKey>
            label="Round length"
            value={filter.holes}
            onChange={holes => setFilter({ holes })}
            options={[
              { value: 'all', label: '9 & 18' },
              { value: '18', label: '18 holes' },
              { value: '9', label: '9 holes' },
            ]}
          />
          <Field label="Course">
            <select className={inputCls} value={course} onChange={e => setFilter({ course: e.target.value })}>
              <option value="all">All courses</option>
              {courses.map(c => (
                <option key={c.key} value={c.key}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {n === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<LineChart className="size-5" />} title="No rounds match" body="No finished rounds fit these filters. Try “All” or another course." />
        </div>
      ) : (
        <>
          <p className="mt-4 text-xs text-silver-400" aria-live="polite">
            {n} {holesWord} round{n === 1 ? '' : 's'}
            {filter.range !== 'all' && a.matchingRounds > n ? ` (latest ${n} of ${a.matchingRounds})` : ''}
            {course !== 'all' ? ` at ${courses.find(c => c.key === course)?.name}` : ''}
            {a.points.some(r => r.sample) ? ' · includes sample rounds' : ''}
          </p>

          <Section title="Summary">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatTile
                label="Scoring avg"
                value={fmt.num(s.scoringAvg)}
                hint={p ? <Change value={improvement(s.scoringAvg, p.stats.scoringAvg, 'lower')} rounds={p.rounds} /> : s.avgToPar != null ? `${signed(s.avgToPar)} to par · per 18` : undefined}
              />
              <StatTile
                label="Fairways"
                value={fmt.pct(s.fairwayPct)}
                hint={p ? <Change value={improvement(s.fairwayPct, p.stats.fairwayPct, 'higher')} unit="%" digits={0} rounds={p.rounds} /> : 'Tee shots, par 4/5'}
              />
              <StatTile
                label="Greens (GIR)"
                value={fmt.pct(s.girPct)}
                hint={p ? <Change value={improvement(s.girPct, p.stats.girPct, 'higher')} unit="%" digits={0} rounds={p.rounds} /> : 'In regulation'}
              />
              <StatTile
                label="Putts / round"
                value={fmt.num(s.puttsPerRound)}
                hint={p ? <Change value={improvement(s.puttsPerRound, p.stats.puttsPerRound, 'lower')} rounds={p.rounds} /> : 'Per 18 holes'}
              />
              <StatTile
                label="Driving"
                value={a.driving.stat ? String(u(a.driving.stat.median)) : '—'}
                unit={a.driving.stat ? unit : undefined}
                hint={a.driving.stat ? `Typical · ${a.driving.stat.count} tracked drive${a.driving.stat.count === 1 ? '' : 's'}` : 'No tracked drives'}
              />
              <StatTile label="Best 18" value={s.bestScore == null ? '—' : String(s.bestScore)} hint={`${s.rounds} round${s.rounds === 1 ? '' : 's'} counted`} />
            </div>
            {p && <p className="mt-2 text-xs text-silver-500">Arrows compare these {n} rounds with the {p.rounds} before them.</p>}
          </Section>

          {!open && <div className="mt-7"><ProWall tool="trends" note="Your finished rounds are saved and ready to look at." /></div>}

          {open && <>
          {goal && (
            <Section title="Next goal">
              <GoalCard goal={goal} full />
            </Section>
          )}

          <Section title="History">
            <div className="grid gap-3 lg:grid-cols-2">
              <TrendChart
                title={scaled ? 'Score to par, per 18 holes' : 'Score to par'}
                note={per18Note ?? 'Lower is better.'}
                points={scoreSeries}
                format={v => signed(v, scaled ? 1 : 0).replace(/\.0$/, '')}
                average={mean(scoreSeries.map(x => x.y))}
                column="To par"
              />
              <TrendChart
                title="Fairways hit"
                note="Tee shots on par 4s and 5s. Higher is better."
                points={fwSeries}
                format={v => `${Math.round(v)}%`}
                domain={[0, 100]}
                average={mean(fwSeries.map(x => x.y))}
                column="Fairways"
              />
              <TrendChart
                title="Greens in regulation"
                note="On the green in par minus 2 strokes. Higher is better."
                points={girSeries}
                format={v => `${Math.round(v)}%`}
                domain={[0, 100]}
                average={mean(girSeries.map(x => x.y))}
                column="GIR"
              />
              <TrendChart
                title={scaled ? 'Putts per 18 holes' : 'Putts per round'}
                note={per18Note ?? 'Lower is better.'}
                points={puttSeries}
                format={v => (scaled ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v)))}
                average={mean(puttSeries.map(x => x.y))}
                column="Putts"
              />
            </div>
          </Section>

          <Section title="Strokes gained">
            <SgBenchSwitch className="mb-3 sm:max-w-sm" />
            <StrokesGained a={a} tip={tip} bench={bench} />
          </Section>

          <Section title="Scoring">
            <div className="grid gap-3 lg:grid-cols-2">
              <Card>
                <h3 className="font-semibold text-white">Score on each hole</h3>
                <p className="mb-3 mt-0.5 text-xs text-silver-500">Share of {a.mix.reduce((q, m) => q + m.count, 0)} holes played.</p>
                <Bars label="Score on each hole" rows={a.mix.map(m => ({ label: m.label, value: m.pct, text: `${Math.round(m.pct)}% · ${m.count}` }))} />
              </Card>
              <Card>
                <h3 className="font-semibold text-white">Average by par</h3>
                <p className="mb-3 mt-0.5 text-xs text-silver-500">Strokes per hole, and over par.</p>
                <div className="grid grid-cols-3 gap-2">
                  {a.byPar.map(b => (
                    <div key={b.par} className="rounded-xl bg-ink-850 px-3 py-2.5">
                      <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-silver-400">Par {b.par}s</div>
                      <div className="tabular mt-1 text-xl font-semibold text-white">{b.average.toFixed(2)}</div>
                      <div className="tabular text-xs text-silver-300">{signed(b.toPar, 2)}</div>
                      <div className="text-[11px] text-silver-500">{b.holes} holes</div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </Section>

          <Section title="Putting">
            <div className="grid grid-cols-3 gap-3">
              <StatTile label="1-putts" value={fmt.pct(a.putting.onePutt)} hint="Of holes" />
              <StatTile label="3-putts+" value={fmt.pct(a.putting.threePutt)} hint="Of holes" />
              <StatTile label="GIR putts" value={fmt.num(a.putting.perGir, 2)} hint="Per green hit" />
            </div>
          </Section>

          <Section title="Short game and tee shots">
            <div className="grid gap-3 lg:grid-cols-2">
              <Card>
                <h3 className="font-semibold text-white">Scrambling</h3>
                <p className="mt-0.5 text-xs text-silver-500">Par or better after missing the green.</p>
                {lk.scramble.of ? (
                  <p className="mt-3 text-sm text-silver-300">
                    <b className="tabular text-[28px] font-semibold leading-none text-white">{Math.round((lk.scramble.saved / lk.scramble.of) * 100)}%</b> · {lk.scramble.saved} of {lk.scramble.of} saved
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-silver-400">Needs score and putts on holes where you missed the green.</p>
                )}
              </Card>
              <Card>
                <h3 className="font-semibold text-white">Where tee shots go</h3>
                <p className="mb-3 mt-0.5 text-xs text-silver-500">Par 4s and 5s with the fairway filled in{lk.fairway.of ? `: ${lk.fairway.of}` : ''}.</p>
                {lk.fairway.of ? (
                  <Bars
                    label="Where tee shots go"
                    rows={(['left', 'hit', 'right', 'short'] as const).map(k => ({ label: { left: 'Left', hit: 'Fairway', right: 'Right', short: 'Short' }[k], value: (lk.fairway[k] / lk.fairway.of) * 100, text: `${Math.round((lk.fairway[k] / lk.fairway.of) * 100)}% · ${lk.fairway[k]}` }))}
                  />
                ) : (
                  <p className="text-sm text-silver-400">Tap Left, Hit or Right while scoring to fill this in.</p>
                )}
              </Card>
            </div>
          </Section>

          <Section title="Driving distance">
            <Card>
              {a.driving.stat ? (
                <>
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="font-semibold text-white">Driver off the tee</span>
                    <span className="tabular text-sm text-silver-300">
                      <b className="text-lg text-white">{u(a.driving.stat.median)}</b> {unit} typical
                    </span>
                  </div>
                  <ClubRange stat={a.driving.stat} max={a.driving.stat.longest * 1.1} units={units} name="Driver off the tee" />
                  <div className="tabular mt-1 flex justify-between text-[11px] text-silver-500">
                    <span>
                      Short {u(a.driving.stat.shortest)} · Long {u(a.driving.stat.longest)}
                    </span>
                    <span>
                      {a.driving.stat.count} drive{a.driving.stat.count === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">
                    Measured from your tee shot to where you played the next one, on par 4s and 5s.
                    {a.driving.weak > 0 && ` ${a.driving.weak} drive${a.driving.weak === 1 ? '' : 's'} left out (weak GPS).`}{' '}
                    <Link to="/shots?tab=clubs" className="font-semibold text-silver-300 underline-offset-2 hover:underline">
                      All clubs
                    </Link>
                  </p>
                </>
              ) : (
                <p className="text-sm text-silver-400">
                  No tracked drives in these rounds{a.driving.weak > 0 ? ` (${a.driving.weak} left out for weak GPS)` : ''}. On the hole map, tap “Mark shot” on the tee, pick Driver, then mark your next shot. Shots placed on the map count too.
                </p>
              )}
            </Card>
          </Section>
          </>}
        </>
      )}

      {best.length > 0 && (
        <Section title="Personal bests">
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {best.map(b => (
              <li key={b.label}>
                <Link to={`/rounds/${b.roundId}`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-white">{b.label}</span>
                    <span className="block truncate text-xs text-silver-400">
                      {day(b.at)} · {b.where}
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-lg font-semibold text-white">{b.value}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-silver-500">From all finished rounds, whatever the filter above.</p>
        </Section>
      )}
    </>
  )
}

function StrokesGained({ a, tip, bench }: { a: NonNullable<ReturnType<typeof analyse>>; tip: (r: RoundPoint) => string; bench: Bench }) {
  const sg = a.sg
  if (!sg.avg18)
    return (
      <Card>
        <p className="text-sm text-silver-400">
          No holes entered shot by shot in these rounds. On the scorecard, choose <b className="text-silver-200">Shot by shot</b> and add each shot, on the course or afterwards. Strokes gained then shows where you gain or lose shots: off the tee, approach, around the green and putting.
        </p>
      </Card>
    )
  const worst = SG_CATS.slice().sort((x, y) => sg.avg18![x.id] - sg.avg18![y.id])[0]
  const best = SG_CATS.slice().sort((x, y) => sg.avg18![y.id] - sg.avg18![x.id])[0]
  const pts: TrendPoint[] = a.points.filter(r => r.sg18 != null).map(r => ({ key: r.id, y: r.sg18, label: day(r.playedAt), tip: `${tip(r)} · ${r.sgHoles} holes` }))
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <h3 className="font-semibold text-white">By part of the game, per 18 holes</h3>
        <p className="mb-3 mt-0.5 text-xs text-silver-500">
          From {sg.holes} hole{sg.holes === 1 ? '' : 's'} in {sg.rounds} round{sg.rounds === 1 ? '' : 's'} entered shot by shot.
          {sg.holes < 18 && ' Few holes so far: treat it as a first look.'}
        </p>
        <SgBars split={sg.avg18} label="Strokes gained per 18 holes" />
        <SgScale />
        <div className="mt-4 space-y-1 border-t border-white/[0.06] pt-3 text-sm">
          {sg.avg18[worst.id] < 0 && (
            <p className="text-silver-300">
              Most shots lost: <b className="text-white">{worst.name}</b> ({fmtSg(sg.avg18[worst.id])} per 18)
            </p>
          )}
          {sg.avg18[best.id] > 0 && (
            <p className="text-silver-300">
              Strongest: <b className="text-white">{best.name}</b> ({fmtSg(sg.avg18[best.id])} per 18)
            </p>
          )}
          <p className="text-xs text-silver-500">{benchNote(bench)}</p>
        </div>
        <ButtonLink to="/shots" className="mt-3 w-full !h-11 text-sm">See which shots cost you</ButtonLink>
      </Card>
      {pts.length >= 2 ? (
        <TrendChart title="Strokes gained total, per 18 holes" note={`Rounds with at least ${SG_MIN_HOLES} holes entered shot by shot. Higher is better.`} points={pts} format={v => fmtSg(v)} average={pts.reduce((q, p) => q + p.y!, 0) / pts.length} column="SG / 18" />
      ) : (
        <Card>
          <h3 className="font-semibold text-white">Strokes gained over time</h3>
          <p className="mt-1 text-sm text-silver-400">The chart appears once 2 rounds each have at least {SG_MIN_HOLES} holes entered shot by shot.</p>
        </Card>
      )}
    </div>
  )
}
