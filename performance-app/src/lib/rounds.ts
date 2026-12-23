import { db, putRound, uid } from './db'
import type { Course, CourseHole, GameId, HoleScore, Partner, Round } from './types'

/** Standard par-72 layout used for a quick round with no course. */
export const DEFAULT_PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5]

/** One way to play a course: which loop(s) and which holes, in order. */
export interface Plan {
  label: string
  holesCount: 9 | 18
  parts: { loop: string; from: number; to: number }[]
}

export function planOptions(course: Course, holesCount: 9 | 18): Plan[] {
  const loops = course.loops.filter(l => l.holes.length > 0)
  const nineLoops = loops.filter(l => maxRef(l.holes) <= 9 && l.holes.length >= 1)
  const bigLoops = loops.filter(l => maxRef(l.holes) > 9)
  const out: Plan[] = []
  const nm = (l: string) => (l === 'Main' ? '' : l + ' ')
  if (holesCount === 18) {
    for (const l of bigLoops) out.push({ label: `${nm(l.name)}18 holes`.trim(), holesCount: 18, parts: [{ loop: l.name, from: 1, to: 18 }] })
    for (const a of nineLoops) for (const b of nineLoops) if (a !== b) out.push({ label: `${a.name} + ${b.name}`, holesCount: 18, parts: [{ loop: a.name, from: 1, to: 9 }, { loop: b.name, from: 1, to: 9 }] })
  } else {
    for (const l of bigLoops) {
      out.push({ label: `${nm(l.name)}Front 9`.trim(), holesCount: 9, parts: [{ loop: l.name, from: 1, to: 9 }] })
      out.push({ label: `${nm(l.name)}Back 9`.trim(), holesCount: 9, parts: [{ loop: l.name, from: 10, to: 18 }] })
    }
    for (const l of nineLoops) out.push({ label: l.name === 'Main' ? '9 holes' : l.name, holesCount: 9, parts: [{ loop: l.name, from: 1, to: 9 }] })
  }
  return out
}

const maxRef = (hs: CourseHole[]) => Math.max(0, ...hs.map(h => h.ref))

export function findCourseHole(course: Course | undefined, loop: string | undefined, ref: number | undefined) {
  if (!course || ref == null) return undefined
  const l = course.loops.find(x => x.name === (loop ?? 'Main')) ?? course.loops[0]
  return l?.holes.find(h => h.ref === ref)
}

export async function startRound(opts: { course?: Course; plan?: Plan; holesCount: 9 | 18; name?: string; playedAt?: string; tee?: Round['tee']; playing?: number | null; game?: GameId; partners?: Omit<Partner, 'strokes'>[] }): Promise<Round> {
  const holes: HoleScore[] = []
  if (opts.course && opts.plan) {
    for (const part of opts.plan.parts) {
      for (let ref = part.from; ref <= part.to; ref++) {
        const ch = findCourseHole(opts.course, part.loop, ref)
        holes.push({
          number: holes.length + 1,
          par: ch?.par || DEFAULT_PARS[(ref - 1) % 18],
          strokes: null,
          putts: null,
          fairway: null,
          gir: null,
          loop: part.loop,
          ref,
          ...(ch?.handicap ? { si: ch.handicap } : {}),
          shots: [],
        })
      }
    }
  } else {
    for (let i = 0; i < opts.holesCount; i++) holes.push({ number: i + 1, par: DEFAULT_PARS[i], strokes: null, putts: null, fairway: null, gir: null, shots: [] })
  }
  const planLabel = opts.plan && opts.plan.parts.length > 1 ? ` (${opts.plan.label})` : opts.plan && opts.plan.parts[0].loop !== 'Main' ? ` (${opts.plan.label})` : ''
  const round: Round = {
    id: uid(),
    courseName: opts.course ? opts.course.name + planLabel : opts.name?.trim() || 'Quick round',
    courseId: opts.course?.id ?? null,
    holesCount: opts.holesCount,
    playedAt: opts.playedAt ?? new Date().toISOString(),
    status: 'in_progress',
    holes,
    ...(opts.tee ? { tee: opts.tee } : {}),
    ...(opts.playing != null ? { playing: opts.playing } : {}),
    ...(opts.game && opts.game !== 'stroke' ? { game: opts.game } : {}),
    ...(opts.partners?.length ? { partners: opts.partners.map(p => ({ ...p, strokes: holes.map(() => null) })) } : {}),
    updatedAt: new Date().toISOString(),
  }
  return putRound(round)
}

export async function activeRound() {
  const all = await db.rounds.where('status').equals('in_progress').toArray()
  return all.filter(r => !r.deleted).sort((a, b) => b.playedAt.localeCompare(a.playedAt))[0]
}

/** First hole with no score yet (or the last hole). */
export const nextHoleIndex = (r: Round) => {
  const i = r.holes.findIndex(h => h.strokes == null)
  return i === -1 ? r.holes.length - 1 : i
}

/** Rounds started before stroke indexes were saved in the round: take them from the course. */
export function withStrokeIndex(r: Round, course: Course | undefined): Round {
  if (!course || r.holes.every(h => h.si)) return r
  return { ...r, holes: r.holes.map(h => (h.si ? h : { ...h, si: findCourseHole(course, h.loop, h.ref)?.handicap })) }
}
