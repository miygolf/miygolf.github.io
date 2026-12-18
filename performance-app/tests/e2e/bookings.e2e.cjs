// Phase 10 browser test: coach opens times, student requests, coach confirms / declines, student cancels.
const { chromium } = require("playwright");
const { reset, BASE, API, ANON, sql, check, signUp, login, finish } = require("./lib.cjs");
const SHOT = process.env.SHOT_DIR;
(async () => {
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  const bob = await signUp("bob@example.com", "Bob Lee");
  sql(`insert into coach_codes (coach_id, code) values ('${coach.id}', 'QBAL22'); insert into coach_links (coach_id, student_id, status) values ('${coach.id}','${alice.id}','approved'),('${coach.id}','${bob.id}','approved')`);
  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kuala_Lumpur", locale: "en-US" }); const p = await c.newPage(); p.on("dialog", (d) => d.accept(d.type() === "prompt" ? (p._answer || "") : undefined)); await login(p, email); return p; };
  const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  const KL = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Kuala_Lumpur" });
  const wd = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(KL(2));

  // 1. Coach opens a window two days from now
  const c = await mk("coach@example.com");
  await c.goto(BASE + "/coaching/availability");
  await c.waitForSelector("text=Weekly windows");
  await c.selectOption("select >> nth=0", String(wd));
  await c.fill("input[type=time] >> nth=0", "09:00");
  await c.fill("input[type=time] >> nth=1", "12:00");
  await c.fill("input[placeholder*='Range']", "Range A");
  await c.click("button:has-text('Add this window')");
  await c.waitForSelector(`text=Added ${KL(2)} 09:00–12:00`);
  check("coach added a weekly window", sql(`select count(*) from coach_availability where coach_id='${coach.id}'`) === "1");
  const dup = await (async () => { await c.fill("input[type=time] >> nth=0", "11:00"); await c.fill("input[type=time] >> nth=1", "13:00"); await c.click("button:has-text('Add this window')"); await c.waitForSelector("text=overlaps"); return true; })();
  check("overlapping window is refused with a clear message", dup);

  // 2. Alice requests 10:00
  const a = await mk("alice@example.com");
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("button:has-text('10:00 AM')");
  check("student sees three times for the day", (await a.locator("button:has-text(' AM')").count()) === 3);
  await a.click("button:has-text('10:00 AM')");
  await a.fill("textarea", "Fix my slice");
  if (SHOT) await a.screenshot({ path: SHOT + "/ng-book.png" });
  await a.click("button:has-text('Request this time')");
  await a.waitForSelector("text=Request sent for");
  await a.waitForSelector("text=Waiting for coach");
  check("request stored", sql(`select status||'|'||location||'|'||student_note from bookings`) === "requested|Range A|Fix my slice");
  check("the requested time is no longer offered", !(await a.locator("button:has-text('10:00 AM')").count()));

  // 3. Bob cannot take the same slot (checked through the API with his own token)
  const taken = sql(`select starts_at from bookings`);
  const r = await fetch(`${API}/rest/v1/rpc/request_booking`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + bob.token, "Content-Type": "application/json" }, body: JSON.stringify({ p_coach: coach.id, p_starts_at: taken, p_location: "Range A", p_note: "" }) });
  const rj = await r.json();
  check("a second student gets a clean refusal for the same slot", r.status >= 400 && /not available|just taken/.test(rj.message || ""), JSON.stringify(rj));

  // 4. Coach confirms
  await c.goto(BASE + "/coaching/bookings");
  await c.waitForSelector("text=Requests (1)");
  check("coach sees the request with name and note", (await text(c)).includes("Alice Tan") && (await text(c)).includes("Fix my slice"));
  if (SHOT) await c.screenshot({ path: SHOT + "/ng-requests2.png" });
  await c.click("button:has-text('Confirm')");
  await c.waitForSelector("text=It is in your lessons");
  check("confirmed in the database", sql(`select status from bookings`) === "confirmed");
  check("a planned lesson was created", sql(`select count(*) from coach_notes where kind='lesson' and status='planned' and lesson_time='10:00' and student_id='${alice.id}'`) === "1");
  await a.reload();
  await a.waitForSelector("text=Confirmed");
  check("student sees Confirmed", true);
  if (SHOT) await a.screenshot({ path: SHOT + "/ng-gcal.png" });
  const href = await a.locator("a:has-text('Add to Google Calendar')").first().getAttribute("href");
  const u = new URL(href || "http://x");
  const [ds, de] = (u.searchParams.get("dates") || "/").split("/");
  const dbSpan = sql(`select to_char(starts_at at time zone 'utc','YYYYMMDD"T"HH24MISS"Z"')||'/'||to_char(ends_at at time zone 'utc','YYYYMMDD"T"HH24MISS"Z"') from bookings`);
  check("student gets an Add to Google Calendar link with the right times", u.host === "calendar.google.com" && u.searchParams.get("action") === "TEMPLATE" && `${ds}/${de}` === dbSpan && /Golf lesson with/.test(u.searchParams.get("text") || "") && (u.searchParams.get("details") || "").includes("ngshot-booking:" + sql(`select id from bookings`)) && u.searchParams.get("location") === "Range A", href);
  await c.goto(BASE + "/coaching/bookings");
  await c.waitForSelector("a:has-text('Add to Google Calendar')");
  const ch = new URL(await c.locator("a:has-text('Add to Google Calendar')").first().getAttribute("href"));
  check("coach gets the link too, titled with the student", /Alice Tan/.test(ch.searchParams.get("text") || ""));

  // 5. Alice cancels (more than 24h ahead: not late)
  await a.click("button:has-text('Cancel')");
  await a.waitForSelector("text=Booking cancelled");
  check("cancelled, not marked late", sql(`select status||'|'||late_cancel from bookings`) === "cancelled|false");
  check("the planned lesson is cancelled too", sql(`select count(*) from coach_notes where status='cancelled'`) === "1");
  await a.waitForSelector("button:has-text('10:00 AM')");
  check("slot is offered again", true);

  // 6. Request again, coach declines with a reason
  await a.click("button:has-text('10:00 AM')");
  await a.click("button:has-text('Request this time')");
  await a.waitForSelector("text=Request sent for");
  c._answer = "Range is closed that morning";
  await c.reload();
  await c.waitForSelector("text=Requests (1)");
  await c.click("button:has-text('Decline')");
  await c.waitForSelector("text=Declined.");
  await a.reload();
  await a.click("summary:has-text('Earlier')");
  await a.waitForSelector("text=Range is closed that morning");
  check("student sees the decline reason", true);
  check("declined in the database", sql(`select count(*) from bookings where status='declined'`) === "1");

  // 7. In-app notice for the student
  await a.goto(BASE + "/");
  await a.waitForTimeout(1500);
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
