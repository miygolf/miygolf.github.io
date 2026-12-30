import { db, getMeta, queue, uid } from './db'
import { fmt, roundTotals } from './stats'
import { lines, system36 } from './games'
import type { Course, HoleScore, Profile, Round } from './types'

export interface Backup {
  profile: Profile | null
  rounds: Round[]
  courses: Course[]
  /** Account the data belonged to, when it was signed in. */
  owner: string | null
  exportedAt: string | null
  /** Entries that were damaged and left out. */
  skipped: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isDate = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x))
const numOrNull = (x: unknown) => x == null || (typeof x === 'number' && Number.isFinite(x))

const okHole = (h: unknown): h is HoleScore => isObj(h) && Number.isInteger(h.number) && typeof h.par === 'number' && numOrNull(h.strokes) && numOrNull(h.putts)
const okRound = (r: unknown): r is Round =>
  isObj(r) && typeof r.id === 'string' && UUID.test(r.id) && typeof r.courseName === 'string' && isDate(r.playedAt) && (r.holesCount === 9 || r.holesCount === 18) && (r.status === 'in_progress' || r.status === 'complete') && Array.isArray(r.holes) && r.holes.length === r.holesCount && r.holes.every(okHole)
const okCourse = (c: unknown): c is Course =>
  isObj(c) && typeof c.id === 'string' && UUID.test(c.id) && typeof c.name === 'string' && Array.isArray(c.loops) && c.loops.every(l => isObj(l) && typeof l.name === 'string' && Array.isArray(l.holes) && l.holes.every(h => isObj(h) && typeof h.ref === 'number' && typeof h.par === 'number'))

/** Reads a backup file's text. Throws a plain message when it isn't one of ours. */
export function readBackup(text: string): Backup {
  let d: unknown
  try {
    d = JSON.parse(text)
  } catch {
    throw new Error('That file is not an NGShot backup.')
  }
  if (!isObj(d) || !Array.isArray(d.rounds)) throw new Error('That file is not an NGShot backup.')
  const allCourses = Array.isArray(d.courses) ? d.courses : []
  const rounds = d.rounds.filter(okRound)
  const courses = allCourses.filter(okCourse)
  return {
    profile: isObj(d.profile) && typeof d.profile.fullName === 'string' ? (d.profile as unknown as Profile) : null,
    rounds,
    courses,
    owner: typeof d.owner === 'string' ? d.owner : null,
    exportedAt: isDate(d.exportedAt) ? (d.exportedAt as string) : null,
    skipped: d.rounds.length - rounds.length + (allCourses.length - courses.length),
  }
}

export async function makeBackup() {
  return JSON.stringify(
    {
      app: 'NGShot',
      exportedAt: new Date().toISOString(),
      owner: await getMeta<string | null>('ownerId', null),
      profile: await db.profile.get('me'),
      rounds: (await db.rounds.toArray()).filter(r => !r.deleted),
      courses: (await db.courses.toArray()).filter(c => !c.deleted),
    },
    null,
    2,
  )
}

/**
 * Puts a backup back: adds what is missing and replaces only copies older than the backup's.
 * Nothing on the phone is removed. The profile is only filled in when this phone has none.
 */
export async function restoreBackup(b: Backup) {
  const owner = await getMeta<string | null>('ownerId', null)
  // Another account's file: the cloud refuses records with that account's ids, so give them new ones.
  const foreign = !!owner && !!b.owner && owner !== b.owner
  const ids = new Map<string, string>()
  const idOf = (id: string) => (foreign ? (ids.get(id) ?? ids.set(id, uid()).get(id)!) : id)
  const now = new Date().toISOString()
  let rounds = 0
  let courses = 0
  let profile = false
  await db.transaction('rw', [db.rounds, db.courses, db.profile, db.outbox], async () => {
    for (const c of b.courses) {
      const id = idOf(c.id)
      const cur = await db.courses.get(id)
      if (cur && !cur.deleted && (cur.updatedAt ?? '') >= (c.updatedAt ?? '')) continue
      await db.courses.put({ ...c, id, deleted: false, updatedAt: now })
      if (c.source !== 'sample') await queue('courses', 'upsert', id)
      courses++
    }
    for (const r of b.rounds) {
      const id = idOf(r.id)
      const cur = await db.rounds.get(id)
      if (cur && !cur.deleted && (cur.updatedAt ?? '') >= (r.updatedAt ?? '')) continue
      await db.rounds.put({ ...r, id, courseId: r.courseId ? idOf(r.courseId) : null, deleted: false, updatedAt: now })
      if (!r.sample) await queue('rounds', 'upsert', id)
      rounds++
    }
    const p = await db.profile.get('me')
    if (b.profile && !p?.fullName) {
      await db.profile.put({ ...p, ...b.profile, id: 'me', updatedAt: now })
      await queue('profiles', 'upsert', 'me')
      profile = true
    }
  })
  return { rounds, courses, profile }
}

/** A value for a spreadsheet: quoted, and never read as a formula. */
const cell = (v: unknown) => {
  const t = v == null ? '' : String(v)
  return typeof v === 'string' ? `"${(/^[=+\-@\t\r]/.test(t) ? "'" : '') + t.replace(/"/g, '""')}"` : t
}

/** The day on the player's clock, as 2026-12-23. */
export const localDay = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** One row per round, for Excel or Google Sheets. */
export function roundsCsv(rounds: Round[]) {
  const head = ['Date', 'Course', 'Holes', 'Status', 'Score', 'To par', 'Course handicap', 'Net', 'Stableford', 'System 36 handicap', 'System 36 net', 'Putts', 'Fairways hit', 'Fairways', 'GIR', 'Greens', 'Tee', 'Rating', 'Slope', 'Notes', ...Array.from({ length: 18 }, (_, i) => `H${i + 1}`)]
  const rows = rounds
    .slice()
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt))
    .map(r => {
      const t = roundTotals(r)
      const l = lines(r)[0]
      const s36 = system36(r.holes)
      const none = r.playing == null
      return [localDay(r.playedAt), r.courseName, r.holesCount, r.status === 'complete' ? 'Finished' : 'In play', t.holesPlayed ? t.strokes : null, t.holesPlayed ? fmt.toPar(t.toPar).replace('E', '0').replace('+', '') : null, r.playing, none ? null : l.net, none ? null : l.points, s36?.handicap, s36?.net, t.putts, t.fairways.hit, t.fairways.of, t.gir.hit, t.gir.of, r.tee?.name ?? null, r.tee?.rating, r.tee?.slope, r.notes ?? null, ...Array.from({ length: 18 }, (_, i) => r.holes[i]?.strokes ?? (r.holes[i]?.picked ? 'Picked up' : null))]
    })
  // A leading mark tells Excel the file is UTF-8.
  return '\ufeff' + [head, ...rows].map(row => row.map(cell).join(',')).join('\r\n')
}

/** Saves a file: the share sheet on phones that support it (iPhone apps can't download), else a download. */
export async function saveFile(blob: Blob, name: string, title = name): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], name, { type: blob.type })
  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
      // Sharing refused (e.g. this file type): download instead.
    }
  }
  download(blob, name)
  return 'saved'
}

/** Straight to the downloads. For pictures on Android, whose share list has no "save to photos". */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
