// The Wear OS app's brain and a phone on one account, against the real database: the same promises as watch.e2e.cjs,
// plus what a watch goes through: no internet for a while, both devices on one hole, two-step sign-in, signing out.
const { chromium } = require("playwright");
const { createHmac } = require("crypto");
const { reset, API, ANON, BASE, PW, sql, check, signUp, login, finish } = require("./lib.cjs");
const ID = "eeeeeeee-0000-4000-8000-0000000000bb";
const hole = (n) => ({ number: n, par: 4, strokes: null, putts: null, fairway: null, gir: null, shots: [] });
const totp = (secret) => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=/g, "")].map((c) => abc.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(t).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};
const post = async (path, token, body = {}) => (await fetch(`${API}/auth/v1/${path}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();

(async () => {
  const { buildBrain } = await import("../../scripts/build-wear.mjs");
  const { Watch } = await import("../wear-host.mjs");
  const FILE = require("path").join(__dirname, "../.gen/wear-e2e/brain.js");
  await buildBrain(FILE, API, ANON);
  const net = async (d) => { const r = await fetch(d.url, { method: d.method, headers: d.headers, body: d.body ?? undefined, signal: AbortSignal.timeout(15000) }); return { status: r.status, body: await r.text() }; };
  reset();
  const me = await signUp("wear@example.com", "Alice Tan");
  const now = new Date().toISOString();
  const r = { id: ID, courseName: "Wrist Hills", courseId: null, holesCount: 9, playedAt: now, status: "in_progress", holes: Array.from({ length: 9 }, (_, i) => hole(i + 1)), updatedAt: now };
  sql(`insert into rounds (id, user_id, data, played_at, status, updated_at) values ('${ID}', '${me.id}', '${JSON.stringify(r)}', '${now}', 'in_progress', '${now}')`);
  const cloud = () => JSON.parse(sql(`select data from rounds where id='${ID}'`));
  const card = () => cloud().holes.map((h) => h.strokes ?? ".").join("");
  const b = await chromium.launch();
  try {
    const phone = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" })).newPage();
    phone.setDefaultTimeout(15000);
    let w = new Watch(FILE, { net });
    w.event("visible", { on: true });
    await w.tap("Sign in");
    await w.tap("Sign in", { email: me.email, password: "wrong-password" });
    check("a wrong password is said", await w.until(() => w.items.some((i) => i.k === "warn" && /Invalid login/.test(i.t))));
    await w.tap("Sign in", { email: ` ${me.email} `, password: PW });
    check("signed in", await w.until(() => w.says("Signed in")));
    await w.tap("Continue");
    check("the phone's round comes to the watch", await w.until(() => w.pill("Wrist Hills")));

    await login(phone, me.email);
    await w.tap("Wrist Hills");
    await w.act("score 1");
    await w.act("step 1");
    await phone.goto(`${BASE}/rounds/${ID}/play?hole=2`);
    await phone.getByRole("button", { name: /^Score 5,/ }).click();
    check("scores from both reach the account by themselves", await w.until(() => card() === "45......."), card());
    w.event("visible", { on: true });
    await w.act("menu");
    check("the watch shows the phone's score and that nothing is waiting", await w.until(() => w.says("Thru 2 · 9 (+1)") && w.says("Your phone has everything.")), JSON.stringify(w.items.slice(0, 2)));

    // Three holes without internet, the app closed and opened in between.
    w.online = false;
    for (const n of [3, 4]) { await w.act(`score ${n}`); await w.act("step 1"); }
    w = w.reopen(FILE);
    w.online = false;
    await w.act("score 5"); await w.act("step 1"); await w.act("menu");
    check("without internet it says the scores are sent later", w.says("No internet. It is sent to your phone later."));
    check("and nothing was sent", card() === "45.......", card());
    w.online = true;
    w.event("visible", { on: true });
    check("back online everything arrives", await w.until(() => card() === "45444...."), card());

    // Both write hole 6 without seeing each other: one shows, the other is kept as a question on the phone.
    await phone.goto(`${BASE}/rounds/${ID}/play?hole=6`);
    await phone.getByRole("button", { name: /^Score 5,/ }).waitFor();
    await phone.context().setOffline(true);
    await phone.getByRole("button", { name: /^Score 5,/ }).click();
    await w.act("score 6"); await w.act("step 1"); await w.act("step 1"); await w.act("step 1");
    await w.until(() => cloud().holes[5].strokes === 6);
    await phone.context().setOffline(false);
    const clash = await w.until(() => (cloud().clash ?? []).some((c) => c.hole === 5));
    const [a, z] = [cloud().holes[5].strokes, cloud().clash?.[0]?.card?.strokes];
    check("two different scores on one hole: neither is lost", clash && [a, z].sort().join() === "5,6", `${a} ${z}`);

    // An answer that never came back must not put the change in twice or lose it.
    let cut = true;
    w.net = async (d) => { const x = await net(d); if (cut && d.method === "PATCH") { cut = false; return { error: "cut" }; } return x; };
    await w.act("score 7"); await w.act("step 1");
    w.event("visible", { on: true });
    check("a lost answer is sorted out by itself", await w.until(() => cloud().holes[6].strokes === 4 && !cut) && await w.until(() => { w.event("visible", { on: true }); return !w.store.size || ![...w.store.values()].some((x) => x[0] === "outbox"); }));
    w.net = net;

    // The key of an hour ago is refused: a new one is fetched without a word.
    const s = [...w.store.values()].find((x) => x[0] === "local" && x[1] === "ngshot.session");
    const old = JSON.parse(JSON.parse(s[2]));
    s[2] = JSON.stringify(JSON.stringify({ ...old, access_token: "x.y.z", until: Date.now() + 3600e3 }));
    w = w.reopen(FILE);
    await w.act("score 8"); await w.act("step 1");
    w.event("visible", { on: true });
    check("an expired key is renewed by itself", await w.until(() => cloud().holes[7].strokes === 4), card());

    await w.act("finish");
    await w.tap("Finish anyway");
    check("finishing on the watch finishes it for the phone", await w.until(() => sql(`select status from rounds where id='${ID}'`) === "complete"));
    await phone.goto(`${BASE}/scorecard`);
    await phone.reload();
    await phone.locator(`a[href$="/rounds/${ID}"]`).first().waitFor();
    check("the phone lists it as a finished round", true);

    await w.until(() => w.says("Your phone has everything."));
    await w.tap("Done"); await w.tap("Sign out"); await w.tap("Sign out");
    check("signing out leaves nothing on the watch", (await w.until(() => w.pill("Sign in"))) && ![...w.store.values()].some((x) => ["rounds", "courses", "outbox", "base", "profile"].includes(x[0]) || /wear@example/.test(x[2])), JSON.stringify([...w.store.keys()]));

    // Two-step sign-in, as set up in Nusa Planner.
    const two = await signUp("wear2@example.com", "Bob Lim");
    const f = await post("factors", two.token, { factor_type: "totp", friendly_name: "x" });
    const c = await post(`factors/${f.id}/challenge`, two.token);
    await post(`factors/${f.id}/verify`, two.token, { challenge_id: c.id, code: totp(f.totp.secret) });
    await w.tap("Sign in");
    await w.tap("Sign in", { email: two.email, password: PW });
    check("an account with two-step is asked for the code", await w.until(() => w.says("Your code")), JSON.stringify(w.items));
    await w.tap("Continue", { code: "000000" });
    check("a wrong code is said", await w.until(() => w.says(/That code is not right/)), JSON.stringify(w.items));
    await w.tap("Continue", { code: totp(f.totp.secret) });
    check("the right code signs in", await w.until(() => w.says("Signed in")), JSON.stringify(w.items));
  } catch (e) {
    check("wear and phone", false, String(e.stack).split("\n").slice(0, 4).join(" "));
  }
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
