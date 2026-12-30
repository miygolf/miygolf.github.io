import { NineTable } from '../components/ScoreTable'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Pencil, Play, Settings2, Share2, Trash2 } from 'lucide-react'
import { db, deleteRound } from '../lib/db'
import { useCourses, useProfile, useRounds } from '../hooks/useData'
import { shotsOf } from '../lib/shots'
import { collect, extremes } from '../lib/shotlab'
import ShotList from '../components/ShotList'
import { roundInsights } from '../lib/insights'
import { gameName, lines, system36 } from '../lib/games'
import { usePro } from '../lib/pro'
import { ProTag, ProWall } from '../components/Pro'
import InsightList from '../components/Insights'
import Leaderboard from '../components/Leaderboard'
import RoundEdit from '../components/RoundEdit'
import RoundNotes from '../components/RoundNotes'
import ClashCard from '../components/ClashCard'
import ShareSheet from '../components/ShareSheet'
import { useBag } from '../hooks/useBag'
import { fmt, holeDone, roundTotals } from '../lib/stats'
import { benchNote, fmtSg, holeSg, roundSg } from '../lib/sg'
import { useSgBench } from '../hooks/useSgBench'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { withStrokeIndex } from '../lib/rounds'
import { shortDate } from '../components/RoundList'
import type { Round, Units } from '../lib/types'
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, SectionTitle, Spinner, StatTile } from '../components/ui'

const back = (
  <Link to="/scorecard" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> Scorecard
  </Link>
)

export default function RoundDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const round = useLiveQuery(async () => {
    const r = await db.rounds.get(id)
    return r ? withStrokeIndex(r, r.courseId ? await db.courses.get(r.courseId) : undefined) : null
  }, [id])
  const { units, fullName } = useProfile()
  const rounds = useRounds()
  const insights = useMemo(() => (round && rounds ? roundInsights(round, rounds) : []), [round, rounds])
  const [sheet, setSheet] = useState<'share' | 'edit' | null>(null)
  const pro = usePro()

  if (round === undefined) return <Spinner />
  if (round === null || round.deleted)
    return (
      <>
        <PageHeader title="Round not found" back={back} />
        <EmptyState icon={<Trash2 className="size-5" />} title="This round isn't on this device" body="It may have been deleted." />
      </>
    )

  // Sample rounds show everything, so players can look before they buy.
  const open = pro.open || !!round.sample
  const t = roundTotals(round)
  const me = lines(round)[0]
  const empty = round.holes.filter(h => !holeDone(h)).map(h => h.number)
  const guess = round.holes.filter(h => h.guess).map(h => h.number)
  const s36 = system36(round.holes)
  const flight = !!round.partners?.length || (round.game ?? 'stroke') !== 'stroke'
  const extras: [string, string, string][] = []
  if (t.holesPlayed && round.playing != null) extras.push(['Net', t.picked ? '—' : String(me.net), `Course handicap ${round.playing < 0 ? '+' + -round.playing : round.playing}`], ['Stableford', String(me.points), 'Points'])
  if (s36) extras.push(['System 36', String(s36.net), `Net, handicap ${s36.handicap}`])
  if (round.tee) extras.push(['Tee', round.tee.name, `${round.tee.rating.toFixed(1)} / ${round.tee.slope}`])
  const del = async () => {
    if (!confirm(`Delete this round at ${round.courseName}? This can't be undone.`)) return
    await deleteRound(round.id)
    nav('/scorecard', { replace: true })
  }

  return (
    <>
      <PageHeader title={round.courseName} subtitle={`${shortDate(round.playedAt)} · ${round.holesCount} holes`} back={back} action={round.sample ? <Badge>Sample</Badge> : undefined} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Score" value={t.holesPlayed ? String(t.strokes) : '—'} hint={t.holesPlayed ? `${fmt.toPar(t.toPar)} to par${t.holesPlayed < round.holesCount ? `, ${t.holesPlayed} holes` : ''}` : undefined} />
        <StatTile label="Putts" value={t.putts == null ? '—' : String(t.putts)} hint={t.putts != null && t.puttHoles < t.holesPlayed ? `on ${t.puttHoles} hole${t.puttHoles === 1 ? '' : 's'}` : undefined} />
        <StatTile label="Fairways" value={t.fairways.of ? `${t.fairways.hit}/${t.fairways.of}` : '—'} />
        <StatTile label="GIR" value={t.gir.of ? `${t.gir.hit}/${t.gir.of}` : '—'} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Button variant="primary" disabled={!t.holesPlayed} onClick={() => (open ? setSheet('share') : nav('/pro'))}><Share2 className="size-4" aria-hidden /> Share{!open && pro.known && <ProTag className="!border-black/20 !text-ink-950" />}</Button>
        <Button disabled={!!round.sample} onClick={() => setSheet('edit')}><Settings2 className="size-4" aria-hidden /> Details</Button>
      </div>

      <ClashCard round={round} className="mt-3" />
      {round.status === 'complete' && !round.sample && empty.length > 0 && t.holesPlayed > 0 && (
        <div className="mt-3 rounded-2xl border border-warn/40 bg-warn/10 p-4 text-sm">
          <p className="font-semibold text-white">Not counted for your handicap or averages</p>
          <p className="mt-0.5 text-silver-300">{empty.length === 1 ? `Hole ${empty[0]} has` : `Holes ${empty.join(', ')} have`} no score. Add {empty.length === 1 ? 'it' : 'them'}, or choose “Pick up” if you did not finish the hole.</p>
          <ButtonLink to={`/rounds/${round.id}/play?hole=${empty[0]}`} className="mt-3 !h-10 !px-3.5 text-sm">Go to hole {empty[0]}</ButtonLink>
        </div>
      )}
      {t.picked > 0 && <p className="mt-3 text-sm text-silver-400">Picked up on {t.picked === 1 ? 'one hole' : `${t.picked} holes`}, so there is no total score. For your handicap a picked-up hole counts as a net double bogey.</p>}
      {guess.length > 0 && (
        <p className="mt-3 text-sm text-warn">
          Par is not checked on {guess.length === round.holesCount ? 'any hole' : `hole${guess.length === 1 ? '' : 's'} ${guess.join(', ')}`}, so “to par” may be wrong. <Link className="font-semibold underline underline-offset-2" to={`/rounds/${round.id}/play?hole=${guess[0]}`}>Check it</Link>
        </p>
      )}

      {open && insights.length > 0 && (
        <>
          <SectionTitle>What stood out</SectionTitle>
          <Card><InsightList items={insights} /></Card>
        </>
      )}

      {flight && (
        <>
          <SectionTitle>{gameName(round.game)}</SectionTitle>
          <Card><Leaderboard round={round} me={fullName.split(/\s+/)[0] || 'You'} /></Card>
        </>
      )}

      <SectionTitle>Scorecard</SectionTitle>
      <Card className="space-y-4">
        <NineTable holes={round.holes.slice(0, 9)} label="Out" />
        {round.holesCount === 18 && <NineTable holes={round.holes.slice(9, 18)} label="In" />}
        <p className="text-xs text-silver-500">○ birdie or better · □ bogey · ▣ double bogey or worse · FW ● hit, ← left, → right</p>
      </Card>
      {extras.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.07]">
          {extras.map(([k, v, h]) => (
            <div key={k} className="bg-ink-900 px-4 py-3">
              <dt className="text-[13px] text-silver-400">{k}</dt>
              <dd className="tabular mt-0.5 truncate text-xl font-semibold text-white">{v}</dd>
              <dd className="text-xs text-silver-500">{h}</dd>
            </div>
          ))}
          {extras.length % 2 === 1 && <div className="bg-ink-900" aria-hidden />}
        </dl>
      )}
      <RoundShotsCard round={round} units={units} locked={!open} />
      {open && round.holes.some(h => h.track?.length) && <RoundSgCard round={round} />}
      {!round.sample && (
        <>
          <SectionTitle>Notes</SectionTitle>
          <RoundNotes key={round.id} round={round} />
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
      {sheet === 'share' && <ShareSheet round={round} player={fullName} onClose={() => setSheet(null)} />}
      {sheet === 'edit' && <RoundEdit round={round} onClose={() => setSheet(null)} />}
    </>
  )
}

