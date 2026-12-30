import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Crosshair, Pencil, Share2 } from 'lucide-react'
import { db } from '../lib/db'
import { loggedHole, shotsOf } from '../lib/shots'
import { useProfile } from '../hooks/useData'
import { useBag } from '../hooks/useBag'
import { useSgBench } from '../hooks/useSgBench'
import { HoleShareSheet } from '../components/ShareSheet'
import { usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import RoundReplay from '../components/RoundReplay'
import { SgBenchSwitch } from '../components/SgBars'
import { shortDate } from '../components/RoundList'
import { Badge, Button, ButtonLink, EmptyState, PageHeader, Spinner } from '../components/ui'

export default function RoundShots() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { units, fullName } = useProfile()
  const [share, setShare] = useState(false)
  const pro = usePro()
  const all = useBag()
  // A new list each render would draw the share picture again and again.
  const key = JSON.stringify(all)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bag = useMemo(() => all, [key])
  const [bench] = useSgBench()
  const data = useLiveQuery(async () => {
    const round = await db.rounds.get(id)
    return { round: round && !round.deleted ? round : null, course: round?.courseId ? await db.courses.get(round.courseId) : undefined }
  }, [id])
  const back = (
    <Link to={data?.round ? `/rounds/${id}` : '/scorecard'} className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
      <ChevronLeft className="size-4" aria-hidden /> {data?.round ? 'Round' : 'Scorecard'}
    </Link>
  )
  if (!data) return <Spinner />
  const { round, course } = data
  if (!round)
    return (
      <>
        <PageHeader title="Round not found" back={back} />
        <EmptyState icon={<Crosshair className="size-5" />} title="This round isn't on this device" body="It may have been deleted." />
      </>
    )
  const hole = loggedHole(round.holes, (Number(params.get('hole')) || 1) - 1)
  const any = round.holes.some(h => shotsOf(h).length)
  const edit = `/rounds/${round.id}/play?hole=${hole + 1}&shots=1`
  return (
    <>
      <PageHeader title="Shot by shot" subtitle={`${round.courseName} · ${shortDate(round.playedAt)}`} back={back} action={round.sample ? <Badge>Sample</Badge> : undefined} />
      {any && !pro.open && !round.sample ? (
        <ProWall tool="replay" note="The shots of this round are saved. You can still change them.">
          <ButtonLink to={edit} className="mt-3 w-full"><Pencil className="size-4" aria-hidden /> Change shots</ButtonLink>
        </ProWall>
      ) : any ? (
        <>
          <RoundReplay round={round} course={course} bag={bag} units={units} bench={bench} hole={hole} shot={params.get('shot') ? Number(params.get('shot')) - 1 : null} onHole={i => setParams({ hole: String(i + 1) }, { replace: true })} />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button variant="primary" className="!px-2" onClick={() => setShare(true)}><Share2 className="size-4" aria-hidden /> Share hole</Button>
            {!round.sample && <ButtonLink to={edit} className="!px-2"><Pencil className="size-4" aria-hidden /> Change shots</ButtonLink>}
          </div>
          {share && <HoleShareSheet round={round} hole={hole} course={course} bag={bag} units={units} bench={bench} player={fullName} onClose={() => setShare(false)} />}
          <SgBenchSwitch className="mt-6" />
        </>
      ) : (
        <EmptyState icon={<Crosshair className="size-5" />} title="No shots in this round yet" body="Open a hole on the scorecard and choose “Shot by shot”. You can still do it after the round: lay the shots out from your score, then add the distances or tap them on the map." action={round.sample ? undefined : <ButtonLink to={edit} variant="primary">Add shots</ButtonLink>} />
      )}
    </>
  )
}
