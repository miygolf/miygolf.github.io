import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react'
import { db, deleteRound } from '../lib/db'
import { distance } from '../lib/geo'
import { formatDistance } from '../lib/units'
import { useProfile } from '../hooks/useData'
import { useBag } from '../hooks/useBag'
import { fmt, holeGir, roundTotals } from '../lib/stats'
import type { HoleScore } from '../lib/types'
import { shortDate } from '../components/RoundList'
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SectionTitle, Spinner, StatTile, cx } from '../components/ui'

const back = (
  <Link to="/scorecard" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> Scorecard
  </Link>
)

function scoreCls(h: HoleScore) {
  if (h.strokes == null) return 'text-silver-500'
  const d = h.strokes - h.par
  if (d <= -1) return 'rounded-full ring-1 ring-silver-200 text-white'
  if (d === 1) return 'rounded-sm ring-1 ring-silver-500 text-silver-100'
  if (d >= 2) return 'rounded-sm ring-2 ring-silver-500 text-silver-100'
  return 'text-white'
}

function NineTable({ holes, label }: { holes: HoleScore[]; label: string }) {
  const sum = (f: (h: HoleScore) => number | null) => {
    const v = holes.map(f).filter((x): x is number => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) : '–'
  }
  const fw = (h: HoleScore) => (h.par === 3 || h.fairway === 'na' ? '' : h.fairway === 'hit' ? '●' : h.fairway ? { left: '←', right: '→', short: '↓' }[h.fairway] : '')
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="tabular w-full min-w-[480px] border-separate border-spacing-0 text-center text-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-silver-400">
            <th scope="row" className="py-2 pr-2 text-left font-semibold">Hole</th>
            {holes.map(h => <th key={h.number} scope="col" className="font-semibold">{h.number}</th>)}
            <th scope="col" className="font-semibold">{label}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="text-silver-400">
            <th scope="row" className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider">Par</th>
            {holes.map(h => <td key={h.number}>{h.par}</td>)}
            <td className="font-semibold">{sum(h => h.par)}</td>
          </tr>
          <tr>
            <th scope="row" className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider text-silver-400">Score</th>
            {holes.map(h => (
              <td key={h.number}>
                <span className={cx('inline-grid size-7 place-items-center font-semibold', scoreCls(h))}>{h.strokes ?? '–'}</span>
              </td>
            ))}
            <td className="font-bold text-white">{sum(h => h.strokes)}</td>
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider text-silver-400">Putts</th>
            {holes.map(h => <td key={h.number}>{h.putts ?? '–'}</td>)}
            <td className="font-semibold">{sum(h => h.putts)}</td>
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider text-silver-400">FW</th>
            {holes.map(h => <td key={h.number} aria-label={h.fairway ?? 'not recorded'}>{fw(h)}</td>)}
            <td />
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 pr-2 text-left text-[11px] font-semibold uppercase tracking-wider text-silver-400">GIR</th>
            {holes.map(h => {
              const g = holeGir(h)
              return <td key={h.number} aria-label={g == null ? 'not recorded' : g ? 'yes' : 'no'}>{g == null ? '' : g ? '●' : '○'}</td>
            })}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  )
}

export default function RoundDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const round = useLiveQuery(() => db.rounds.get(id).then(r => r ?? null), [id])
  const { units } = useProfile()
  const bag = useBag()
  const { hash } = useLocation()
  const loaded = !!round
  useEffect(() => {
    if (loaded && hash === '#shots') document.getElementById('shots')?.scrollIntoView({ block: 'start' })
  }, [loaded, hash])

  if (round === undefined) return <Spinner />
  if (round === null || round.deleted)
    return (
      <>
        <PageHeader title="Round not found" back={back} />
        <EmptyState icon={<Trash2 className="size-5" />} title="This round isn't on this device" body="It may have been deleted." />
      </>
    )

  const t = roundTotals(round)
  const del = async () => {
    if (!confirm(`Delete this round at ${round.courseName}? This can't be undone.`)) return
    await deleteRound(round.id)
    nav('/scorecard', { replace: true })
  }

  return (
    <>
      <PageHeader title={round.courseName} subtitle={`${shortDate(round.playedAt)} · ${round.holesCount} holes`} back={back} action={round.sample ? <Badge>Sample</Badge> : undefined} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Score" value={t.holesPlayed ? String(t.strokes) : '—'} hint={t.holesPlayed ? `${fmt.toPar(t.toPar)} to par` : undefined} />
        <StatTile label="Putts" value={t.putts == null ? '—' : String(t.putts)} />
        <StatTile label="Fairways" value={t.fairways.of ? `${t.fairways.hit}/${t.fairways.of}` : '—'} />
        <StatTile label="GIR" value={t.gir.of ? `${t.gir.hit}/${t.gir.of}` : '—'} />
      </div>
      <SectionTitle>Scorecard</SectionTitle>
      <Card className="space-y-4">
        <NineTable holes={round.holes.slice(0, 9)} label="Out" />
        {round.holesCount === 18 && <NineTable holes={round.holes.slice(9, 18)} label="In" />}
        <p className="text-xs text-silver-500">○ birdie or better · □ bogey · ▣ double bogey or worse · FW ● hit, ← left, → right</p>
      </Card>
      {round.holes.some(h => h.shots?.length) && (
        <>
          <SectionTitle><span id="shots">Marked shots</span></SectionTitle>
          <Card className="space-y-3">
            {round.holes.filter(h => h.shots?.length).map(h => (
              <div key={h.number}>
                <div className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-silver-400">Hole {h.number} · par {h.par}</div>
                <ol className="space-y-1 text-sm">
                  {h.shots!.map((s, i) => {
                    const next = h.shots![i + 1]
                    return (
                      <li key={s.id} className="flex justify-between text-silver-300">
                        <span>{i + 1}. {s.club ? bag.find(c => c.id === s.club)?.name ?? s.club : 'No club'}</span>
                        <span className="tabular font-semibold text-white">{next ? formatDistance(distance(s, next), units) : '—'}</span>
                      </li>
                    )
                  })}
                </ol>
              </div>
            ))}
          </Card>
        </>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        {!round.sample && (
          <ButtonLink to={`/rounds/${round.id}/play`}>
            <Pencil className="size-4" aria-hidden /> {round.status === 'in_progress' ? 'Continue round' : 'Edit scores'}
          </ButtonLink>
        )}
        <Button variant="danger" onClick={del}>
          <Trash2 className="size-4" aria-hidden /> Delete round
        </Button>
      </div>
    </>
  )
}
