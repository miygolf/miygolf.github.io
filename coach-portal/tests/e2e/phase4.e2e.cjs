// End-to-end test of phase 4 (booking, availability, calendar, settings) against the real mini-Supabase stack.
const { chromium } = require("playwright");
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
const toast = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
// Waits for text to appear in <main> (pages stream in behind loading skeletons).
const has = (page, text) => page.waitForFunction((t) => document.querySelector("main")?.innerText.includes(t), text, { timeout: 8000 }).then(() => true, () => false);
const dateKL = (offsetDays) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(Date.now() + offsetDays * 86400000));

(async () => {
  const browser = await chromium.launch();
  console.log("\n== setup");
  await createUser("coach@example.com", "Iqbal Yusoff"); await createUser("alice@example.com", "Alice Tan"); await createUser("bob@example.com", "Bob Lim");
  sql("select app_private.promote_to_coach('coach@example.com')");
  sql("update profiles set status='active' where email in ('alice@example.com','bob@example.com')");
  const coachU = await newUser(browser), aliceU = await newUser(browser), bobU = await newUser(browser);
  await login(coachU.page, "coach@example.com"); await login(aliceU.page, "alice@example.com"); await login(bobU.page, "bob@example.com");
  check("all three signed in", path(coachU.page) === "/coach/dashboard" && path(aliceU.page) === "/app/dashboard" && path(bobU.page) === "/app/dashboard");

  console.log("\n== coach is empty-state honest before setup");
  await aliceU.page.goto(BASE + "/app/bookings/new");
  check("client sees 'not open yet' with nothing configured", (await aliceU.page.textContent("main")).includes("not open yet"));
  await coachU.page.goto(BASE + "/coach/calendar");
  check("calendar renders an empty week", (await coachU.page.textContent("main")).includes("Free"));

  console.log("\n== settings: locations, lesson types, rules, availability");
  const cp = coachU.page;
  await cp.goto(BASE + "/coach/settings");
  await cp.waitForSelector("button:has-text('Add location'):not([disabled])");
  await cp.click("button:has-text('Add location')");
  await cp.fill("#loc-name-new", "Xpark PJ South");
  await cp.click("form:has(#loc-name-new) button[type=submit]");
  await cp.waitForFunction(() => document.body.innerText.includes("Xpark PJ South") && !document.querySelector("#loc-name-new"));
  check("location saved", sql("select count(*) from locations where name='Xpark PJ South'") === "1");
  await cp.click("button:has-text('Add location')");
  await cp.fill("#loc-name-new", "xpark pj south");
  await cp.click("form:has(#loc-name-new) button[type=submit]");
  check("duplicate location name refused (case-insensitive)", await toast(cp, "Already in use"));
  await cp.click("form:has(#loc-name-new) button:has-text('Cancel')");

  await cp.click("button:has-text('Add lesson type')");
  await cp.fill("#lt-name-new", "Private lesson"); await cp.fill("#lt-price-new", "250.5x");
  await cp.click("form:has(#lt-name-new) button[type=submit]");
  check("bad price shows an inline error", await toast(cp, "Enter an amount"));
  await cp.fill("#lt-price-new", "250");
  await cp.click("form:has(#lt-name-new) button[type=submit]");
  await cp.waitForFunction(() => document.body.innerText.includes("RM 250.00"));
  check("lesson type saved with price in sen", sql("select price_sen||':'||duration_minutes from lesson_types where name='Private lesson'") === "25000:60");

  // rules: buffer 30 stays; set notice 12
  await cp.fill("#bufferMinutes", "30");
  await cp.click("button:has-text('Save rules')");
  check("booking rules saved", await toast(cp, "Booking rules saved"));
  check("buffer stored", sql("select buffer_minutes||':'||min_advance_hours from coach_settings") === "30:12");
  await cp.fill("#bufferMinutes", "-5");
  await cp.click("button:has-text('Save rules')");
  check("negative buffer refused", await toast(cp, "whole number"));

  // weekly availability: all days, mornings instant
  for (const d of ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]) {
    const btn = cp.locator(`button[aria-pressed]:has-text('${d}')`);
    if ((await btn.getAttribute("aria-pressed")) !== "true") await btn.click();
  }
  await cp.selectOption("#av-mode", "instant");
  await cp.fill("#av-start", "12:00"); await cp.fill("#av-end", "09:00");
  await cp.click("button:has-text('Add hours')");
  check("end before start refused", await toast(cp, "end must be after the start") || (await cp.textContent("body")).includes("must be after"));
  await cp.fill("#av-start", "09:00"); await cp.fill("#av-end", "12:00");
  await cp.click("button:has-text('Add hours')");
  check("morning hours added for 7 days", await toast(cp, "7 days added") && sql("select count(*) from availability_rules where booking_mode='instant'") === "7");
  await cp.selectOption("#av-mode", "approval");
  await cp.fill("#av-start", "14:00"); await cp.fill("#av-end", "17:00");
  await cp.click("button:has-text('Add hours')");
  await toast(cp, "7 days added");
  check("afternoon (approval) hours added", sql("select count(*) from availability_rules where booking_mode='approval'") === "7");

  console.log("\n== access control");
  for (const p of ["/coach/settings", "/coach/bookings", "/coach/calendar", "/coach/bookings/new"]) {
    await aliceU.page.goto(BASE + p);
    check(`client cannot open ${p}`, path(aliceU.page) === "/app/dashboard", path(aliceU.page));
  }
  const aliceTok = await tokenFor("alice@example.com"), bobTok = await tokenFor("bob@example.com");
  const direct = await fetch(`${API}/rest/v1/availability_rules`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ location_id: sql("select id from locations limit 1"), weekday: 1, start_time: "00:00", end_time: "23:00", booking_mode: "instant" }) });
  check("client cannot write availability via the API", direct.status === 403 || direct.status === 401, String(direct.status));
  const bookDirect = await fetch(`${API}/rest/v1/bookings`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json" }, body: JSON.stringify({}) });
  check("client cannot insert bookings directly (must use the function)", bookDirect.status === 403 || bookDirect.status === 401, String(bookDirect.status));

  console.log("\n== client books an instant slot");
  const ap = aliceU.page;
  await ap.goto(BASE + "/app/bookings/new");
  await ap.waitForSelector("ul[aria-label^='Times on'] button");
  check("open times are shown", (await ap.locator("ul[aria-label^='Times on'] button").count()) > 0);
  const instant = ap.locator("ul[aria-label^='Times on'] button", { hasText: "Instant" }).first();
  await instant.click();
  check("selecting a slot explains it books instantly", (await ap.textContent("main")).includes("books instantly"));
  await ap.fill("#notes", "Work on my driver");
  await ap.click("button:has-text('Book lesson')");
  await ap.waitForURL((u) => u.pathname === "/app/bookings", { timeout: 15000 });
  const aliceBooking = sql("select id||'|'||status||'|'||starts_at||'|'||coalesce(client_notes,'') from bookings where client_id=(select id from profiles where email='alice@example.com')").split("|");
  check("booking is confirmed straight away", aliceBooking[1] === "confirmed" && aliceBooking[3] === "Work on my driver", aliceBooking.join("|"));
  check("client sees it on My bookings", (await has(ap, "Confirmed")) && (await ap.textContent("main")).includes("Xpark PJ South"));
  check("client sees it on their dashboard", (await (async () => { await ap.goto(BASE + "/app/dashboard"); return ap.textContent("main"); })()).includes("Private lesson"));

  console.log("\n== availability reflects the booking (buffer, other clients)");
  const day = sql(`select to_char(starts_at at time zone 'Asia/Kuala_Lumpur','YYYY-MM-DD') from bookings limit 1`);
  const locId = sql("select id from locations limit 1"), typeId = sql("select id from lesson_types limit 1");
  const slots = await rpc("get_available_slots", { p_location: locId, p_lesson_type: typeId, p_from: day, p_to: day }, bobTok);
  const startsMs = Date.parse(aliceBooking[2].replace(" ", "T").replace(/\+00$/, "Z"));
  const offered = new Set((slots.body || []).map((s) => Date.parse(s.starts_at)));
  check("the booked slot is no longer offered to others", !offered.has(startsMs));
  check("the slot inside the 30-minute buffer is not offered", !offered.has(startsMs + 60 * 60000));

  console.log("\n== double booking race (two clients, same slot, at once)");
  const raceSlot = (await rpc("get_available_slots", { p_location: locId, p_lesson_type: typeId, p_from: day, p_to: dateKL(14) }, bobTok)).body.find((s) => s.booking_mode === "instant");
  const [r1, r2] = await Promise.all([
    rpc("create_booking", { p_client: null, p_lesson_type: typeId, p_location: locId, p_starts_at: raceSlot.starts_at }, aliceTok),
    rpc("create_booking", { p_client: null, p_lesson_type: typeId, p_location: locId, p_starts_at: raceSlot.starts_at }, bobTok),
  ]);
  check("exactly one of two simultaneous bookings wins", [r1, r2].filter((r) => r.status === 200).length === 1, JSON.stringify([r1.status, r2.status]));
  check("the loser is told the time was taken", [r1, r2].some((r) => r.status !== 200 && /slot_unavailable|duplicate_booking/.test(JSON.stringify(r.body))));
  sql(`delete from bookings where starts_at='${raceSlot.starts_at}'`); // keep later steps simple

  console.log("\n== notice period enforced by the database");
  const soon = new Date(Date.now() + 2 * 3600000).toISOString();
  const tooSoon = await rpc("create_booking", { p_client: null, p_lesson_type: typeId, p_location: locId, p_starts_at: soon }, bobTok);
  check("a booking 2 hours away is refused", tooSoon.status !== 200 && JSON.stringify(tooSoon.body).includes("too_soon"));
  const offHours = await rpc("create_booking", { p_client: null, p_lesson_type: typeId, p_location: locId, p_starts_at: new Date(Date.now() + 3 * 86400000 + 123456).toISOString() }, bobTok);
  check("a time that is not an offered slot is refused", offHours.status !== 200 && JSON.stringify(offHours.body).includes("slot_unavailable"));

  console.log("\n== approval flow");
  const bp = bobU.page;
  await bp.goto(BASE + "/app/bookings/new");
  await bp.waitForSelector("ul[aria-label^='Times on'] button");
  // find a day tab that has a 'Request' slot
  let picked = false;
  for (const tab of await bp.locator("[role=tab]").all()) {
    await tab.click();
    const req = bp.locator("ul[aria-label^='Times on'] button", { hasText: "Request" }).first();
    if (await req.count()) { await req.click(); picked = true; break; }
  }
  check("an approval-only slot exists and can be picked", picked);
  check("the form says it needs approval", (await bp.textContent("main")).includes("needs your coach's approval"));
  await bp.click("button:has-text('Send request')");
  await bp.waitForURL((u) => u.pathname === "/app/bookings", { timeout: 15000 });
  check("request is pending, not confirmed", sql("select status from bookings where client_id=(select id from profiles where email='bob@example.com')") === "pending");
  check("client sees 'needs approval'", await has(bp, "needs approval"));
  check("coach was notified", Number(sql("select count(*) from notifications where type='booking_request'")) === 1);

  await cp.goto(BASE + "/coach/bookings");
  check("coach sees the request under Needs action", await has(cp, "Bob Lim"));
  await cp.locator("article", { hasText: "Bob Lim" }).getByRole("button", { name: /Confirm/ }).click();
  await toast(cp, "Booking confirmed");
  check("coach confirms it", sql("select status from bookings where client_id=(select id from profiles where email='bob@example.com')") === "confirmed");
  await bp.goto(BASE + "/app/bookings");
  check("client now sees Confirmed", await has(bp, "Confirmed"));
  check("client was notified", Number(sql("select count(*) from notifications where type='booking_confirmed' and user_id=(select id from profiles where email='bob@example.com')")) >= 1);

  console.log("\n== client asks to cancel; coach approves");
  await bp.getByRole("button", { name: "Ask to cancel" }).click();
  await bp.fill("#note-cancel", "Injured wrist");
  await bp.getByRole("button", { name: "Send request" }).click();
  await bp.waitForFunction(() => document.body.innerText.includes("Waiting for your coach"));
  check("change request stored", sql("select change_request from bookings where client_id=(select id from profiles where email='bob@example.com')") === "cancel");
  await cp.goto(BASE + "/coach/bookings");
  check("coach sees the cancellation request with the note", (await has(cp, "Cancellation requested")) && (await cp.textContent("main")).includes("Injured wrist"));
  await cp.getByRole("button", { name: /Approve cancellation/ }).click();
  await cp.getByRole("dialog").getByRole("button", { name: "Cancel lesson" }).click();
  await toast(cp, "Booking cancelled");
  check("lesson is cancelled", sql("select status from bookings where client_id=(select id from profiles where email='bob@example.com')") === "cancelled");

  console.log("\n== coach books for a client, overlaps refused");
  await cp.goto(BASE + "/coach/bookings/new");
  await cp.waitForSelector("#client");
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  await cp.selectOption("#client", aliceId);
  const startLocal = sql(`select to_char(starts_at at time zone 'Asia/Kuala_Lumpur' + interval '10 minutes','YYYY-MM-DD"T"HH24:MI') from bookings where status='confirmed' and client_id='${aliceId}'`);
  await cp.fill("#when", startLocal);
  await cp.getByRole("button", { name: "Book lesson" }).click();
  check("a lesson overlapping an existing one is refused with a clear message", await toast(cp, "no longer available"), path(cp));
  const free = `${dateKL(20)}T07:00`;
  await cp.fill("#when", free);
  await cp.getByRole("button", { name: "Book lesson" }).click();
  await cp.waitForURL((u) => u.pathname === "/coach/bookings", { timeout: 15000 });
  check("coach booking is confirmed outside published hours", sql(`select count(*) from bookings where status='confirmed' and client_id='${aliceId}' and starts_at = '${dateKL(20)} 07:00+08'`) === "1");

  console.log("\n== calendar and blocking time");
  await cp.goto(BASE + `/coach/calendar?week=${dateKL(20)}`);
  check("calendar week shows the coach-booked lesson", (await cp.textContent("main")).includes("Alice Tan"));
  await cp.goto(BASE + `/coach/calendar?week=${day}`);
  check("calendar shows the client's booking in its week", (await cp.textContent("main")).includes("Alice Tan"));
  await cp.goto(BASE + "/coach/calendar?week=not-a-date");
  check("a bad week parameter falls back safely", (await cp.textContent("main")).includes("Calendar") && !(await cp.textContent("body")).includes("Application error"));
  const blockDay = dateKL(5);
  await cp.goto(BASE + "/coach/settings");
  await cp.waitForSelector("#ex-start");
  await cp.fill("#ex-start", blockDay); await cp.fill("#ex-reason", "Public holiday");
  await cp.getByRole("button", { name: "Block time" }).click();
  check("a day can be blocked", await toast(cp, "Time blocked") && sql("select count(*) from availability_exceptions where kind='blocked'") === "1");
  const blocked = await rpc("get_available_slots", { p_location: locId, p_lesson_type: typeId, p_from: blockDay, p_to: blockDay }, aliceTok);
  check("no slots are offered on a blocked day", Array.isArray(blocked.body) && blocked.body.length === 0, JSON.stringify(blocked.body).slice(0, 120));
  await cp.goto(BASE + `/coach/calendar?week=${blockDay}`);
  check("blocked time shows on the calendar", (await cp.textContent("main")).includes("Public holiday"));

  console.log("\n== finished lesson can be completed");
  sql(`insert into bookings (client_id, lesson_type_id, location_id, starts_at, ends_at, duration_minutes, buffer_minutes, status, booking_mode, payment_mode, confirmed_at, blocked_range)
       select '${aliceId}', '${typeId}', '${locId}', now() - interval '3 hours', now() - interval '2 hours', 60, 30, 'confirmed', 'instant', 'pay_per_lesson', now() - interval '1 day', tstzrange(now() - interval '3 hours', now() - interval '90 minutes')`);
  await cp.goto(BASE + "/coach/bookings");
  await cp.getByRole("button", { name: "Mark completed" }).first().click();
  check("coach marks it completed", await toast(cp, "marked as completed") && sql("select count(*) from bookings where status='completed'") === "1");
  check("a lesson report draft was created", sql("select count(*) from lessons") === "1");

  console.log("\n== mobile (390px)");
  const phone = await newUser(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(phone.page, "alice@example.com");
  fs.mkdirSync("/tmp/coach-portal-e2e/shots", { recursive: true });
  for (const p of ["/app/bookings", "/app/bookings/new"]) {
    await phone.page.goto(BASE + p); await phone.page.waitForTimeout(800);
    const over = await phone.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`no sideways scroll on ${p}`, !over);
    await phone.page.screenshot({ path: `/tmp/coach-portal-e2e/shots/p4${p.replace(/\//g, "-")}.png` });
  }
  const phoneCoach = await newUser(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(phoneCoach.page, "coach@example.com");
  for (const p of ["/coach/bookings", "/coach/calendar", "/coach/settings", "/coach/bookings/new"]) {
    await phoneCoach.page.goto(BASE + p); await phoneCoach.page.waitForTimeout(800);
    const over = await phoneCoach.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`no sideways scroll on ${p}`, !over);
    await phoneCoach.page.screenshot({ path: `/tmp/coach-portal-e2e/shots/p4${p.replace(/\//g, "-")}.png` });
  }

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
