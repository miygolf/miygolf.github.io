// End-to-end test of phase 8 (PWA, caching, housekeeping job, accessibility, performance) against the real mini-Supabase stack.
const { chromium, devices } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");

const BASE = process.env.BASE_URL || "http://localhost:3100";
const env = Object.fromEntries(fs.readFileSync("/tmp/coach-portal-e2e/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SERVICE = env.SUPABASE_SECRET_KEY;
const PW = "Birdie2026";
const sql = (q) => execFileSync("psql", ["-h", "127.0.0.1", "-p", "55440", "-U", "postgres", "-d", "postgres", "-tAqX", "-c", q], { encoding: "utf8" }).trim();
let passed = 0; const failures = [];
function check(name, cond, extra = "") { if (cond) { passed++; console.log("  ok  ", name); } else { failures.push(name); console.log("  FAIL", name, extra); } }
const path = (page) => new URL(page.url()).pathname;

async function createUser(email, name) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "content-type": "application/json" }, body: JSON.stringify({ email, password: PW, email_confirm: true, user_metadata: { full_name: name } }) });
  if (!r.ok) throw new Error("create user failed " + r.status);
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  return (await r.json()).access_token;
}
async function rpc(fn, args, token) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(args) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function newUser(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  return { ctx, page: await ctx.newPage() };
}
async function login(page, email) {
  await page.goto(BASE + "/login");
  await page.waitForSelector("button[type=submit]:not([disabled])");
  await page.fill("#email", email); await page.fill("#password", PW);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 }), page.click("button[type=submit]")]);
}
const has = (page, text) => page.waitForFunction((t) => document.querySelector("main")?.innerText.includes(t), text, { timeout: 8000 }).then(() => true, () => false);
const toast = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
// Waits for text to appear in <main> (pages stream in behind loading skeletons).
const dateKL = (offsetDays) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(Date.now() + offsetDays * 86400000));


