import { useEffect, useState } from 'react'
import { loadOsmCourse, mapChange, mergeCourse, nextDoorText, type FreshCourse } from '../lib/osm'
import { changeMap } from '../lib/rounds'
import type { Course } from '../lib/types'
import { useOnline } from './useOnline'

/** The 2 is from version 1.12: every course is looked up once more, for holes of the club next door. */
const KEY = 'ng.mapCheck2'
const DAY = 86400_000
/** The map services are free and run by volunteers, so each course is looked up once a week at most. */
const EVERY = 7 * DAY

/** Course id to when it is due again. */
function due(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, number> | null) ?? {}
  } catch {
    return {}
  }
}
const wait = (id: string, ms: number) => localStorage.setItem(KEY, JSON.stringify({ ...due(), [id]: Date.now() + ms }))

/** Newer maps that were found and not used yet, for as long as the app is open. */
const found = new Map<string, FreshCourse>()

export interface MapUpdate {
  busy: boolean
  /** What the newer map changes, in full sentences, when there is one waiting. */
  news: string | null
  done: string | null
  error: string | null
  /** Looks now, and takes what is there. */
  update: () => Promise<void>
}

/** Looks by itself whether OpenStreetMap has a newer map of the course. Nothing changes until the player says so. */
export function useMapNews(course: Course | null | undefined): MapUpdate {
  const online = useOnline()
  const [, seen] = useState(0)
  const [s, set] = useState<{ busy?: boolean; done?: string; error?: string }>({})
  const id = course?.id
  const osm = course?.osm

  useEffect(() => set({}), [id])
  useEffect(() => {
    if (!id || !osm || !online || found.has(id) || (due()[id] ?? 0) > Date.now()) return
    const stop = new AbortController()
    // Not in the way of what the player opened the page for.
    const t = setTimeout(async () => {
      try {
        const fresh = await loadOsmCourse(osm, stop.signal)
        // Something new that is not taken yet is found again tomorrow, also when the app was closed.
        wait(id, mapChange(course, fresh) ? DAY : EVERY)
        found.set(id, fresh)
        seen(n => n + 1)
      } catch {
        // Busy or no signal: nobody asked, so nothing is said. Another try tomorrow.
        if (!stop.signal.aborted) wait(id, DAY)
      }
    }, 1500)
    return () => {
      clearTimeout(t)
      stop.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, osm?.type, osm?.id, online])

  const fresh = id ? found.get(id) : undefined
  const change = course && fresh ? mapChange(course, fresh) : null
  const news = change && [change.brings && `It brings ${change.brings}.`, change.out && `It takes out ${nextDoorText(change.out)}.`].filter(Boolean).join(' ')

  const update = async () => {
    if (!id || !osm) return
    set({ busy: true })
    try {
      const map = news && fresh ? fresh : await loadOsmCourse(osm)
      const r = await changeMap(id, c => mergeCourse(c, map))
      wait(id, EVERY)
      found.delete(id)
      const got = r && mapChange(r.before, map)
      set({ done: got ? [got.brings && `New on the map: ${got.brings}.`, got.out && `Taken out: ${nextDoorText(got.out)}.`].filter(Boolean).join(' ') : map.loops.length ? 'Nothing new. You have the latest map.' : 'OpenStreetMap has no holes for this course yet. You can draw them yourself.' })
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Could not update the course map. Please try again.' })
    }
  }
  return { busy: !!s.busy, news, done: s.done ?? null, error: s.error ?? null, update }
}
