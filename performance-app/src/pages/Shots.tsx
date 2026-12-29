import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Crosshair, Sparkles } from 'lucide-react'
import { useCourses, useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { useSgBench } from '../hooks/useSgBench'
import { clubName, MAX_ACCURACY, type ClubStat } from '../lib/clubs'
import { benchNote, fmtSg, per18, type SgSplit } from '../lib/sg'
import { shotsOf } from '../lib/shots'
import { approachBands, clubRows, collect, extremes, focusList, longShots, puttBands, shortGame, teeGame, type ClubRow, type Lab, type LabShot } from '../lib/shotlab'
import { toHole } from '../lib/shotwords'
import { loadSampleRounds } from '../lib/sample'
import { formatDistance, fromMetres, unitShort } from '../lib/units'
import type { Club, Course, Round, Units } from '../lib/types'
import { shortDate } from '../components/RoundList'
import { usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import BandList, { BandKey, type BandRow } from '../components/BandList'
import ClubRange from '../components/ClubRange'
import FocusCard from '../components/FocusCard'
import ShotList from '../components/ShotList'
import Dispersion from '../components/Dispersion'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SectionTitle, Segmented, Spinner, cx } from '../components/ui'

const TABS = [
  { value: 'focus', label: 'Focus' },
  { value: 'clubs', label: 'Clubs' },
  { value: 'approach', label: 'Approach' },
  { value: 'short', label: 'Chipping' },
  { value: 'putting', label: 'Putting' },
] as const
type Tab = (typeof TABS)[number]['value']
const RANGES = [
  { value: '5', label: 'Last 5' },
  { value: '10', label: '10' },
  { value: '20', label: '20' },
  { value: 'all', label: 'All' },
] as const
type Range = (typeof RANGES)[number]['value']
const RANGE_KEY = 'ng.shotRange'
const NONE: Course[] = []

const count = (r: Round) => r.holes.reduce((n, h) => n + shotsOf(h).length, 0)

export default function Shots() {
  const data = useClubData()
  const courses = useCourses()
  const bag = useBag()
  const { units } = useProfile()
  const [bench] = useSgBench()
  const pro = usePro()
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.find(t => t.value === params.get('tab'))?.value ?? 'focus'
  const [range, setRangeState] = useState<Range>(() => RANGES.find(r => r.value === localStorage.getItem(RANGE_KEY))?.value ?? '10')
  const setRange = (r: Range) => {
    localStorage.setItem(RANGE_KEY, r)
    setRangeState(r)
  }

  /** Rounds with shots, newest first. Sample rounds only stand in until there are real ones. */
  const logged = useMemo(() => {
    const all = (data?.rounds ?? []).filter(r => count(r) > 0).sort((a, b) => b.playedAt.localeCompare(a.playedAt))
    const real = all.filter(r => !r.sample)
    return real.length ? real : all
  }, [data])
  const used = useMemo(() => (range === 'all' ? logged : logged.slice(0, Number(range))), [logged, range])
  const lab = useMemo(() => collect(used, bench, courses ?? NONE), [used, bench, courses])
  if (!data || !courses) return <Spinner />

  if (!logged.length)
    return (
      <>
        <PageHeader title="Shot Tracker" subtitle="Where your strokes go, shot by shot." />
        <EmptyState
          icon={<Crosshair className="size-5" />}
          title="No shots yet"
          body="On the scorecard, choose “Shot by shot”. Add each shot with a tap on the club, or mark it with GPS on the hole map. After a round you can still lay the shots out from your score. Then this page shows what costs you the most."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink to="/round/new" variant="primary">Start a round</ButtonLink>
              <Button onClick={() => loadSampleRounds()}><Sparkles className="size-4" aria-hidden /> Load sample rounds</Button>
            </div>
          }
        />
      </>
    )

  if (!pro.open && !logged[0].sample)
    return (
      <>
        <PageHeader title="Shot Tracker" subtitle="Where your strokes go, shot by shot." />
        <ProWall tool="tracker" note={`${plural(logged.reduce((t, r) => t + count(r), 0), 'shot')} from ${plural(logged.length, 'round')} saved and ready to look at.`} />
      </>
    )

  return (
    <>
      <PageHeader title="Shot Tracker" subtitle="Where your strokes go, shot by shot." action={logged[0].sample ? <Badge>Sample</Badge> : undefined} />
      <div className="-mx-1 mb-3 overflow-x-auto px-1">
        <div className="min-w-[350px] [&>div]:auto-cols-auto [&_button]:text-[13px]"><Segmented<Tab> label="Part of the game" value={tab} onChange={t => setParams(t === 'focus' ? {} : { tab: t }, { replace: true })} options={[...TABS]} /></div>
      </div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="whitespace-nowrap text-xs text-silver-400">{lab.shots.length} shots, {used.length} round{used.length === 1 ? '' : 's'}</span>
        <div className="flex items-center" role="radiogroup" aria-label="Rounds to look at">
          {RANGES.map(r => (
            <button key={r.value} type="button" role="radio" aria-checked={range === r.value} onClick={() => setRange(r.value)} className={cx('h-9 min-w-10 whitespace-nowrap rounded-full px-3 text-xs font-semibold', range === r.value ? 'bg-ink-700 text-white' : 'text-silver-400')}>{r.label}</button>
          ))}
        </div>
      </div>

      {tab === 'focus' && <FocusTab lab={lab} bag={bag} units={units} />}
      {tab === 'clubs' && <ClubsTab lab={lab} bag={bag} units={units} stats={data.stats} weak={data.shots.filter(s => !s.reliable).length} part={data.shots.filter(s => s.reliable && s.part).length} rounds={data.rounds} />}
      {tab === 'approach' && <ApproachTab lab={lab} bag={bag} units={units} />}
      {tab === 'short' && <ShortTab lab={lab} bag={bag} units={units} />}
      {tab === 'putting' && <PuttTab lab={lab} bag={bag} units={units} />}

      {tab !== 'clubs' && lab.holes > 0 && (
        <>
          <SgBenchSwitch className="mt-6" />
          <p className="mt-2 text-xs text-silver-500">{benchNote(bench)}</p>
        </>
      )}

      {(tab === 'focus' || tab === 'clubs') && (
        <>
          <SectionTitle>Rounds with shots</SectionTitle>
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {used.map(r => (
              <li key={r.id}>
                <Link to={`/rounds/${r.id}/shots`} className="flex items-center gap-3 px-4 py-3.5 active:bg-white/[0.03]">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-white">{r.courseName}</div>
                    <div className="text-xs text-silver-400">{shortDate(r.playedAt)} · {plural(count(r), 'shot')} on {plural(r.holes.filter(h => shotsOf(h).length).length, 'hole')}</div>
                  </div>
                  <ChevronRight className="size-4 text-silver-500" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/** Strokes gained needs holes where the shots add up. Says so once, instead of an empty chart. */
const NoSg = ({ units }: { units: Units }) => (
  <Card>
    <p className="font-semibold text-white">No strokes gained yet</p>
    <p className="mt-1 text-sm text-silver-400">It needs holes where every shot has a distance ({units === 'yards' ? 'yards, feet on the green' : 'metres'}) and the shots add up to your score. Open a round below and finish one hole to start.</p>
  </Card>
)

function FocusTab({ lab, bag, units }: { lab: Lab; bag: Club[]; units: Units }) {
  const list = focusList(lab, units)
  const split = { ott: 0, app: 0, arg: 0, putt: 0, total: 0 } as SgSplit
  for (const s of lab.shots) if (s.sg != null) (split[s.cat] += s.sg), (split.total += s.sg)
  const work = list.filter(f => f.per18 <= -0.1).slice(0, 3)
  const good = list.filter(f => f.per18 >= 0.1).slice(-2).reverse()
  const { worst, best } = extremes(lab.shots, 4)
  if (!lab.holes) return <div className="mt-3"><NoSg units={units} /></div>
  return (
    <>
      <SectionTitle>Work on this first</SectionTitle>
      {lab.rounds < 3 && <p className="mb-2 text-sm text-silver-400">Early days: this is from {plural(lab.rounds, 'round')}. Wait for about five before you change your practice.</p>}
      {work.length ? (
        <ol className="space-y-2">
          {work.map((f, i) => <FocusCard key={f.id} f={f} place={i + 1} />)}
        </ol>
      ) : (
        <Card><p className="text-sm text-silver-300">{list.length ? 'Nothing here costs you strokes against the golfer you compare with. Compare with the PGA Tour below to aim higher.' : 'Log a few more holes. Each part of the game needs at least 5 shots before it says anything.'}</p></Card>
      )}
      {good.length > 0 && (
        <>
          <SectionTitle>What works</SectionTitle>
          <Card className="space-y-3">
            {good.map(f => (
              <div key={f.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-semibold text-white">{f.title}</p><p className="text-xs text-silver-400">{f.facts}</p></div>
                <b className="tabular shrink-0 text-good">{fmtSg(f.per18)}</b>
              </div>
            ))}
          </Card>
        </>
      )}
      <SectionTitle>Strokes gained, per 18 holes</SectionTitle>
      <Card>
        <SgBars split={per18(split, lab.holes)} label="Strokes gained per 18 holes" />
        <SgScale />
        <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">From {lab.holes} hole{lab.holes === 1 ? '' : 's'} with every shot entered.</p>
      </Card>
      {worst.length > 0 && <><SectionTitle>Shots that cost most</SectionTitle><ShotList shots={worst} bag={bag} units={units} /></>}
      {best.length > 0 && <><SectionTitle>Best shots</SectionTitle><ShotList shots={best} bag={bag} units={units} /></>}
    </>
  )
}

function ClubsTab({ lab, bag, units, stats, weak, part, rounds }: { lab: Lab; bag: Club[]; units: Units; stats: Map<string, ClubStat>; weak: number; part: number; rounds: Round[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const u = (m: number) => Math.round(fromMetres(m, units))
  const unit = unitShort(units)
  const rows = new Map(clubRows(lab.shots).map(r => [r.club, r]))
  const max = Math.max(1, ...[...stats.values()].map(s => s.longest))
  // Clubs no longer in the bag can still have history.
  const ids = [...bag.filter(c => c.type !== 'putter').map(c => c.id), ...[...stats.keys(), ...rows.keys()].filter((id, i, a) => a.indexOf(id) === i && id !== 'PT' && !bag.some(c => c.id === id))].filter(id => stats.has(id) || rows.has(id))
  const tee = teeGame(lab.shots)
  const unclubbed = rounds.reduce((n, r) => n + r.holes.reduce((m, h) => m + shotsOf(h).filter(s => s.lie !== 'G' && !s.club).length, 0), 0)
  return (
    <>
      {tee.count > 0 && (
        <>
          <SectionTitle>Off the tee</SectionTitle>
          <Card>
            <dl className="grid grid-cols-3 gap-3 text-center">
              <Fact k="Fairways" v={tee.of ? `${Math.round((tee.fairways / tee.of) * 100)}%` : '—'} hint={tee.of ? `${tee.fairways} of ${tee.of}` : undefined} />
              <Fact k="Strokes gained" v={tee.sg == null ? '—' : fmtSg(tee.sg, 2)} hint="per tee shot" />
              <Fact k="Penalties" v={String(tee.penalties)} hint={`in ${tee.count} tee shots`} />
            </dl>
            {tee.unchecked > 0 && <p className="mt-3 text-xs text-silver-400">{plural(tee.unchecked, 'drive')} not in the fairway count: check the lie of the second shot first.</p>}
            {tee.left + tee.right >= 3 && <p className="mt-3 border-t border-white/[0.06] pt-3 text-sm text-silver-300">Measured: {tee.left} finished left and {tee.right} right of the line, typically {formatDistance(tee.offLine, units)} off it.</p>}
          </Card>
        </>
      )}
      <SectionTitle>How far, how straight</SectionTitle>
      {ids.length ? (
        <Card>
          <ul className="divide-y divide-white/[0.06]">
            {ids.map(id => {
              const st = stats.get(id)
              const row = rows.get(id)
              const name = clubName(bag, id)!
              const mine = bag.find(c => c.id === id)?.distance
              const on = open === id
              const bits = [st ? `Short ${u(st.shortest)} · Long ${u(st.longest)}` : 'No measured distance yet', mine != null ? `My Bag ${u(mine)}` : null].filter(Boolean).join(' · ')
              return (
                <li key={id} className="py-3 first:pt-0 last:pb-0">
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : id)} className="block w-full text-left">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-white">{name}</span>
                      <span className="tabular text-sm text-silver-300">
                        {st && <><b className="text-lg text-white">{u(st.median)}</b> {unit}<span className="text-silver-500"> · </span></>}
                        <span className="text-silver-500">{st?.count ?? row!.count} shot{(st?.count ?? row!.count) === 1 ? '' : 's'}</span>
                      </span>
                    </span>
                    {st && <ClubRange stat={st} max={max} units={units} name={name} />}
                    <span className="tabular mt-0.5 flex justify-between gap-2 text-[11px] text-silver-500"><span>{bits}</span><span className="shrink-0 font-semibold text-silver-400">{on ? 'Close' : 'See more'}</span></span>
                  </button>
                  {on && <ClubMore row={row} name={name} units={units} />}
                </li>
              )
            })}
          </ul>
          <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-silver-500">Dot = typical distance of your full shots, from all your rounds. Thick bar = the middle half of your shots. Line = shortest to longest. All clubs use the same scale.</p>
        </Card>
      ) : (
        <Card><p className="text-sm text-silver-400">Pick a club when you add a shot. With GPS or the map its distance is measured too.</p></Card>
      )}
      {(weak > 0 || part > 0 || unclubbed > 0) && (
        <p className="mt-3 text-xs text-silver-400">
          {weak > 0 && `${weak} shot${weak === 1 ? ' is' : 's are'} left out of the distances because the GPS was weaker than ±${MAX_ACCURACY} m. `}
          {part > 0 && `${part === 1 ? "One chip or part swing is" : `${part} chips and part swings are`} left out${weak > 0 ? ' too' : ''}. `}
          {unclubbed > 0 && `${unclubbed} shot${unclubbed === 1 ? ' has' : 's have'} no club. Add it to count them.`}
        </p>
      )}
    </>
  )
}

const Fact = ({ k, v, hint }: { k: string; v: string; hint?: string }) => (
  <div className="flex flex-col">
    <dt className="order-2 text-[11px] text-silver-400">{k}</dt>
    <dd className="tabular order-1 text-2xl font-bold text-white">{v}</dd>
    {hint && <dd className="order-3 text-[11px] text-silver-500">{hint}</dd>}
  </div>
)

function ClubMore({ row, name, units }: { row?: ClubRow; name: string; units: Units }) {
  if (!row) return <p className="mt-3 text-xs text-silver-400">No shots with this club in the rounds you are looking at.</p>
  return (
    <div className="mt-3 rounded-xl bg-ink-800 p-3">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-silver-300">
        {row.sg != null && <span>Strokes gained per shot <b className="tabular text-white">{fmtSg(row.sg, 2)}</b></span>}
        {row.part > 0 && <span>{plural(row.part, 'part shot')} left out below</span>}
        {row.at > 0 && <span>At the green <b className="tabular text-white">{row.greens} of {row.at}</b> hit it</span>}
      </div>
      {row.spread.length ? <Dispersion row={row} name={name} units={units} /> : <p className="text-xs text-silver-400">Mark where the ball was hit from and where it finished, with GPS or on the map, to see how straight this club goes.</p>}
    </div>
  )
}

/** The shots behind a line, the ones that cost most first. */
const behind = (shots: LabShot[], bag: Club[], units: Units) => {
  const some = shots.slice().sort((a, b) => (a.sg ?? 0) - (b.sg ?? 0)).slice(0, 6)
  return (
    <>
      <p className="mb-1.5 text-xs text-silver-400">{shots.length > some.length ? `The ${some.length} that cost most` : 'The shots'}</p>
      <ShotList shots={some} bag={bag} units={units} />
    </>
  )
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

function ApproachTab({ lab, bag, units }: { lab: Lab; bag: Club[]; units: Units }) {
  const rows: BandRow[] = approachBands(lab.shots, units).filter(b => b.count).map(b => ({ id: b.id, label: b.label, count: b.count, sg: b.sg, more: behind(b.shots, bag, units), facts: `${plural(b.count, 'shot')} · ${b.greens} on the green${b.leave == null ? '' : ` · usually ${formatDistance(b.leave, units)} left`}.` }))
  const long = longShots(lab.shots, units)
  if (long) rows.push({ id: long.id, label: 'Long shots', count: long.count, sg: long.sg, more: behind(long.shots, bag, units), facts: `${plural(long.count, 'shot')}${long.label.replace('Long shots,', '')}, not from the tee${long.leave == null ? '' : ` · usually ${formatDistance(long.leave, units)} left`}${long.penalties ? ` · ${plural(long.penalties, 'penalty stroke')}` : ''}.` })
  return <Bands title="Approach shots by distance" rows={rows} units={units} lab={lab} empty="Shots at the green from more than 30 yards will be listed here by distance." />
}

function ShortTab({ lab, bag, units }: { lab: Lab; bag: Club[]; units: Units }) {
  const rows: BandRow[] = shortGame(lab.shots).map(b => ({ id: b.id, label: b.label, count: b.count, sg: b.sg, more: behind(b.shots, bag, units), facts: `${plural(b.count, 'shot')}${b.leave == null ? '' : ` · usually ${toHole(b.leave, 'G', units)} left`}${b.of ? ` · down in two ${b.saved} of ${b.of}` : ''}.` }))
  return <Bands title={units === 'yards' ? 'Within 30 yards of the hole' : 'Within 27 metres of the hole'} rows={rows} units={units} lab={lab} empty="Chips, pitches and bunker shots near the green will be listed here." />
}

function PuttTab({ lab, bag, units }: { lab: Lab; bag: Club[]; units: Units }) {
  const bands = puttBands(lab.shots, units).filter(b => b.count)
  const rows: BandRow[] = bands.map(b => ({ id: b.id, label: b.label, count: b.count, sg: b.sg, more: behind(b.shots, bag, units), facts: `${plural(b.count, 'putt')} · ${b.leave == null ? 'none missed' : `usually ${toHole(b.leave, 'G', units)} left`}.` }))
  const firsts = lab.shots.filter(s => s.cat === 'putt' && s.first && s.toGo != null)
  const three = firsts.filter(s => s.toGo! >= 3).length
  const one = firsts.filter(s => s.toGo === 1).length
  return (
    <>
      {firsts.length > 0 && (
        <>
          <SectionTitle>On the green</SectionTitle>
          <Card>
            <dl className="grid grid-cols-3 gap-3 text-center">
              <Fact k="Putts per hole" v={(firsts.reduce((n, s) => n + s.toGo!, 0) / firsts.length).toFixed(2)} />
              <Fact k="One-putts" v={`${Math.round((one / firsts.length) * 100)}%`} hint={`${one} of ${firsts.length}`} />
              <Fact k="Three-putts" v={`${Math.round((three / firsts.length) * 100)}%`} hint={`${three} of ${firsts.length}`} />
            </dl>
          </Card>
        </>
      )}
      {bands.length > 0 && (
        <>
          <SectionTitle>Putts holed</SectionTitle>
          <Card>
            <ul className="space-y-2.5" aria-label="Putts holed by distance">
              {bands.map(b => {
                const pct = b.of ? (b.made / b.of) * 100 : null
                return (
                  <li key={b.id} className="grid grid-cols-[5.5rem_1fr_5.5rem] items-center gap-3 text-sm" title={`${b.label}: ${b.made} of ${b.of} holed`}>
                    <span className="text-silver-300">{b.label}</span>
                    <span className="h-3 overflow-hidden rounded bg-white/[0.05]"><span className="block h-full rounded bg-silver-300" style={{ width: `${pct ?? 0}%` }} /></span>
                    <span className="tabular text-right"><b className="text-white">{pct == null ? '—' : `${Math.round(pct)}%`}</b> <span className="text-xs text-silver-500">{b.made}/{b.of}</span></span>
                  </li>
                )
              })}
            </ul>
          </Card>
        </>
      )}
      <Bands title="Worth by distance" rows={rows} units={units} lab={lab} empty="Putts will be listed here by length." />
    </>
  )
}

function Bands({ title, rows, lab, units, empty }: { title: string; rows: BandRow[]; lab: Lab; units: Units; empty: string }) {
  if (!rows.length) return <><SectionTitle>{title}</SectionTitle><Card><p className="text-sm text-silver-400">{empty}</p></Card></>
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <Card>
        <BandList rows={rows} label={title} />
        <BandKey />
      </Card>
      {!lab.holes && <div className="mt-3"><NoSg units={units} /></div>}
    </>
  )
}