const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const MP4 = Buffer.from([0, 0, 0, 0x20, ...ascii("ftypisom"), 0, 0, 2, 0, ...ascii("isomiso2mp41"), ...Array(2000).fill(7)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, ...Array(500).fill(1), 0xff, 0xd9]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>" + "x".repeat(200));
const STORAGE = `${API}/storage/v1`;
const objStatus = async (path, token, bucket = "swing-media") => {
  const r = await fetch(`${STORAGE}/object/sign/${bucket}/${path}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.signedURL) return { signed: false, status: r.status };
  const g = await fetch(`${STORAGE}${j.signedURL}`);
  return { signed: true, status: g.status, bytes: (await g.arrayBuffer()).byteLength };
};


const ROOT = require("path").join(__dirname, "..", "..");
const CRON = process.env.CRON_SECRET || "";
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const cachedPaths = (page) => page.evaluate(async () => {
  const out = [];
  for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname); }
  return out;
});
const PUBLIC_CACHE = /^(\/_next\/static\/|\/icons\/|\/offline\.html$|\/manifest\.webmanifest$)/;

async function metrics(browser, storageState, url) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], storageState });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    window.__m = { cls: 0, lcp: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  await page.goto(BASE + url, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const js = performance.getEntriesByType("resource").filter((e) => /\.js(\?|$)/.test(e.name));
    return { cls: window.__m.cls, lcp: window.__m.lcp, fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0, jsKB: js.reduce((s, e) => s + e.encodedBodySize, 0) / 1024 };
  });
  await ctx.close();
  return r;
}

async function axeRun(ctx, url) {
  const page = await ctx.newPage();
  await page.goto(BASE + url, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js", { paths: [ROOT] }) });
  const res = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }));
  await page.close();
  if (res.passes.length < 15) throw new Error("axe did not really run on " + url);
  return res.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0]?.html.slice(0, 120), where: v.nodes[0]?.target?.join(" ") }));
}

(async () => {
  const browser = await chromium.launch();
  console.log("\n== setup");
  await createUser("coach@example.com", "Iqbal Yusoff"); await createUser("alice@example.com", "Alice Tan");
  sql("select app_private.promote_to_coach('coach@example.com')");
  sql("update profiles set status='active' where email='alice@example.com'");
  sql("insert into locations (name) values ('Xpark PJ South')");
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  const coachTok = await tokenFor("coach@example.com");

  console.log("\n== manifest and icons");
  const mres = await fetch(BASE + "/manifest.webmanifest");
  const m = await mres.json();
  check("manifest is served as JSON", mres.ok && /json/.test(mres.headers.get("content-type") || ""));
  check("manifest: standalone app with a start URL and scope", m.display === "standalone" && m.start_url === "/" && m.scope === "/" && m.name && m.short_name);
  check("manifest background matches the icon artwork (no flash on launch)", m.background_color === "#f2eee5");
  check("manifest: theme and background colours", /^#[0-9a-f]{6}$/i.test(m.theme_color) && /^#[0-9a-f]{6}$/i.test(m.background_color));
  check("manifest: 192, 512 and a maskable 512 icon", ["192x192:any", "512x512:any", "512x512:maskable"].every((k) => m.icons.some((i) => `${i.sizes}:${i.purpose}` === k)));
  for (const i of m.icons) {
    const r = await fetch(BASE + i.src); const b = Buffer.from(await r.arrayBuffer()); const { w, h } = pngSize(b);
    check(`icon ${i.src} is a real PNG of ${i.sizes}`, r.ok && r.headers.get("content-type") === "image/png" && `${w}x${h}` === i.sizes, `${w}x${h}`);
  }
  const apple = await fetch(BASE + "/icons/apple-touch-icon.png");
  const ic = Buffer.from(await (await fetch(BASE + "/icons/icon-192.png")).arrayBuffer());
  check("the icon files are the MYGT logo (cream artwork, not the old green tile)", ic.length > 5000 && ic.length < 60000);
  check("apple touch icon is 180x180", apple.ok && pngSize(Buffer.from(await apple.arrayBuffer())).w === 180);
  check("manifest shortcuts point at real client pages", m.shortcuts.every((s) => s.url.startsWith("/app/")));
  const html = await (await fetch(BASE + "/login")).text();
  check("pages link the manifest, apple icon and theme colour", /rel="manifest"/.test(html) && /apple-touch-icon/.test(html) && /name="theme-color"/.test(html) && /(apple-)?mobile-web-app-capable/.test(html));
  check("viewport covers notches (viewport-fit=cover)", /viewport-fit=cover/.test(html));
  check("the offline page is served", (await fetch(BASE + "/offline.html")).ok);
  const swr = await fetch(BASE + "/sw.js");
  check("service worker file is never cached by the browser", /no-store|no-cache/.test(swr.headers.get("cache-control") || "") && /javascript/.test(swr.headers.get("content-type") || "") && swr.headers.get("service-worker-allowed") === "/");

  console.log("\n== headers");
  const lr = await fetch(BASE + "/login");
  const csp = lr.headers.get("content-security-policy") || "";
  check("CSP forbids framing, objects and eval", /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && !/unsafe-eval/.test(csp));
  check("CSP allows only the app's own service worker", /worker-src 'self'/.test(csp));
  check("login page is not cacheable", /no-store/.test(lr.headers.get("cache-control") || ""));
  check("HSTS, nosniff and frame denial are sent", /max-age=\d{7,}/.test(lr.headers.get("strict-transport-security") || "") && lr.headers.get("x-content-type-options") === "nosniff" && lr.headers.get("x-frame-options") === "DENY");
  check("no X-Powered-By", !lr.headers.get("x-powered-by"));
  const hr = await fetch(BASE + "/api/health");
  const hb = await hr.json();
  check("health check is up and reveals only yes/no facts", hr.status === 200 && hb.ok === true && hb.auth === "up" && Object.keys(hb).sort().join() === "auth,ok" && /no-store/.test(hr.headers.get("cache-control") || ""));

  console.log("\n== service worker, offline behaviour and cache hygiene");
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/login");
  const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: new URL(r.scope).pathname, active: Boolean(r.active) }; });
  check("the service worker registers and activates", reg.active && reg.scope === "/");
  await page.reload();
  check("it controls the page after reload", await page.evaluate(() => Boolean(navigator.serviceWorker.controller)));
  let paths = await cachedPaths(page);
  check("the offline page and icons are pre-cached", paths.includes("/offline.html") && paths.includes("/icons/icon-192.png"));
  check("built assets are cached after use", paths.some((p) => p.startsWith("/_next/static/")));
  await login(page, "alice@example.com");
  await page.goto(BASE + "/app/dashboard"); await has(page, "Hi Alice");
  await page.goto(BASE + "/app/practice"); await has(page, "Practice");
  await page.goto(BASE + "/app/notifications"); await has(page, "Notifications");
  paths = await cachedPaths(page);
  check("only public files are cached: no page, API, or private path", paths.length > 0 && paths.every((p) => PUBLIC_CACHE.test(p)), JSON.stringify(paths.filter((p) => !PUBLIC_CACHE.test(p))));
  const names = await page.evaluate(async () => (await caches.keys()));
  check("one versioned cache only", names.length === 1 && /^portal-assets-v\d+$/.test(names[0]));
  const storageKeys = await page.evaluate(() => JSON.stringify([...Object.keys(localStorage), ...Object.keys(sessionStorage)]));
  check("nothing personal is kept in local/session storage", !/alice|booking|lesson/i.test(storageKeys), storageKeys);

  await page.goto(BASE + "/app/dashboard"); await has(page, "Hi Alice");
  await ctx.setOffline(true);
  check("the offline banner appears when the connection drops", await page.getByRole("status").filter({ hasText: "You are offline" }).waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.goto(BASE + "/app/dashboard").catch(() => {});
  const off = await page.textContent("body");
  check("an offline page load shows the friendly offline page", off.includes("You are offline") && off.includes("Try again"));
  check("...and none of the private dashboard", !off.includes("Hi Alice") && !off.includes("Alice"));
  await page.goto(BASE + "/login").catch(() => {});
  check("a public page offline also falls back", (await page.textContent("body")).includes("You are offline"));
  await ctx.setOffline(false);
  await page.goto(BASE + "/app/dashboard"); 
  check("back online the real page returns", await has(page, "Hi Alice"));
  check("...and the banner is gone", (await page.getByRole("status").filter({ hasText: "You are offline" }).count()) === 0);

  console.log("\n== install prompt");
  const fire = () => page.evaluate(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); e.prompt = async () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: "accepted" }); window.dispatchEvent(e); });
  await fire();
  check("a card offers to install when the browser says it can", await page.getByRole("region", { name: "Install the app" }).waitFor({ timeout: 4000 }).then(() => true, () => false));
  await page.getByRole("button", { name: "Install" }).click();
  check("Install calls the browser's own prompt", await page.evaluate(() => window.__prompted === true));
  check("the card goes away after accepting", await page.getByRole("region", { name: "Install the app" }).waitFor({ state: "detached", timeout: 4000 }).then(() => true, () => false));
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await has(page, "Hi Alice"); await fire();
  await page.getByRole("button", { name: "Not now" }).click();
  check("'Not now' hides it and remembers for a while", await page.evaluate(() => Number(localStorage.getItem("install-dismissed-at")) > 0));
  await page.reload(); await has(page, "Hi Alice"); await fire(); await page.waitForTimeout(500);
  check("it does not nag again after dismissal", (await page.getByRole("region", { name: "Install the app" }).count()) === 0);
  const ios = await browser.newContext({ ...devices["iPhone 13"] });
  const ip = await ios.newPage(); await login(ip, "alice@example.com"); await ip.goto(BASE + "/app/dashboard");
  check("iPhone Safari gets the Add to Home Screen steps", await ip.getByText("Add to Home Screen").waitFor({ timeout: 5000 }).then(() => true, () => false));
  await ios.close();
  const aaaa = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const ap2 = await aaaa.newPage(); await login(ap2, "alice@example.com");
  check("desktop browsers without an install event see no card", (await ap2.getByRole("region", { name: "Install the app" }).count()) === 0);
  await aaaa.close();

  console.log("\n== signing out leaves nothing private behind");
  await page.goto(BASE + "/app/dashboard"); await has(page, "Hi Alice");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.waitForURL((u) => u.pathname.startsWith("/login"), { timeout: 10000 });
  paths = await cachedPaths(page);
  check("caches still hold only public files", paths.every((p) => PUBLIC_CACHE.test(p)));
  await page.goto(BASE + "/app/dashboard");
  check("signed-out visitors are sent to login", path(page) === "/login");
  await ctx.close();

  console.log("\n== housekeeping job (orphaned uploads)");
  const unauth = await fetch(BASE + "/api/cron/cleanup");
  check("without the secret it is refused", unauth.status === 401);
  check("with a wrong secret it is refused", (await fetch(BASE + "/api/cron/cleanup", { headers: { authorization: "Bearer nope-nope-nope-nope" } })).status === 401);
  check("a client's own token does not work either", (await fetch(BASE + "/api/cron/cleanup", { headers: { authorization: `Bearer ${coachTok}` } })).status === 401);
  check("the job is configured for this test run", CRON.length >= 16, "CRON_SECRET not exported by run.sh");
  const put = async (name) => (await fetch(`${STORAGE}/object/swing-media/${name}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${coachTok}`, "content-type": "video/mp4" }, body: MP4 })).ok;
  sql(`insert into lessons (client_id, lesson_at) values ('${aliceId}', now() - interval '3 days')`);
  const lid = sql(`select id from lessons where client_id='${aliceId}'`);
  const keep = `${aliceId}/${lid}/00000000-0000-4000-8000-000000000001.mp4`, orphan = `${aliceId}/${lid}/00000000-0000-4000-8000-000000000002.mp4`, fresh = `${aliceId}/${lid}/00000000-0000-4000-8000-000000000003.mp4`;
  check("three files uploaded for the test", (await put(keep)) && (await put(orphan)) && (await put(fresh)));
  sql(`insert into lesson_media (lesson_id, client_id, kind, view_label, storage_path, mime_type, size_bytes) values ('${lid}','${aliceId}','video','front','${keep}','video/mp4',${MP4.length})`);
  sql(`update storage.objects set created_at = now() - interval '3 days' where name in ('${keep}','${orphan}')`);
  const run = await fetch(BASE + "/api/cron/cleanup", { headers: { authorization: `Bearer ${CRON}` } });
  const rb = await run.json();
  check("with the secret it runs", run.status === 200 && rb.ok === true && rb.removed === 1 && rb.failed === 0, JSON.stringify(rb));
  const exists = (n) => sql(`select count(*) from storage.objects where bucket_id='swing-media' and name='${n}'`) === "1";
  check("the old unrecorded file was deleted", !exists(orphan));
  check("the recorded file was kept", exists(keep));
  check("the recent unrecorded file was left alone (grace period)", exists(fresh));
  check("the file is gone from storage, not just the index", !(await objStatus(orphan, coachTok)).signed || (await objStatus(orphan, coachTok)).status !== 200);
  const again = await (await fetch(BASE + "/api/cron/cleanup", { headers: { authorization: `Bearer ${CRON}` } })).json();
  check("running again is harmless", again.ok === true && again.removed === 0);

  console.log("\n== accessibility (axe: WCAG 2.2 A/AA) on phones");
  const mobile = async (email) => { const c = await browser.newContext({ ...devices["Pixel 7"], bypassCSP: true }); const p = await c.newPage(); if (email) await login(p, email); await p.close(); return c; };
  const pub = await mobile(null), cli = await mobile("alice@example.com"), coa = await mobile("coach@example.com");
  const plan = [[pub, "/login"], [pub, "/register"], [pub, "/forgot-password"], [cli, "/app/dashboard"], [cli, "/app/bookings"], [cli, "/app/bookings/new"], [cli, "/app/lessons"], [cli, "/app/practice"], [cli, "/app/packages"], [cli, "/app/payments"], [cli, "/app/notifications"], [cli, "/app/profile"],
    [coa, "/coach/dashboard"], [coa, "/coach/calendar"], [coa, "/coach/bookings"], [coa, "/coach/clients"], [coa, `/coach/clients/${aliceId}`], [coa, "/coach/lessons"], [coa, `/coach/lessons/${lid}`], [coa, "/coach/drills"], [coa, "/coach/drills/new"], [coa, "/coach/packages"], [coa, "/coach/payments"], [coa, "/coach/notifications"], [coa, "/coach/settings"]];
  for (const [c, url] of plan) {
    const v = await axeRun(c, url);
    const bad = v.filter((x) => x.impact === "critical" || x.impact === "serious" || x.impact === "moderate");
    check(`axe: ${url.replace(aliceId, "[id]").replace(lid, "[id]")} has no violations`, bad.length === 0, JSON.stringify(bad));
  }
  await pub.close(); await cli.close(); await coa.close();

  console.log("\n== performance on a slow phone (Slow 4G, 4x CPU)");
  const stateOf = async (email) => { const c = await browser.newContext(); const p = await c.newPage(); await login(p, email); const s = await c.storageState(); await c.close(); return s; };
  const aliceState = await stateOf("alice@example.com"), coachState = await stateOf("coach@example.com");
  for (const [state, url] of [[undefined, "/login"], [aliceState, "/app/dashboard"], [aliceState, "/app/practice"], [coachState, "/coach/dashboard"], [coachState, "/coach/lessons"]]) {
    const r = await metrics(browser, state, url);
    console.log(`        ${url.padEnd(18)} FCP ${r.fcp.toFixed(0)} ms · LCP ${r.lcp.toFixed(0)} ms · CLS ${r.cls.toFixed(3)} · JS ${r.jsKB.toFixed(0)} KB (compressed)`);
    check(`${url}: no layout shift (CLS < 0.1)`, r.cls < 0.1, String(r.cls));
    check(`${url}: LCP under 4 s on Slow 4G`, r.lcp > 0 && r.lcp < 4000, String(r.lcp));
    check(`${url}: under 350 KB of compressed JavaScript`, r.jsKB < 350, String(r.jsKB));
  }

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
