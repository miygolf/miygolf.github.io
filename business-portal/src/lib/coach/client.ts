import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { COLS, type CoachRow } from "./plan";

/**
 * Talks to the database of the MIY coach portal, signed in as the coach. It only reads: there is no function here that writes.
 * The address and the publishable key are the ones every visitor of the coach portal gets; what may be read is decided by the
 * sign-in (each account sees only its own rows).
 */
const test = (process.env.COACH_PORTAL_URL ?? "").trim(), local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(test) ? test : ""; // tests only: a pretend coach portal on this machine
export const COACH_URL = local || "https://apbtqdqjlilaixybodiv.supabase.co";
const KEY = "sb_publishable_DVmdMyqcQgC6aL-xbwV9yw_xL20yrUg";

export interface Session { access: string; refresh: string; exp: number }
export class CoachError extends Error { constructor(message: string, readonly signedOut = false) { super(message); } }
const OFFLINE = "MIY portal could not be reached. It is tried again by itself.";

async function call(path: string, init: RequestInit): Promise<Response> {
  try { return await fetch(COACH_URL + path, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000), headers: { apikey: KEY, "Content-Type": "application/json", ...init.headers } }); }
  catch { throw new CoachError(OFFLINE); }
}
interface Token { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id?: string; email?: string; factors?: { id: string; factor_type: string; status: string }[] } }
const toSession = (t: Token): Session => ({ access: t.access_token!, refresh: t.refresh_token!, exp: Math.floor(Date.now() / 1000) + (t.expires_in ?? 3600) });

export async function signIn(email: string, password: string): Promise<{ session: Session; user: string; email: string; factor: string }> {
  const r = await call("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) });
  if (r.status === 429) throw new CoachError("Too many attempts. Wait a few minutes and try again.");
  if (r.status >= 500) throw new CoachError(OFFLINE);
  const t = (await r.json().catch(() => ({}))) as Token;
  if (!r.ok || !t.access_token || !t.refresh_token || !t.user?.id) throw new CoachError("Incorrect email or password for MIY portal.");
  const factor = t.user.factors?.find((f) => f.factor_type === "totp" && f.status === "verified")?.id ?? "";
  return { session: toSession(t), user: t.user.id, email: t.user.email ?? email, factor };
}
/** Two-step sign-in: the code of the authenticator app turns the password sign-in into one the portal lets read. */
export async function verifyCode(s: Session, factor: string, code: string): Promise<Session> {
  const post = async (step: string, body: object) => {
    const r = await call(`/auth/v1/factors/${encodeURIComponent(factor)}/${step}`, { method: "POST", headers: { Authorization: `Bearer ${s.access}` }, body: JSON.stringify(body) });
    if (r.status === 429) throw new CoachError("Too many attempts. Wait a few minutes and try again.");
    if (r.status >= 500) throw new CoachError(OFFLINE);
    if (!r.ok) throw new CoachError("That code is not right. Wait for the next one in your authenticator app and try again.");
    return (await r.json()) as Token & { id?: string };
  };
  const t = await post("verify", { challenge_id: (await post("challenge", {})).id, code });
  if (!t.access_token || !t.refresh_token) throw new CoachError(OFFLINE);
  return toSession(t);
}
/** A new pass when the old one is about to end. The old refresh token cannot be used again, so the caller must store the answer. */
export async function refresh(s: Session): Promise<Session> {
  const r = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: s.refresh }) });
  if (r.status === 429 || r.status >= 500) throw new CoachError(OFFLINE);
  const t = (await r.json().catch(() => ({}))) as Token;
  if (!r.ok || !t.access_token || !t.refresh_token) throw new CoachError("The sign-in to MIY portal has ended. Sign in again.", true);
  return toSession(t);
}
/** Ends only this sign-in. The coach's phone stays signed in. */
export async function signOut(s: Session): Promise<void> { await call("/auth/v1/logout?scope=local", { method: "POST", headers: { Authorization: `Bearer ${s.access}` } }).catch(() => {}); }

async function get<T>(s: Session, query: string): Promise<T> {
  const r = await call(`/rest/v1/outsource_records?${query}`, { method: "GET", headers: { Authorization: `Bearer ${s.access}` } });
  if (r.status === 401) throw new CoachError("The sign-in to MIY portal has ended. Sign in again.", true);
  if (r.status === 403) throw new CoachError("MIY portal asks for your two-step code. Sign in again.", true);
  if (!r.ok) throw new CoachError(OFFLINE);
  return (await r.json()) as T;
}
const FILTER = `col=in.(${COLS.join(",")})`;
/** When the newest record was saved; "" = nothing there. */
export async function newest(s: Session): Promise<string> { return (await get<{ srv_at: string }[]>(s, `select=srv_at&${FILTER}&order=srv_at.desc&limit=1`))[0]?.srv_at ?? ""; }
export async function readAll(s: Session): Promise<CoachRow[]> {
  const out: CoachRow[] = [], size = 500;
  for (let at = 0; ; at += size) {
    const part = await get<CoachRow[]>(s, `select=col,id,data,deleted&${FILTER}&order=col,id&limit=${size}&offset=${at}`);
    out.push(...part); if (part.length < size) return out;
    if (out.length > 60000) throw new CoachError("There are more records in MIY portal than this link can read.");
  }
}

// ---- the stored sign-in: useless without the secret key of this portal, which is only on the server
function cipherKey(): Buffer {
  const k = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY; if (!k) throw new Error("no secret key");
  return Buffer.from(hkdfSync("sha256", k, "miy-coach-link", "session", 32));
}
export function seal(s: Session): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", cipherKey(), iv), body = Buffer.concat([c.update(JSON.stringify(s), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
export function unseal(v: string): Session | null {
  try { const [iv, tag, body] = v.split(".").map((x) => Buffer.from(x, "base64url")), d = createDecipheriv("aes-256-gcm", cipherKey(), iv!); d.setAuthTag(tag!); return JSON.parse(Buffer.concat([d.update(body!), d.final()]).toString("utf8")) as Session; } catch { return null; }
}
