/* Sends the planner's reminders to phones (supabase_push.sql). Deployed as "planner-push" with verify_jwt off:
   The same file runs as "portal-push" for the coach portal (portal/supabase/push.sql), with its own phones, queue and key.
   GET gives the public notification key, which a phone needs to sign up. POST sends what is due now and nothing else, so it does not matter who calls it.
   Web Push (RFC 8291 encryption, RFC 8292 signature) with the built-in crypto only. */
type Env = (n: string) => string | undefined;
type B = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const un64 = (s: string): B => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const cat = (...p: Uint8Array[]): B => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const hmac = async (key: B, data: B): Promise<B> => new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), data));
const EC = { name: "ECDH", namedCurve: "P-256" }, DSA = { name: "ECDSA", namedCurve: "P-256" };

export async function encrypt(text: string, p256dh: string, auth: string, salt: B = crypto.getRandomValues(new Uint8Array(16)), pair?: CryptoKeyPair): Promise<B> {
  const ua = un64(p256dh), as = pair || (await crypto.subtle.generateKey(EC, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", ua, EC, false, []) }, as.privateKey, 256));
  const ikm = await hmac(await hmac(un64(auth), shared), cat(enc.encode("WebPush: info\0"), ua, pub, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode("Content-Encoding: aes128gcm\0\x01")))).slice(0, 16), iv = (await hmac(prk, cat(enc.encode("Content-Encoding: nonce\0\x01")))).slice(0, 12);
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]), cat(enc.encode(text), new Uint8Array([2])));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, new Uint8Array(body));
}
export async function sign(endpoint: string, key: { public: string; private: JsonWebKey }, sub = "https://planner.nusagolf.com/"): Promise<string> {
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const t = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub });
  const k = await crypto.subtle.importKey("jwk", { ...key.private, key_ops: ["sign"] }, DSA, false, ["sign"]);
  return `vapid t=${t}.${b64(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(t))))}, k=${key.public}`;
}

export async function handle(req: Request, env: Env, call: typeof fetch = fetch): Promise<Response> {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type" };
  const say = (o: unknown, status = 200) => Response.json(o, { status, headers: { ...cors, "cache-control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const portal = /\/portal-push\/?$/.test(new URL(req.url).pathname);
  const secret = env("SUPABASE_SERVICE_ROLE_KEY") || "";
  const rpc = async (n: string, b: unknown = {}) => {
    const r = await call(env("SUPABASE_URL") + "/rest/v1/rpc/" + (portal ? "portal" : "planner") + "_push_" + n, { method: "POST", headers: { apikey: secret, authorization: "Bearer " + secret, "content-type": "application/json" }, body: JSON.stringify(b) });
    if (!r.ok) throw new Error(n + " " + r.status);
    return r.status === 204 ? null : r.json();
  };
  try {
    let key = await rpc("key");
    if (!key) {
      const p = (await crypto.subtle.generateKey(DSA, true, ["sign", "verify"])) as CryptoKeyPair;
      key = await rpc("key", { p_public: b64(new Uint8Array(await crypto.subtle.exportKey("raw", p.publicKey))), p_private: await crypto.subtle.exportKey("jwk", p.privateKey) });
    }
    if (req.method === "GET") return say({ key: key.public });
    if (req.method !== "POST") return say({ error: "POST or GET" }, 405);
    const due = await rpc("take"), gone: string[] = [], again: unknown[] = [];
    let sent = 0;
    // deno-lint-ignore no-explicit-any
    const one = async (x: any) => {
      let s = 0;
      try {
        const r = await call(x.endpoint, {
          method: "POST", signal: AbortSignal.timeout(10000), redirect: "manual",
          /* what is due today and a lesson request may arrive hours late; a prayer or a meeting may not */
          headers: { authorization: await sign(x.endpoint, key, portal ? "https://miygolf.github.io/" : undefined), ttl: portal || x.k.startsWith("d|") ? "28800" : "1800", urgency: "high", "content-encoding": "aes128gcm", "content-type": "application/octet-stream" },
          body: await encrypt(JSON.stringify({ k: x.k, title: x.title, body: x.body, go: x.go }), x.p256dh, x.auth),
        });
        s = r.status; await r.body?.cancel();
      } catch { /* the push service cannot be reached: again in a minute */ }
      if (s >= 200 && s < 300) sent++;
      else if (s === 404 || s === 410) gone.push(x.d);
      else if (!s || s === 429 || s >= 500) again.push({ d: x.d, k: x.k, at: x.at, title: x.title, body: x.body, go: x.go, tries: x.tries });
      else console.warn("push refused", s, new URL(x.endpoint).host);
    };
    for (let i = 0; i < due.length; i += 50) await Promise.all(due.slice(i, i + 50).map(one));
    if (gone.length || again.length) await rpc("done", { p_gone: gone, p_again: again });
    return say({ due: due.length, sent });
  } catch (e) { console.error(String(e)); return say({ error: "Not available" }, 502); }
}
// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
if (D) D.serve((r: Request) => handle(r, (n) => D.env.get(n)));
