// The app must not break while the database is still on 001-006 (before the owner runs the new SQL).
const { chromium } = require("playwright");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
(async () => {
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  sql(`insert into coach_codes (coach_id, code) values ('${coach.id}', 'QBAL22'); insert into coach_links (coach_id, student_id) values ('${coach.id}','${alice.id}')`);
  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); await login(p, email); return p; };
  const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  const c = await mk("coach@example.com");
  await c.goto(BASE + "/coaching");
  await c.waitForSelector("a:has-text('Alice Tan')");
  check("coach still sees the linked student on the old database", true);
  check("no approval list on the old database", !(await text(c)).includes("Requests to join"));
  const a = await mk("alice@example.com");
  await a.goto(BASE + "/coaching");
  await a.waitForSelector("text=Sharing since");
  check("student still sees sharing on the old database", true);
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("text=run setup_all.sql");
  check("bookings say clearly what to run", true);
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
