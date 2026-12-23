// A second account signing in on a phone that already holds another account's data must be told why it cannot sync.
const { chromium } = require("playwright");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
(async () => {
  reset();
  await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  const bob = await signUp("bob@example.com", "Bob Lee");
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  const p = await ctx.newPage();
  const body = async () => (await p.locator("body").innerText()).replace(/\s+/g, " ");

  await login(p, "coach@example.com");
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=Everything is up to date");
  check("the first account syncs", true);

  await p.click("button:has-text('Sign out')");
  await p.waitForSelector("input[type=email]");
  await login(p, "alice@example.com"); // same phone, different person, data not erased
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=still holds another account");
  check("pressing Sync now shows why it cannot sync", true);
  await p.reload();
  await p.waitForSelector("text=Data synchronisation");
  await p.waitForSelector("text=still holds another account");
  check("the reason is still shown after reopening the page", true);

  p.on("dialog", (d) => d.accept());
  await p.click("button:has-text('Erase all data on this device')");
  await p.waitForSelector("input[type=email]");
  await login(p, "alice@example.com");
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=Everything is up to date");
  check("after erasing the phone, the second account syncs", !(await body(p)).includes("holds another account"));

  // A round the server refuses must never disappear from the phone, unless it really is someone else's.
  const ID = "cccccccc-0000-4000-8000-000000000001", BOBS = "cccccccc-0000-4000-8000-000000000002";
  const data = (id) => ({ id, courseName: "Refused Course", courseId: null, holesCount: 9, playedAt: "2026-12-01T01:00:00.000Z", status: "complete", updatedAt: "2026-12-01T03:00:00.000Z", holes: Array.from({ length: 9 }, (_, i) => ({ number: i + 1, par: 4, strokes: 5, putts: 2, fairway: null, gir: null })) });
  const queue = (r) => p.evaluate(async (r) => {
    const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); });
    const t = d.transaction(["rounds", "outbox"], "readwrite");
    t.objectStore("rounds").put(r); t.objectStore("outbox").add({ table: "rounds", op: "upsert", key: r.id, createdAt: r.updatedAt, attempts: 0 });
    await new Promise((s) => (t.oncomplete = s)); d.close();
  }, r);
  const local = () => p.evaluate(async () => {
    const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); });
    const r = await new Promise((s) => { const q = d.transaction("rounds").objectStore("rounds").getAllKeys(); q.onsuccess = () => s(q.result); }); d.close(); return r;
  });
  const syncNow = async () => { await p.click("button:has-text('Sync now')"); await p.waitForTimeout(1500); };
  let refuse = true;
  await p.route("**/rest/v1/rounds*", (r) => refuse && r.request().method() === "POST" ? r.fulfill({ status: 403, json: { code: "42501", message: 'new row violates row-level security policy for table "rounds"' } }) : r.continue());
  await queue(data(ID));
  await syncNow();
  check("a refused round stays on the phone", (await local()).includes(ID));
  refuse = false;
  await syncNow();
  check("and is sent at the next sync", sql(`select user_id from rounds where id='${ID}'`) === alice.id);
  sql(`insert into rounds (id, user_id, data, played_at, status, updated_at) values ('${BOBS}', '${bob.id}', '${JSON.stringify(data(BOBS))}', now(), 'complete', now()); insert into coach_codes (coach_id, code) values ('${alice.id}', 'QBAL77'); insert into coach_links (coach_id, student_id) values ('${alice.id}','${bob.id}'); update coach_links set status='approved' where coach_id='${alice.id}'`);
  await queue(data(BOBS));
  await syncNow();
  check("a student's round on the coach's phone is dropped, and stays the student's", !(await local()).includes(BOBS) && sql(`select user_id from rounds where id='${BOBS}'`) === bob.id);
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
