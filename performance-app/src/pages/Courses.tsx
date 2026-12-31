import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Download, Flag, MapPin, Minus, PenLine, Plus, Trash2, X } from 'lucide-react'
import AddCourse from '../components/AddCourse'
import CourseOverview from '../components/CourseOverview'
import ShareMap from '../components/ShareMap'
import CoursePicker from '../components/CoursePicker'
import { Badge, Button, ButtonLink, Card, EmptyState, Field, Notice, PageHeader, SectionTitle, Segmented, Spinner, cx, inputCls } from '../components/ui'
import { TeeForm } from '../components/RoundSetup'
import { useRounds } from '../hooks/useData'
import { useMapNews } from '../hooks/useMapNews'
import { useOnline } from '../hooks/useOnline'
import { holeHistory } from '../lib/insights'
import { courseHoleCount, drawnHoles } from '../lib/osm'
import { coachOf } from '../lib/sharemap'
import { db, deleteCourse, mutateCourse, putCourse, uid } from '../lib/db'
import { DEFAULT_PARS } from '../lib/rounds'
import type { Course } from '../lib/types'

const backTo = (to: string, label: string) => (
  <Link to={to} className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> {label}
  </Link>
)

export function Courses() {
  const nav = useNavigate()
  return (
    <>
      <PageHeader title="Courses" subtitle="Your saved courses, and courses to download." back={backTo('/gps', 'GPS')} />
      <CoursePicker linkTo={c => `/courses/${c.id}`} onPick={c => nav(`/courses/${c.id}`)} />
    </>
  )
}

export function CourseNew() {
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [holes, setHoles] = useState<'9' | '18'>('18')
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) return setErr('Give the course a name.')
    const n = Number(holes)
    const c: Course = {
      id: uid(),
      name: name.trim().slice(0, 60),
      source: 'custom',
      loops: [{ name: 'Main', holes: Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: DEFAULT_PARS[i] })) }],
      updatedAt: new Date().toISOString(),
    }
    await putCourse(c)
    nav(`/courses/${c.id}`, { replace: true })
  }
  return (
    <>
      <PageHeader title="Create a course" subtitle="Set the pars now. Then draw the holes on the satellite photo, or add each green when you are there." back={backTo('/courses', 'Courses')} />
      <Card>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field label="Course name">
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. My home course" />
          </Field>
          <Field label="Holes" group>
            <Segmented label="Holes" value={holes} onChange={setHoles} options={[{ value: '9', label: '9 holes' }, { value: '18', label: '18 holes' }]} />
          </Field>
          {err && <Notice tone="error">{err}</Notice>}
          <Button type="submit" variant="primary" className="w-full">Create course</Button>
        </form>
      </Card>
    </>
  )
}

