import { http } from './host'

/** The part of supabase-js that lib/sync.ts uses, plus signing in. Stands in for lib/supabase.ts on the watch. */
declare const __SUPABASE_URL__: string
declare const __SUPABASE_KEY__: string

interface User { id: string; email?: string; factors?: { id: string; factor_type: string; status: string }[] }
interface Session { access_token: string; refresh_token: string; until: number; user: User }
interface Failure { message: string; code: string }

const SESSION = 'ngshot.session'
const ACCOUNT = 'ngshot.account'
export const session = (): Session | null => JSON.parse(localStorage.getItem(SESSION) ?? 'null') as Session | null
/** The server ended this watch's sign-in: the email to sign in with again. */
export const ended = () => (session() ? null : localStorage.getItem(ACCOUNT))

function keep(t: { access_token: string; refresh_token: string; expires_in: number; user: User }) {
  localStorage.setItem(SESSION, JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, until: Date.now() + t.expires_in * 1000, user: t.user }))
  if (t.user.email) localStorage.setItem(ACCOUNT, t.user.email)
}

/** The number after "aal" in the token: 2 once the code was given. The engine has no atob. */
function level(token: string) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let bits = 0
  let have = 0
  let out = ''
  for (const c of token.split('.')[1] ?? '') {
    bits = ((bits << 6) | Math.max(0, abc.indexOf(c))) & 0xffff
    have += 6
    if (have >= 8) out += String.fromCharCode((bits >> (have -= 8)) & 255)
  }
  return /"aal":"aal(\d)"/.exec(out)?.[1]
}
const twoStep = (u: User) => u.factors?.find(f => f.factor_type === 'totp' && f.status === 'verified')
/** The account has two-step sign-in and this watch has only given the password so far. */
export const needsCode = () => {
  const s = session()
  return !!s && !!twoStep(s.user) && level(s.access_token) === '1'
}

class Refused extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message)
  }
}
async function auth(path: string, body: object, token?: string) {
  const r = await http(`${__SUPABASE_URL__}/auth/v1/${path}`, { method: 'POST', headers: { apikey: __SUPABASE_KEY__, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  const j = (await r.json().catch(() => ({}))) as Record<string, string>
  if (!r.ok) throw new Refused(j.msg ?? j.error_description ?? j.message ?? 'Signing in does not work right now. Please try again.', r.status, j.error_code ?? j.error ?? '')
  return j as never
}

let refreshing: Promise<string | null> | null = null
/** A key that still works, or null when nobody is signed in (any more). */
async function token(fresh = false): Promise<string | null> {
  const s = session()
  if (!s) return null
  if (!fresh && s.until - Date.now() > 60_000) return s.access_token
  refreshing ??= auth('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
    .then(t => {
      // Signed out while it was on its way: stay signed out.
      if (session()?.refresh_token !== s.refresh_token) return null
      keep(t)
      return (t as Session).access_token
    })
    .catch(e => {
      // Only a clear no ends the sign-in. A weak signal or a busy server does not.
      if (!(e instanceof Refused) || e.status >= 500 || e.status === 429) throw e
      if (session()?.refresh_token === s.refresh_token) localStorage.removeItem(SESSION)
      return null
    })
    .finally(() => (refreshing = null))
  return refreshing
}

export const signIn = async (email: string, password: string) => keep(await auth('token?grant_type=password', { email, password }))
export async function giveCode(code: string) {
  const key = await token()
  const factor = key && twoStep(session()!.user)
  if (!factor) throw new Error('Please sign in again.')
  try {
    const c = await auth(`factors/${factor.id}/challenge`, {}, key)
    keep(await auth(`factors/${factor.id}/verify`, { challenge_id: (c as { id: string }).id, code }, key))
  } catch (e) {
    throw e instanceof Refused && e.code === 'mfa_verification_failed' ? new Error('That code is not right. Wait for the next one and type it again.') : e
  }
}
/** This watch only: the phone stays signed in. */
export async function signOut() {
  const s = session()
  localStorage.removeItem(SESSION)
  localStorage.removeItem(ACCOUNT)
  if (s) await auth('logout?scope=local', {}, s.access_token).catch(() => undefined)
}

const v = (x: unknown) => encodeURIComponent(String(x))
class Query implements PromiseLike<{ data: never; error: Failure | null }> {
  private args: string[] = []
  private sort: string[] = []
  private method = 'GET'
  private body?: string
  private prefer = ''
  private one = false
  constructor(private table: string) {}
  select(cols: string) { this.args.push(`select=${cols.replace(/\s/g, '')}`); return this }
  eq(k: string, x: unknown) { this.args.push(`${k}=eq.${v(x)}`); return this }
  gt(k: string, x: unknown) { this.args.push(`${k}=gt.${v(x)}`); return this }
  in(k: string, xs: unknown[]) { this.args.push(`${k}=in.(${xs.map(v).join(',')})`); return this }
  order(k: string) { this.sort.push(`${k}.asc`); return this }
  range(from: number, to: number) { this.args.push(`offset=${from}`, `limit=${to - from + 1}`); return this }
  maybeSingle() { this.one = true; return this }
  private send(method: string, row: unknown, prefer = '') { this.method = method; this.body = JSON.stringify(row); this.prefer = prefer; return this }
  update(row: unknown) { return this.send('PATCH', row) }
  insert(row: unknown) { return this.send('POST', row) }
  upsert(row: unknown) { return this.send('POST', row, 'resolution=merge-duplicates,') }

  private async run(): Promise<{ data: unknown; error: Failure | null }> {
    try {
      const url = `${__SUPABASE_URL__}/rest/v1/${this.table}?${[...this.args, ...(this.sort.length ? [`order=${this.sort.join(',')}`] : [])].join('&')}`
      const go = async (key: string | null) =>
        http(url, { method: this.method, body: this.body, headers: { apikey: __SUPABASE_KEY__, Authorization: `Bearer ${key ?? __SUPABASE_KEY__}`, ...(this.body ? { 'Content-Type': 'application/json', Prefer: `${this.prefer}return=representation` } : {}) } })
      let r = await go(await token())
      if (r.status === 401 && session()) r = await go(await token(true))
      const j = (await r.json().catch(() => null)) as unknown
      // Without a code the answer did not come from the database: it is not known whether the change arrived.
      if (!r.ok) return { data: null, error: { message: (j as Failure)?.message ?? `The cloud answered ${r.status}.`, code: (j as Failure)?.code ?? '' } }
      // A proxy's page with a 200 is not an answer either.
      if (!Array.isArray(j)) return { data: null, error: { message: 'The cloud gave no clear answer.', code: '' } }
      return { data: this.one ? (j[0] ?? null) : j, error: null }
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : String(e), code: '' } }
    }
  }
  then<A, B>(ok?: ((r: { data: never; error: Failure | null }) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return (this.run() as Promise<{ data: never; error: Failure | null }>).then(ok, no)
  }
}

export const supabase = {
  auth: { getUser: async () => ({ data: { user: (await token()) ? session()!.user : null } }) },
  from: (table: string) => new Query(table),
}
export const cloudConfigured = true
