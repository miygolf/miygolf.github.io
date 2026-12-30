/**
 * The only door between this code and the watch. Kotlin puts `__host` in place (see Brain.kt), the tests a pretend one.
 * Everything is a kind and a piece of JSON. An answer that takes time comes back as an event with the same id.
 */
declare const __host: (kind: string, json: string) => string | null | undefined

export const tell = (kind: string, data: unknown = null) => void __host(kind, JSON.stringify(data))
export const ask = <T>(kind: string, data: unknown = null): T => JSON.parse(__host(kind, JSON.stringify(data)) ?? 'null') as T

const waiting = new Map<number, (v: never) => void>()
let last = 0
/** Asks for something that takes time: the internet, a position, a moment to pass. */
export const wait = <T>(kind: string, data: object = {}): Promise<T> =>
  new Promise<T>(done => {
    const id = ++last
    waiting.set(id, done as (v: never) => void)
    tell(kind, { ...data, id })
  })
export function answer(id: number, value: unknown) {
  const done = waiting.get(id)
  waiting.delete(id)
  done?.(value as never)
}

// ---------------------------------------------------------------- What a browser has and the watch's engine does not

interface Reply { status?: number; body?: string; error?: string }

export async function http(url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const form = init.body != null && typeof init.body !== 'string'
  const r = await wait<Reply>('fetch', { url, method: init.method ?? 'GET', headers: { ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...init.headers }, body: init.body == null ? null : String(init.body) })
  if (r.error != null || !r.status) throw new Error('No internet. Please try again.')
  const text = r.body ?? ''
  return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => text, json: async () => JSON.parse(text) as unknown }
}

class Params {
  private pairs: [string, string][]
  constructor(init: Record<string, string> = {}) {
    this.pairs = Object.entries(init)
  }
  toString() {
    return this.pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  }
}

const timers = new Set<number>()
let timer = 0
const g = globalThis as unknown as Record<string, unknown>
g.setTimeout = (fn: () => void, ms = 0) => {
  const t = ++timer
  timers.add(t)
  void wait('timer', { ms }).then(() => {
    if (timers.delete(t)) fn()
  })
  return t
}
g.clearTimeout = (t: number | undefined) => void timers.delete(t as number)
g.fetch = http
g.URLSearchParams = Params
g.crypto = { randomUUID: () => ask<string>('uuid') }
g.navigator = {
  get onLine() {
    return ask<boolean>('online')
  },
}
