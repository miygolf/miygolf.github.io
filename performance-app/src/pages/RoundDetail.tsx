import { NineTable } from '../components/ScoreTable'
import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react'
import { db, deleteRound } from '../lib/db'
import { distance } from '../lib/geo'
import { formatDistance } from '../lib/units'
import { useProfile } from '../hooks/useData'
import { useBag } from '../hooks/useBag'
import { fmt, roundTotals } from '../lib/stats'
import { benchNote, fmtSg, holeSg, roundSg } from '../lib/sg'
import { useSgBench } from '../hooks/useSgBench'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { shortDate } from '../components/RoundList'
import type { Round } from '../lib/types'
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SectionTitle, Spinner, StatTile } from '../components/ui'

const back = (
  <Link to="/scorecard" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> Scorecard
  </Link>
)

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
      {round.holes.some(h => h.track?.length) && <RoundSgCard round={round} />}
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

function RoundSgCard({ round }: { round: Round }) {
  const [bench] = useSgBench()
  const r = roundSg(round, bench)
  const counted = round.holes.filter(h => holeSg(h, bench))
  return (
    <>
      <SectionTitle>Strokes gained</SectionTitle>
      <Card>
        <SgBenchSwitch className="mb-4" />
        {r.holes ? (
          <>
            <p className="mb-3 text-xs text-silver-500">
              {r.holes} of {round.holesCount} holes entered shot by shot. Totals for those holes, not scaled.
            </p>
            <SgBars split={r.split} label="Strokes gained this round" />
            <SgScale />
            <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Strokes gained by hole">
              {counted.map(h => (
                <span key={h.number} className="tabular rounded-lg bg-ink-850 px-2 py-1 text-xs text-silver-300">
                  Hole {h.number} <b className="text-white">{fmtSg(holeSg(h, bench)!.split.total)}</b>
                </span>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-silver-400">Shots are entered, but they don't add up to the score on any hole yet. Open the hole and finish its shots.</p>
        )}
        {r.unmatched > 0 && r.holes > 0 && <p className="mt-3 text-xs text-silver-500">{r.unmatched} more hole{r.unmatched === 1 ? ' has' : 's have'} shots that don't add up to the score, so {r.unmatched === 1 ? 'it is' : 'they are'} left out.</p>}
        <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">{benchNote(bench)}</p>
      </Card>
    </>
  )
}