/** The way into the replay, with the shots that decided the round. Without shots: how to add them now. */
function RoundShotsCard({ round, units, locked }: { round: Round; units: Units; locked: boolean }) {
  const [bench] = useSgBench()
  const bag = useBag()
  const courses = useCourses()
  const holes = round.holes.filter(h => shotsOf(h).length)
  const { worst, best } = useMemo(() => extremes(collect([round], bench, courses ?? []).shots, 3), [round, bench, courses])
  if (!holes.length && (round.sample || round.status !== 'complete')) return null
  const n = holes.reduce((s, h) => s + shotsOf(h).length, 0)
  return (
    <>
      <SectionTitle>Shot by shot</SectionTitle>
      {holes.length && locked ? (
        <ProWall tool="sg" note={`${n} shot${n === 1 ? '' : 's'} on ${holes.length === round.holesCount ? 'every hole' : `${holes.length} of ${round.holesCount} holes`} ${n === 1 ? 'is' : 'are'} saved and ready to look at.`}>
          {!round.sample && <ButtonLink to={`/rounds/${round.id}/play?hole=${holes[0].number}&shots=1`} className="mt-3 w-full"><Pencil className="size-4" aria-hidden /> Change shots</ButtonLink>}
        </ProWall>
      ) : holes.length ? (
        <>
          <Card>
            <p className="text-sm text-silver-300">{n} shot{n === 1 ? '' : 's'} on {holes.length === round.holesCount ? 'every hole' : `${holes.length} of ${round.holesCount} holes`}. See each one again and what it was worth.</p>
            <ButtonLink to={`/rounds/${round.id}/shots`} variant="primary" className="mt-3 w-full"><Play className="size-4" aria-hidden /> Replay the round</ButtonLink>
          </Card>
          {worst.length > 0 && <><h3 className="mb-2 mt-4 text-sm font-semibold text-silver-300">Cost you most</h3><ShotList shots={worst} bag={bag} units={units} course={false} /></>}
          {best.length > 0 && <><h3 className="mb-2 mt-4 text-sm font-semibold text-silver-300">Best shots</h3><ShotList shots={best} bag={bag} units={units} course={false} /></>}
        </>
      ) : (
        <Card>
          <p className="text-sm text-silver-300">Still remember the round? Lay the shots out from your score, add the distances, and see where the strokes went.</p>
          <ButtonLink to={`/rounds/${round.id}/play?hole=1&shots=1`} className="mt-3 w-full">Add my shots</ButtonLink>
        </Card>
      )}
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
                <Link key={h.number} to={`/rounds/${round.id}/shots?hole=${h.number}`} className="tabular inline-flex h-9 items-center gap-1 rounded-lg bg-ink-800 px-2.5 text-xs text-silver-300 active:bg-ink-700">
                  Hole {h.number} <b className="text-white">{fmtSg(holeSg(h, bench)!.split.total)}</b>
                </Link>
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
