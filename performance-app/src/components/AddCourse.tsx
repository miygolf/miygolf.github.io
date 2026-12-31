import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { mutateCourse } from '../lib/db'
import { fillHoles } from '../lib/rounds'
import type { Course } from '../lib/types'
import { Button, Card, Field, Notice, Segmented, inputCls } from './ui'

/** For a club with more than one course, of which the map has only some (KLGCC: West, but not East). */
export default function AddCourse({ course }: { course: Course }) {
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [holes, setHoles] = useState<'9' | '18'>('18')
  const [err, setErr] = useState<string | null>(null)
  if (!open) return <Button className="w-full" onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden /> Add another course here</Button>

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setErr('Give the course a name, like on the scorecard.')
    if (course.loops.some(l => l.name.toLowerCase() === n.toLowerCase())) return setErr(`This club already has a course called ${n}.`)
    await mutateCourse(course.id, c => fillHoles(c, [{ loop: n, from: 1, to: Number(holes) }]))
    nav(`/courses/${course.id}/map?loop=${encodeURIComponent(n)}&hole=1`)
  }
  return (
    <Card>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <div>
          <p className="font-semibold text-white">Another course at this club</p>
          <p className="mt-0.5 text-sm text-silver-400">For a second course or nine that the map does not have. You draw its holes next.</p>
        </div>
        <Field label="Name">
          <input className={inputCls} value={name} onChange={e => setName(e.target.value)} maxLength={30} placeholder="e.g. East" />
        </Field>
        <Field label="Holes" group>
          <Segmented label="Holes" value={holes} onChange={setHoles} options={[{ value: '9', label: '9 holes' }, { value: '18', label: '18 holes' }]} />
        </Field>
        {err && <Notice tone="error">{err}</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" variant="primary">Add and draw</Button>
        </div>
      </form>
    </Card>
  )
}
