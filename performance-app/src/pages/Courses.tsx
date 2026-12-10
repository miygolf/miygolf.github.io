import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, Flag, MapPin, Minus, Plus, Trash2 } from 'lucide-react'
import CoursePicker from '../components/CoursePicker'
import { Badge, Button, ButtonLink, Card, EmptyState, Field, Notice, PageHeader, SectionTitle, Segmented, Spinner, inputCls } from '../components/ui'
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
      <PageHeader title="Create a course" subtitle="Set the pars now. Add each green's location on the GPS screen when you are there." back={backTo('/courses', 'Courses')} />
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
  if (course === undefined) return <Spinner />
  if (course === null || course.deleted)
    return <EmptyState icon={<MapPin className="size-5" />} title="Course not found" body="It may have been removed." action={<ButtonLink to="/courses">All courses</ButtonLink>} />

  const stepPar = (loop: string, ref: number, d: 1 | -1) =>
    mutateCourse(course.id, c => ({ ...c, loops: c.loops.map(l => (l.name !== loop ? l : { ...l, holes: l.holes.map(h => (h.ref === ref ? { ...h, par: Math.min(6, Math.max(3, (h.par || 4) + d)) } : h)) })) }))

  return (
    <>
      <PageHeader
        title={course.name}
        subtitle={course.source === 'osm' ? 'From OpenStreetMap' : 'Your own course'}
        back={backTo('/courses', 'Courses')}
      />
      <div className="grid grid-cols-2 gap-3">
        <ButtonLink to={`/round/new?course=${course.id}`} variant="primary"><Flag className="size-4" aria-hidden /> Play</ButtonLink>
        <ButtonLink to={`/gps?course=${course.id}`}><MapPin className="size-4" aria-hidden /> GPS</ButtonLink>
      </div>
      {course.loops.length === 0 && <Notice>No holes are mapped for this course yet. You can still play a Quick round here.</Notice>}
      {course.loops.map(l => (
        <div key={l.name}>
          <SectionTitle>{l.name === 'Main' ? 'Holes' : l.name}</SectionTitle>
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {l.holes.map(h => (
              <li key={h.ref} className="flex items-center gap-3 px-4 py-2.5">
                <span className="tabular w-8 text-lg font-bold text-white">{h.ref}</span>
                <span className="flex-1 text-xs">
                  {h.green ? <Badge tone="good">Green mapped</Badge> : <Badge>No green yet</Badge>}
                  {h.handicap ? <span className="ml-2 text-silver-500">Hcp {h.handicap}</span> : null}
                </span>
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
