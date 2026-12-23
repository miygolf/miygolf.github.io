import { mutateCourse } from '../lib/db'
import { fillHoles } from '../lib/rounds'
import type { Course } from '../lib/types'
import { Button, Card } from './ui'

/** For a course that has only its outline on the map: number the holes, so pars and greens can be filled in. */
export default function AddHoles({ course }: { course: Course }) {
  const add = (to: number) => void mutateCourse(course.id, c => fillHoles(c, [{ loop: 'Main', from: 1, to }]))
  return (
    <Card>
      <p className="font-semibold text-white">The map has no holes for this course yet</p>
      <p className="mt-0.5 text-sm text-silver-400">Add them here, then set the pars from the scorecard and the greens on the GPS page. You only do it once.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Button onClick={() => add(9)}>Add 9 holes</Button>
        <Button variant="primary" onClick={() => add(18)}>Add 18 holes</Button>
      </div>
    </Card>
  )
}