export function CourseDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const course = useLiveQuery(() => db.courses.get(id).then(c => c ?? null), [id])
  const rounds = useRounds()
  const online = useOnline()
  const history = useMemo(() => holeHistory((rounds ?? []).filter(r => !r.sample), id), [rounds, id])
  const [siEdit, setSiEdit] = useState(false)
  const [addTee, setAddTee] = useState(false)
  const map = useMapNews(course)
  if (course === undefined) return <Spinner />
  if (course === null || course.deleted)
    return <EmptyState icon={<MapPin className="size-5" />} title="Course not found" body="It may have been removed." action={<ButtonLink to="/courses">All courses</ButtonLink>} />

  const stepPar = (loop: string, ref: number, d: 1 | -1) =>
    mutateCourse(course.id, c => ({ ...c, loops: c.loops.map(l => (l.name !== loop ? l : { ...l, holes: l.holes.map(h => (h.ref === ref ? { ...h, par: Math.min(6, Math.max(3, (h.par || 4) + d)) } : h)) })) }))

  const setSi = (loop: string, ref: number, v: string) => {
    const n = Number(v)
    const si = v.trim() && Number.isInteger(n) && n >= 1 && n <= 18 ? n : undefined
    void mutateCourse(course.id, c => ({ ...c, loops: c.loops.map(l => (l.name !== loop ? l : { ...l, holes: l.holes.map(h => (h.ref === ref ? { ...h, handicap: si } : h)) })) }))
  }
  const past = (loop: string, ref: number) => history.get(`${loop}#${ref}`)
  const holes = courseHoleCount(course)
  const drawn = drawnHoles(course)
  const played = (rounds ?? []).filter(r => r.courseId === course.id && !r.sample).length

  return (
    <>
      <PageHeader
        title={course.name}
        subtitle={`${course.source === 'osm' ? 'From OpenStreetMap' : 'Your own course'}${played ? ` · ${played} round${played === 1 ? '' : 's'} here` : ''}`}
        back={backTo('/courses', 'Courses')}
      />
      <div className="grid grid-cols-2 gap-3">
        <ButtonLink to={`/round/new?course=${course.id}`} variant="primary"><Flag className="size-4" aria-hidden /> Play</ButtonLink>
        <ButtonLink to={`/gps?course=${course.id}`}><MapPin className="size-4" aria-hidden /> GPS</ButtonLink>
      </div>

      <SectionTitle action={!addTee && <button type="button" className="-my-2 h-9 text-xs font-semibold text-silver-300" onClick={() => setAddTee(true)}>Add a tee</button>}>Tees</SectionTitle>
      {(course.tees ?? []).length > 0 && (
        <ul className="mb-3 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
          {course.tees!.map(t => (
            <li key={t.id} className="flex items-center gap-3 py-1.5 pl-4 pr-2">
              <span className="flex-1 font-medium text-white">{t.name}</span>
              <span className="tabular text-sm text-silver-300">Rating {t.rating.toFixed(1)} · slope {t.slope}</span>
              <button type="button" aria-label={`Remove tee ${t.name}`} className="grid size-10 place-items-center text-silver-400" onClick={() => void mutateCourse(course.id, c => ({ ...c, tees: c.tees?.filter(x => x.id !== t.id) }))}><X className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {addTee ? <TeeForm course={course} onSaved={() => setAddTee(false)} onCancel={() => setAddTee(false)} /> : !course.tees?.length && <p className="text-sm text-silver-400">Add the rating and slope from the scorecard, so your handicap is right here.</p>}

      <SectionTitle>Course map</SectionTitle>
      <div className="space-y-3">
        {course.loops.filter(l => l.holes.some(h => h.line && h.line.length > 1)).map(l => (
          <div key={l.name}>
            {course.loops.length > 1 && <p className="mb-1.5 text-sm font-semibold text-white">{l.name}</p>}
            <CourseOverview course={course} loop={l.name} />
          </div>
        ))}
        <Card>
          <p className="font-semibold text-white">{!holes ? 'No holes on the map yet' : drawn < holes ? `${drawn} of ${holes} holes on the map` : `All ${holes} holes on the map`}</p>
          <p className="mt-0.5 text-sm text-silver-400">
            {!holes || drawn < holes
              ? 'Tap each tee and green on the satellite photo, once. Then you get distances, the hole map and your shots here every time.'
              : `${drawn ? 'Tap a hole number to open it. ' : ''}Something wrong or changed? Move the tee, the green or a corner, or add bunkers and water.`}
          </p>
          {coachOf(course) && <p className="mt-2 text-sm text-silver-300">With the map {coachOf(course)} shared. What you change here stays yours.</p>}
          <ButtonLink to={`/courses/${course.id}/map`} variant={drawn < holes || !holes ? 'primary' : 'secondary'} className="mt-3 w-full"><PenLine className="size-4" aria-hidden /> {drawn < holes || !holes ? (drawn ? 'Draw the missing holes' : 'Draw the course map') : 'Change the map'}</ButtonLink>
          {course.osm && (
            <div className="mt-3 border-t border-white/[0.06] pt-3">
              {map.news && <p className="mb-2 text-sm text-white" role="status"><b>A newer map is ready.</b> {map.news}</p>}
              <Button className="w-full" disabled={map.busy || !online} onClick={() => void map.update()}><Download className="size-4" aria-hidden /> {map.busy ? 'Updating…' : online ? 'Update course map' : 'Needs internet'}</Button>
              <p className="mt-2 text-xs text-silver-400">From OpenStreetMap. What you drew or set yourself stays.</p>
            </div>
          )}
          {map.done && <div className="mt-3"><Notice tone="success">{map.done}</Notice></div>}
          {map.error && <div className="mt-3"><Notice tone="error">{map.error}</Notice></div>}
        </Card>
        <ShareMap course={course} />
        {holes > 0 && <AddCourse course={course} />}
      </div>
      {course.loops.map(l => (
        <div key={l.name}>
          <SectionTitle action={<button type="button" aria-pressed={siEdit} className="-my-2 h-9 text-xs font-semibold text-silver-300" onClick={() => setSiEdit(e => !e)}>{siEdit ? 'Done' : 'Edit stroke index'}</button>}>{l.name === 'Main' ? 'Holes' : l.name}</SectionTitle>
          {siEdit && <SiCheck values={l.holes.map(h => h.handicap)} />}
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {l.holes.map(h => (
              <li key={h.ref} className="flex items-center gap-3 px-4 py-2.5">
                <span className="tabular w-8 text-lg font-bold text-white">{h.ref}</span>
                {siEdit ? (
                  <label className="flex flex-1 items-center gap-2 text-xs text-silver-400">
                    SI
                    <input key={h.handicap ?? 0} className={cx(inputCls, '!h-10 !w-16 !px-2 text-center')} aria-label={`Stroke index, hole ${h.ref}`} inputMode="numeric" maxLength={2} defaultValue={h.handicap ?? ''} onBlur={e => e.target.value !== String(h.handicap ?? '') && setSi(l.name, h.ref, e.target.value)} />
                  </label>
                ) : (
                  <span className="flex-1 text-xs text-silver-400">
                    {h.green ? <Badge tone="good">Green mapped</Badge> : <Badge>No green yet</Badge>}
                    {h.handicap ? <span className="ml-2">SI {h.handicap}</span> : null}
                    {past(l.name, h.ref) && <span className="mt-1 block">{past(l.name, h.ref)!.times === 1 ? `You: ${past(l.name, h.ref)!.best} once` : `You: ${past(l.name, h.ref)!.average.toFixed(1)}, best ${past(l.name, h.ref)!.best}`}</span>}
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <button type="button" className="grid size-9 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label={`Lower par, hole ${h.ref}`} disabled={(h.par || 4) <= 3} onClick={() => stepPar(l.name, h.ref, -1)}><Minus className="size-4" /></button>
                  <span className="tabular w-14 text-center text-sm"><span className="text-silver-400">Par </span><b className="text-white">{h.par || '?'}</b></span>
                  <button type="button" className="grid size-9 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label={`Raise par, hole ${h.ref}`} disabled={(h.par || 4) >= 6} onClick={() => stepPar(l.name, h.ref, 1)}><Plus className="size-4" /></button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="mt-6">
        <Button
          variant="danger"
          onClick={async () => {
            if (!confirm(`Remove ${course.name} from your courses? Your rounds there are kept.`)) return
            await deleteCourse(course.id)
            nav('/courses', { replace: true })
          }}
        >
          <Trash2 className="size-4" aria-hidden /> Remove course
        </Button>
      </div>
    </>
  )
}

/** Warns when two holes share a stroke index, or one is missing. */
function SiCheck({ values }: { values: (number | undefined)[] }) {
  const set = values.filter((v): v is number => !!v)
  const twice = [...new Set(set.filter((v, i) => set.indexOf(v) !== i))]
  const text = twice.length ? `${twice.join(', ')} ${twice.length === 1 ? 'is' : 'are'} used twice.` : set.length < values.length ? `${values.length - set.length} hole${values.length - set.length === 1 ? ' has' : 's have'} none yet.` : 'Every hole has its own number.'
  return <p className={cx('mb-2 text-xs', twice.length ? 'text-warn' : 'text-silver-400')} role="status">Copy the stroke index (1 = hardest) from the scorecard. {text}</p>
}
