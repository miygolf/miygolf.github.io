import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Flag, Zap } from 'lucide-react'
import CoursePicker from '../components/CoursePicker'
import { Button, Card, Field, Notice, PageHeader, SectionTitle, Segmented, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { planOptions, startRound } from '../lib/rounds'
import { courseHoleCount, mappedGreens } from '../lib/osm'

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

  const plans = useMemo(() => (course ? planOptions(course, holes) : []), [course, holes])
  const total = course ? courseHoleCount(course) : 0

  const start = async () => {
    setBusy(true)
    const playedAt = new Date(`${date}T${new Date().toTimeString().slice(0, 8)}`).toISOString()
    const plan = plans[planIdx]
    const r = await startRound(course && plan ? { course, plan, holesCount: plan.holesCount, playedAt } : { holesCount: holes, name, playedAt })
    nav(`/rounds/${r.id}/play`, { replace: true })
  }

  const back = (
    <Link to="/" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
      <ChevronLeft className="size-4" aria-hidden /> Home
    </Link>
  )

  if (!course && !quick)
    return (
      <>
        <PageHeader title="New round" subtitle="Choose where you are playing." back={back} />
        <button type="button" onClick={() => setParams({ quick: '1' })} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-ink-900 p-4 text-left active:bg-ink-850">
          <span className="grid size-10 place-items-center rounded-xl bg-ink-800 text-silver-200">
            <Zap className="size-5" aria-hidden />
          </span>
          <span>
            <span className="block font-semibold text-white">Quick round</span>
            <span className="block text-xs text-silver-400">Scorecard only, no course map. Pars can be changed per hole.</span>
          </span>
        </button>
        <CoursePicker onPick={c => setParams({ course: c.id })} />
      </>
    )

  return (
    <>
      <PageHeader title="New round" subtitle={course ? course.name : 'Quick round'} back={<button type="button" onClick={() => setParams({})} className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400"><ChevronLeft className="size-4" aria-hidden /> Change course</button>} />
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
        <Field label="Date">
          <input className={inputCls} type="date" value={date} max={today()} onChange={e => setDate(e.target.value || today())} />
        </Field>
        <Button variant="primary" className="w-full" disabled={busy || (!!course && !plans.length)} onClick={start}>
          <Flag className="size-4" aria-hidden /> Start round
        </Button>
      </Card>
      <SectionTitle>Tip</SectionTitle>
      <p className="text-sm text-silver-400">Everything saves on your phone as you go, so you can score with no signal. It syncs when you are back online.</p>
    </>
  )
}
