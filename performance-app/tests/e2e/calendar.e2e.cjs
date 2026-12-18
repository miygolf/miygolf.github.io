// Phase 12 browser test: the coach connects a Google Calendar, students are not offered busy times.
// The REAL sync-calendar function code runs here (in this process, against the real test database); only Google is faked.
const { chromium } = require("playwright");
const path = require("path");
const { reset, BASE, API, ANON, sql, check, signUp, login, finish } = require("./lib.cjs");
const SHOT = process.env.SHOT_DIR;
const GOOD = "https://calendar.google.com/calendar/ical/iqbal%40example.com/private-abc123DEF456/basic.ics";

(async () => {
  // --- the function, wired to the test database and a fake Google
  const { genCalendarFn } = await import("../unit/gen-fn.mjs");
  const fn = await import(genCalendarFn());
  const { default: postgres } = await import("postgres");
  const { createClient } = await import("@supabase/supabase-js");
  const db = postgres({ host: "127.0.0.1", port: 55440, username: "postgres", database: "postgres", prepare: false, max: 2 });
  const auth = createClient(API, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  let events = []; // [startMs, endMs]
  let fetched = 0;
  const feed = () => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + events.map(([s, e], i) => {
    const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    return `BEGIN:VEVENT\r\nUID:e${i}\r\nDTSTART:${z(s)}\r\nDTEND:${z(e)}\r\nSUMMARY:Private thing ${i}\r\nEND:VEVENT\r\n`;
  }).join("") + "END:VCALENDAR\r\n";
  const deps = {
    sql: db,
    getUserId: async (t) => { const { data, error } = await auth.auth.getUser(t); return error ? null : data.user?.id ?? null; },
    fetchIcs: async () => { fetched++; return feed(); },
    now: () => new Date(),
  };
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
  const hook = (ctx) => ctx.route("**/functions/v1/sync-calendar", async (route) => {
    const rq = route.request();
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const res = await fn.handle(new Request(rq.url(), { method: rq.method(), headers: rq.headers(), body: rq.postData() ?? undefined }), deps);
    const body = await res.text();
    await route.fulfill({ status: res.status, headers: { ...CORS, "content-type": "application/json" }, body });
  });

  // --- people and a window two days from now (09:00-12:00)
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  sql(`insert into coach_codes (coach_id, code) values ('${coach.id}', 'QBAL22'); insert into coach_links (coach_id, student_id, status) values ('${coach.id}','${alice.id}','approved')`);
  const kl = new Date(Date.now() + 8 * 3600e3);
  const klMs = (days, h, m = 0) => Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth(), kl.getUTCDate() + days, h - 8, m); // a Kuala Lumpur wall time as UTC ms
  const wd = new Date(klMs(2, 12)).getUTCDay(); // weekday of "day +2" in KL (noon KL is the same date in UTC)
  sql(`insert into booking_settings (coach_id) values ('${coach.id}'); insert into coach_availability (coach_id, weekday, start_time, end_time, location) values ('${coach.id}', ${wd}, '09:00', '12:00', 'Range A')`);
  const dayLabel = new Date(klMs(2, 12)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "Asia/Kuala_Lumpur" });

  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kuala_Lumpur", locale: "en-US" }); await hook(c); const p = await c.newPage(); p.on("dialog", (d) => d.accept()); await login(p, email); return p; };
  const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  const times = async (p) => (await p.locator("button").allInnerTexts()).filter((t) => /^\d{1,2}:\d{2} [AP]M$/.test(t.trim())).map((t) => t.trim());

  // 1. Before connecting: all three times are offered
  const a = await mk("alice@example.com");
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("button:has-text('9:00 AM')");
  check("student sees 3 times before any calendar is connected", (await times(a)).join() === "9:00 AM,10:00 AM,11:00 AM", (await times(a)).join());
  check("a coach without a calendar does not make the page fail", !(await text(a)).includes("not set up"));

  // 2. Coach connects: a wrong address is refused, the right one is read
  const c = await mk("coach@example.com");
  await c.goto(BASE + "/coaching/availability");
  await c.waitForSelector("text=Secret address in iCal format");
  if (SHOT) await c.screenshot({ path: SHOT + "/ng-cal-connect.png", fullPage: true });
  await c.fill("input[type=url]", "https://example.com/calendar/basic.ics");
  await c.click("button:has-text('Connect and read my calendar')");
  await c.waitForSelector("text=not the Google Calendar secret address");
  check("a non-Google address is refused before anything is saved", sql(`select count(*) from coach_calendar`) === "0");
  events = [[klMs(2, 10), klMs(2, 11)]]; // busy 10:00-11:00 two days ahead
  await c.fill("input[type=url]", GOOD);
  await c.click("button:has-text('Connect and read my calendar')");
  await c.waitForSelector("text=Read your calendar: 1 busy time");
  check("the link is saved for the coach", sql(`select ical_url from coach_calendar`) === GOOD);
  check("one busy time is stored (start and end only)", sql(`select count(*) from calendar_busy`) === "1");
  check("the stored busy time is the right hour", sql(`select to_char(starts_at at time zone 'Asia/Kuala_Lumpur','HH24:MI')||'-'||to_char(ends_at at time zone 'Asia/Kuala_Lumpur','HH24:MI') from calendar_busy`) === "10:00-11:00");
  check("nothing from the event title is stored anywhere", sql(`select count(*) from calendar_busy cb, coach_calendar cc where (cb::text || cc::text) like '%Private thing%'`) === "0");
  await c.waitForSelector("text=Connected");
  if (SHOT) await c.screenshot({ path: SHOT + "/ng-cal-connected.png", fullPage: true });

  // 3. The student no longer sees the busy hour, and cannot sneak it through the API either
  const fetchedBefore = fetched;
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("button:has-text('9:00 AM')");
  check("student sees 9:00 and 11:00 but not the busy 10:00", (await times(a)).join() === "9:00 AM,11:00 AM", (await times(a)).join());
  check("opening the page right after did not read Google again (5 minute limit)", fetched === fetchedBefore);
  if (SHOT) await a.screenshot({ path: SHOT + "/ng-cal-student.png" });
  const slot = new Date(klMs(2, 10)).toISOString();
  const r = await fetch(`${API}/rest/v1/rpc/request_booking`, { method: "POST", headers: { apikey: ANON, Authorization: "Bearer " + alice.token, "Content-Type": "application/json" }, body: JSON.stringify({ p_coach: coach.id, p_starts_at: slot, p_location: "Range A", p_note: "" }) });
  check("the database also refuses a request over the busy hour", r.status >= 400 && /not available/.test((await r.json()).message || ""));
  const rd = await fetch(`${API}/rest/v1/calendar_busy?select=*`, { headers: { apikey: ANON, Authorization: "Bearer " + alice.token } });
  check("a student cannot read the busy list", rd.status === 401 || rd.status === 403 || (await rd.text()).replace(/\s/g, "") === "[]" || rd.status >= 400);
  const rl = await fetch(`${API}/rest/v1/coach_calendar?select=*`, { headers: { apikey: ANON, Authorization: "Bearer " + alice.token } });
  check("a student cannot read the coach's calendar link", !(await rl.text()).includes("private-abc123"));

  // 4. A new event appears in Google; the old read is "stale" (10 minutes), so a student opening the page picks it up
  events = [[klMs(2, 10), klMs(2, 11)], [klMs(2, 9), klMs(2, 9, 30)]];
  sql(`update coach_calendar set last_attempt_at = now() - interval '10 minutes'`);
  const f0 = fetched;
  await a.reload();
  await a.waitForSelector("button:has-text('11:00 AM')");
  check("the student's page read the calendar again", fetched === f0 + 1, `fetched ${fetched - f0}`);
  check("the new 9:00 event now hides the 9:00 slot", (await times(a)).join() === "11:00 AM", (await times(a)).join());

  // 5. Alice asks for 11:00; then 11:00 becomes busy in Google; the coach cannot confirm it
  await a.click("button:has-text('11:00 AM')");
  await a.click("button:has-text('Request this time')");
  await a.waitForSelector("text=Request sent for");
  events = [[klMs(2, 9), klMs(2, 9, 30)], [klMs(2, 10), klMs(2, 11)], [klMs(2, 11, 15), klMs(2, 11, 45)]];
  await c.goto(BASE + "/coaching/availability");
  await c.waitForSelector("text=Read it now");
  await c.click("button:has-text('Read it now')");
  await c.waitForSelector("text=Already read a moment ago");
  check("the coach's own button is limited to one read per 20 seconds", true);
  sql(`update coach_calendar set last_attempt_at = now() - interval '1 minute'`);
  await c.click("button:has-text('Read it now')");
  await c.waitForSelector("text=Read your calendar: 3 busy times");
  await c.goto(BASE + "/coaching/bookings");
  await c.waitForSelector("text=Requests (1)");
  await c.click("button:has-text('Confirm')");
  await c.waitForSelector("text=That time now clashes with something in your Google Calendar");
  check("the coach cannot confirm over a busy time", sql(`select status from bookings`) === "requested");
  if (SHOT) await c.screenshot({ path: SHOT + "/ng-cal-clash.png" });
  await c.click("button:has-text('Decline')");
  await c.waitForSelector("text=Declined");
  check("declining still works", sql(`select status from bookings`) === "declined");

  // 6. A failing Google shows the reason and keeps the old times
  const real = deps.fetchIcs;
  deps.fetchIcs = async () => { throw new (class extends Error {})("boom " + GOOD); };
  await c.goto(BASE + "/coaching/availability");
  await c.waitForSelector("text=Read it now");
  sql(`update coach_calendar set last_attempt_at = now() - interval '10 minutes'`);
  await c.click("button:has-text('Read it now')");
  await c.waitForSelector("text=Could not read the calendar");
  check("old busy times are kept when Google fails", sql(`select count(*) from calendar_busy`) === "3");
  check("the secret link is not shown in the page", !(await text(c)).includes("private-abc123"));
  deps.fetchIcs = real;

  // 7. Disconnect: busy times go, all three slots are back
  await c.reload();
  await c.waitForSelector("text=Disconnect");
  await c.click("button:has-text('Disconnect')");
  await c.waitForSelector("text=Disconnected.");
  check("disconnecting removes the busy times", sql(`select count(*) from calendar_busy`) === "0" && sql(`select count(*) from coach_calendar`) === "0");
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("button:has-text('9:00 AM')");
  check("all three slots are offered again", (await times(a)).join() === "9:00 AM,10:00 AM,11:00 AM", (await times(a)).join());

  await b.close();
  await db.end();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
