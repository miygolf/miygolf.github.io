import { ask, tell } from './host'

/**
 * A stand-in for Dexie (the phone's database) with just the calls that lib/db.ts, lib/rounds.ts and lib/sync.ts make,
 * so those files run on the watch as they are. Everything is kept in memory and every change is written to the watch.
 * Kotlin keeps the rows: [table, key, json].
 */
type Row = Record<string, unknown>
type Saved = [table: string, key: string, json: string | null]

const stored = new Map<string, Map<string, unknown>>()
for (const [t, k, json] of ask<Saved[]>('load') ?? []) {
  if (!stored.has(t)) stored.set(t, new Map())
  try {
    stored.get(t)!.set(k, JSON.parse(json!))
  } catch {
    // One unreadable row must not keep the app from opening.
  }
}
const tableRows = (t: string) => {
  if (!stored.has(t)) stored.set(t, new Map())
  return stored.get(t)!
}

const listeners: ((table: string) => void)[] = []
/** Called after each change, with the name of the table. */
export const onChange = (fn: (table: string) => void) => void listeners.push(fn)

/** Inside a transaction: what was there before, to go back to when it fails, and nothing is written until the end. */
let undo: Map<string, [string, string, unknown]> | null = null

function write(t: string, k: string, value: unknown) {
  const rows = tableRows(t)
  const at = `${t} ${k}`
  if (undo && !undo.has(at)) undo.set(at, [t, k, rows.get(k)])
  if (value === undefined) rows.delete(k)
  else rows.set(k, value)
  if (!undo) save([[t, k]])
}
function save(changed: [string, string][]) {
  if (!changed.length) return
  tell('save', changed.map(([t, k]): Saved => [t, k, tableRows(t).has(k) ? JSON.stringify(tableRows(t).get(k)) : null]))
  for (const t of new Set(changed.map(c => c[0]))) for (const fn of listeners) fn(t)
}

/** Everything in a table, at once. For drawing the screen. */
export const all = <T>(t: string) => [...tableRows(t).values()] as T[]
/** Empties the watch. */
export const wipe = () => {
  for (const t of stored.keys()) save([...tableRows(t).keys()].map(k => (tableRows(t).delete(k), [t, k] as [string, string])))
}

class Found {
  constructor(private table: Shelf, private test: (x: Row) => boolean) {}
  private rows = () => this.table.rows().filter(this.test)
  toArray = async () => this.rows()
  count = async () => this.rows().length
  last = async () => this.rows().at(-1)
  sortBy = async (k: string) => this.rows().sort((a, b) => ((a[k] as number) < (b[k] as number) ? -1 : 1))
  delete = async () => this.rows().forEach(x => this.table.drop(x))
  modify = async (patch: Row) => this.rows().forEach(x => this.table.set({ ...x, ...patch }))
}

class Shelf {
  constructor(private name: string, private path: string[], private counts: boolean) {}
  private keyOf = (x: Row) => JSON.stringify(this.path.length > 1 ? this.path.map(p => x[p]) : x[this.path[0]])
  rows = () => {
    const r = all<Row>(this.name)
    return this.counts ? r.sort((a, b) => (a.id as number) - (b.id as number)) : r
  }
  set = (x: Row) => write(this.name, this.keyOf(x), x)
  drop = (x: Row) => write(this.name, this.keyOf(x), undefined)
  get = async (key: unknown) => tableRows(this.name).get(JSON.stringify(key))
  put = async (x: Row) => this.set(x)
  add = async (x: Row) => {
    // Never the number of an entry that was there before: the sync tells old changes from new ones by it.
    const id = Math.max(Number(tableRows('counters').get(this.name) ?? 0), ...this.rows().map(r => r.id as number)) + 1
    write('counters', this.name, id)
    this.set({ ...x, id })
    return id
  }
  delete = async (key: unknown) => write(this.name, JSON.stringify(key), undefined)
  toArray = async () => this.rows()
  filter = (test: (x: Row) => boolean) => new Found(this, test)
  where = (by: string | Row) =>
    typeof by === 'string'
      ? { equals: (v: unknown) => new Found(this, x => x[by] === v), anyOf: (...v: unknown[]) => new Found(this, x => v.includes(x[by])) }
      : new Found(this, x => Object.entries(by).every(([k, v]) => x[k] === v))
}

export default class Dexie {
  private queue: Promise<unknown> = Promise.resolve()
  version() {
    return {
      stores: (tables: Record<string, string>) => {
        for (const [name, keys] of Object.entries(tables)) {
          const first = keys.split(',')[0].trim()
          ;(this as unknown as Record<string, Shelf>)[name] = new Shelf(name, first.replace(/^\+\+|[[\]]/g, '').split('+'), first.startsWith('++'))
        }
      },
    }
  }
  /** One at a time, and all of it or nothing. */
  transaction(...args: unknown[]): Promise<unknown> {
    const run = async () => {
      const was = (undo = new Map())
      try {
        const out = await (args.at(-1) as () => Promise<unknown>)()
        undo = null
        save([...was.values()].map(([t, k]) => [t, k]))
        return out
      } catch (e) {
        undo = null
        for (const [t, k, before] of was.values()) if (before === undefined) tableRows(t).delete(k)
          else tableRows(t).set(k, before)
        throw e
      }
    }
    const done = this.queue.then(run)
    this.queue = done.catch(() => undefined)
    return done
  }
}
export type Table<T = unknown, K = unknown> = { _: [T, K] }
/** The watch redraws from onChange instead. */
export const liveQuery = () => ({ subscribe: () => ({ unsubscribe: () => undefined }) })

const rows = () => tableRows('local')
;(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => (rows().get(k) as string) ?? null,
  setItem: (k: string, v: string) => write('local', k, String(v)),
  removeItem: (k: string) => write('local', k, undefined),
}
