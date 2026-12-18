// Phase 9 browser test: a student asks, the coach approves / pauses / reactivates.
const { chromium } = require("playwright");
const { reset, BASE, API, ANON, sql, check, signUp, login, finish } = require("./lib.cjs");
(async () => {
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  await signUp("bob@example.com", "Bob Lee");
  sql(`insert into coach_codes (coach_id, code) values ('${coach.id}', 'QBAL22')`);
  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); await login(p, email); return p; };
  const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");

  // 1. Alice asks to join
  const a = await mk("alice@example.com");
  await a.goto(BASE + "/coaching");
  await a.waitForSelector("input[placeholder=ABC123]");
  await a.fill("input[placeholder=ABC123]", "QBAL22");
  await a.click("text=Ask to join this coach");
  await a.waitForSelector("text=Request sent to Coach Iqbal");
  check("student sees that nothing is shared yet", (await text(a)).includes("Nothing is shared until they approve it"));
  check("student sees the waiting state", (await text(a)).includes("Waiting for your coach to approve"));
  check("link stored as pending", sql(`select status from coach_links where student_id='${alice.id}'`) === "pending");

  // 2. Coach sees only a name
  const c = await mk("coach@example.com");
  await c.goto(BASE + "/coaching");
  await c.waitForSelector("text=Requests to join (1)");
  check("coach sees the request with the name", (await text(c)).includes("Alice Tan"));
  const prof = await fetch(`${API}/rest/v1/profiles?id=eq.${alice.id}&select=id`, { headers: { apikey: ANON, Authorization: "Bearer " + (await c.evaluate(() => Object.values(localStorage).map((v) => { try { return JSON.parse(v).access_token; } catch { return null; } }).find(Boolean))) } }).then((r) => r.json());
  check("coach cannot read the pending student's profile through the API", Array.isArray(prof) && prof.length === 0, JSON.stringify(prof));
  check("pending student is not in My students", (await c.locator("a[href*='/coaching/students/']").count()) === 0);
  await c.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/ng-requests.png" : "/dev/null" });

  // 3. Approve
  await c.click("button:has-text('Approve')");
  await c.waitForSelector("text=Requests to join", { state: "detached" });
  check("approved in the database", sql(`select status from coach_links where student_id='${alice.id}'`) === "approved");
  await c.waitForSelector("a:has-text('Alice Tan')");
  check("approved student appears in My students", (await c.locator("a[href*='/coaching/students/']:has-text('Alice Tan')").count()) >= 1);
  await a.goto(BASE + "/coaching");
  await a.waitForSelector("text=Sharing since");
  check("student now sees sharing", !(await text(a)).includes("Waiting for your coach"));

  // 4. Pause from the student page
  await c.goto(BASE + `/coaching/students/${alice.id}`);   // Pause sits beside Remove, at the bottom of the Overview tab
  await c.waitForSelector("button:has-text('Pause Alice Tan')");
  c.once("dialog", (d) => d.accept());
  await c.click("button:has-text('Pause Alice Tan')");
  await c.waitForSelector("text=Paused (1)");
  check("paused in the database", sql(`select status from coach_links where student_id='${alice.id}'`) === "suspended");
  check("paused student leaves My students", !(await c.locator("a:has-text('Alice Tan')").count()));
  await a.goto(BASE + "/coaching");
  await a.waitForSelector("text=Paused by your coach");
  check("student sees paused", !(await text(a)).includes("Sharing since"));
  await a.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/ng-student-paused.png" : "/dev/null" });

  // 5. Reactivate
  await c.click("button:has-text('Reactivate')");
  await c.waitForSelector("a:has-text('Alice Tan')");
  check("reactivated student is back", sql(`select status from coach_links where student_id='${alice.id}'`) === "approved");

  // 6. A second request is declined (deleted) by the coach
  const bob = await mk("bob@example.com");
  await bob.goto(BASE + "/coaching");
  await bob.waitForSelector("input[placeholder=ABC123]");
  await bob.fill("input[placeholder=ABC123]", "QBAL22");
  await bob.click("text=Ask to join this coach");
  await bob.waitForSelector("text=Request sent");
  await c.click("button:has-text('Refresh')");
  await c.waitForSelector("text=Requests to join (1)");
  c.once("dialog", (d) => d.accept());
  await c.click("button:has-text('Decline')");
  await c.waitForSelector("text=Requests to join", { state: "detached" });
  check("declined request is gone", sql(`select count(*) from coach_links where status='pending'`) === "0");
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
