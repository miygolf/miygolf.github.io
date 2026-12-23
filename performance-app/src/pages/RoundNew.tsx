import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Flag, Zap } from 'lucide-react'
import CoursePicker from '../components/CoursePicker'
import { Button, ButtonLink, Card, Field, Notice, PageHeader, SectionTitle, Segmented, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { DEFAULT_PARS, findCourseHole, planOptions, startRound } from '../lib/rounds'
import { courseHoleCount, mappedGreens } from '../lib/osm'
import type { GameId, Round } from '../lib/types'
import { useRounds } from '../hooks/useData'
import { GamePicker, LevelNotice, PartnerEditor, PlayingHandicap, TeePicker, parseHcp, readPartners, showHcp, suggestHcp, useIndex, type PartnerDraft } from '../components/RoundSetup'

const today = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export default function RoundNew() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const courseId = params.get('course')
  const quick = params.get('quick') === '1'
  const course = useLiveQuery(() => (courseId ? db.courses.get(courseId) : undefined), [courseId])
  const [holes, setHoles] = useState<9 | 18>(18)
  const [planIdx, setPlanIdx] = useState(0)
  const [date, setDate] = useState(today())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [tee, setTee] = useState<Round['tee']>()
  const [game, setGame] = useState<GameId>('stroke')
  const [partners, setPartners] = useState<PartnerDraft[]>([])
  const [hcpText, setHcpText] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const { index, from } = useIndex()

  const plans = useMemo(() => (course ? planOptions(course, holes) : []), [course, holes])
  const total = course ? courseHoleCount(course) : 0

  const plan = plans[planIdx]
  const count = plan?.holesCount ?? holes
  const par = plan && course ? plan.parts.reduce((n, p) => n + Array.from({ length: p.to - p.from + 1 }, (_, i) => findCourseHole(course, p.loop, p.from + i)?.par || DEFAULT_PARS[(p.from + i - 1) % 18]).reduce((a, b) => a + b, 0), 0) : DEFAULT_PARS.slice(0, count).reduce((a, b) => a + b, 0)
  const noPar = plan && course ? plan.parts.reduce((n, p) => n + Array.from({ length: p.to - p.from + 1 }, (_, i) => findCourseHole(course, p.loop, p.from + i)?.par).filter(x => !x).length, 0) : 0
  const inPlay = useRounds()?.find(r => r.status === 'in_progress')
  const suggested = suggestHcp(index, tee, par, count)
  const text = hcpText ?? showHcp(suggested)

  const start = async () => {
    const mine = parseHcp(text)
    if (mine === undefined) return setErr('Your course handicap must be a whole number (use + for a plus handicap).')
    const flight = readPartners(partners)
    if (flight.error) return setErr(flight.error)
    if (game === 'match' && flight.list.length !== 1) return setErr('Match play is for two players: add exactly one other player.')
    if (game === 'skins' && !flight.list.length) return setErr('Skins needs at least one other player.')
    setErr(null)
    setBusy(true)
    // Ask the browser not to clear this phone's rounds when space runs low.
    void navigator.storage?.persist?.().catch(() => {})
    const playedAt = new Date(`${date}T${new Date().toTimeString().slice(0, 8)}`).toISOString()
    const extra = { tee, playing: mine, game, partners: flight.list }
    const r = await startRound(course && plan ? { course, plan, holesCount: plan.holesCount, playedAt, ...extra } : { holesCount: holes, name, playedAt, ...extra })
    nav(`/rounds/${r.id}/play`, { replace: true })
  }

  const back = (
    <Link to="/" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
      <ChevronLeft className="size-4" aria-hidden /> Home
    </Link>
  )

  const going = inPlay && (
    <div className="mb-3 flex items-center gap-3 rounded-2xl border border-warn/40 bg-warn/10 py-2.5 pl-4 pr-2.5 text-sm">
      <span className="min-w-0 flex-1 text-silver-200">You still have a round in play at <b className="text-white">{inPlay.courseName}</b>.</span>
      <ButtonLink to={`/rounds/${inPlay.id}/play`} className="!h-10 shrink-0 !px-3 text-sm">Continue it</ButtonLink>
    </div>
  )

  if (!course && !quick)
    return (
      <>
        <PageHeader title="New round" subtitle="Choose where you are playing." back={back} />
        {going}
        <button type="button" onClick={() => setParams({ quick: '1' })} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-ink-900 p-4 text-left active:bg-ink-850">
          <span className="grid size-10 place-items-center rounded-xl bg-ink-800 text-silver-200">
            <Zap className="size-5" aria-hidden />
          </span>
          <span>
            <span className="block font-semibold text-white">Quick round</span>
            <span className="block text-xs text-silver-400">Scorecard only, no course map. You set the par on each hole.</span>
          </span>
        </button>
        <CoursePicker onPick={c => setParams({ course: c.id })} />
      </>
    )

  return (
    <>
      <PageHeader title="New round" subtitle={course ? course.name : 'Quick round'} back={<button type="button" onClick={() => setParams({})} className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400"><ChevronLeft className="size-4" aria-hidden /> Change course</button>} />
      {going}
      <Card className="space-y-4">
        {quick && (
          <Field label="Name (optional)">
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Saujana Palm" maxLength={60} />
          </Field>
        )}
        <Field label="Holes" group>
          <Segmented<'9' | '18'>
            label="Holes"
            value={String(holes) as '9' | '18'}
            onChange={v => {
              setHoles(Number(v) as 9 | 18)
              setPlanIdx(0)
            }}
            options={[{ value: '9', label: '9 holes' }, { value: '18', label: '18 holes' }]}
          />
        </Field>
        {course && (
          plans.length ? (
            <Field label="Which holes">
              <select className={inputCls} value={planIdx} onChange={e => setPlanIdx(Number(e.target.value))}>
                {plans.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
              </select>
            </Field>
          ) : (
            <Notice tone="error">
              {total === 0 ? 'This course has no holes on the map yet. Use a Quick round, or create your own course.' : `This course has only ${total} holes mapped — not enough for ${holes} holes.`}
            </Notice>
          )
        )}
        {course && plans.length > 0 && mappedGreens(course) === 0 && <Notice>No green locations for this course yet. Scoring works; for GPS distances add greens on the GPS screen.</Notice>}
        {noPar > 0 && <Notice>The map has no par for {noPar === 1 ? 'one of these holes' : `${noPar} of these holes`}. The scorecard asks you for it as you play, and keeps it for next time.</Notice>}
        <Field label="Date">
          <input className={inputCls} type="date" value={date} max={today()} onChange={e => setDate(e.target.value || today())} />
        </Field>
        <Field label="Tee" group>
          <TeePicker course={course} value={tee} onChange={setTee} />
        </Field>
        <PlayingHandicap text={text} onText={setHcpText} suggested={suggested} from={from} />
        <Field label="Game" group>
          <GamePicker value={game} onChange={setGame} players={partners.length + 1} />
        </Field>
        <Field label="Playing with" group hint={partners.length ? 'Hcp = course handicap, the strokes they get today.' : undefined}>
          <PartnerEditor value={partners} onChange={setPartners} />
        </Field>
        <LevelNotice game={game} mine={text} players={partners} />
        {err && <Notice tone="error">{err}</Notice>}
        <Button variant="primary" className="w-full" disabled={busy || (!!course && !plans.length)} onClick={start}>
          <Flag className="size-4" aria-hidden /> Start round
        </Button>
      </Card>
      <SectionTitle>Tip</SectionTitle>
      <p className="text-sm text-silver-400">Everything saves on your phone as you go, so you can score with no signal. It syncs when you are back online.</p>
    </>
  )
}
