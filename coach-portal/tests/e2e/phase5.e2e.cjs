// End-to-end test of phase 5 (packages, credits, payments) against the real mini-Supabase stack.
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
const has = (page, text) => page.waitForFunction((t) => document.querySelector("main")?.innerText.includes(t), text, { timeout: 8000 }).then(() => true, () => false);
const toast = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
// Waits for text to appear in <main> (pages stream in behind loading skeletons).
const dateKL = (offsetDays) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(Date.now() + offsetDays * 86400000));

(async () => {
  const browser = await chromium.launch();
  console.log("\n== setup");
  await createUser("coach@example.com", "Iqbal Yusoff"); await createUser("alice@example.com", "Alice Tan"); await createUser("bob@example.com", "Bob Lim");
  sql("select app_private.promote_to_coach('coach@example.com')");
  sql("update profiles set status='active' where email in ('alice@example.com','bob@example.com')");
  sql("insert into locations (name) values ('Xpark PJ South')");
  sql("insert into lesson_types (name, duration_minutes, price_sen) values ('Private lesson', 60, 25000)");
  sql("insert into availability_rules (location_id, weekday, start_time, end_time, booking_mode) select (select id from locations), d, '09:00', '17:00', 'instant' from generate_series(0,6) d");
  const coachU = await newUser(browser), aliceU = await newUser(browser), bobU = await newUser(browser);
  await login(coachU.page, "coach@example.com"); await login(aliceU.page, "alice@example.com"); await login(bobU.page, "bob@example.com");
  const cp = coachU.page, ap = aliceU.page, bp = bobU.page;
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  const aliceTok = await tokenFor("alice@example.com"), bobTok = await tokenFor("bob@example.com"), coachTok = await tokenFor("coach@example.com");
  const bookingOf = () => sql(`select status||'|'||payment_mode from bookings where client_id='${aliceId}' order by created_at desc limit 1`);
  const pk = () => sql(`select total_credits||'|'||reserved_credits||'|'||used_credits from client_packages where client_id='${aliceId}' order by created_at desc limit 1`);
  const ledgerTypes = () => sql(`select string_agg(type::text, ',' order by created_at, id) from credit_transactions where client_id='${aliceId}'`);

  console.log("\n== empty states");
  await ap.goto(BASE + "/app/packages");
  check("client with no package sees an honest empty state", await has(ap, "no packages yet"));
  await ap.goto(BASE + "/app/payments");
  check("client with no payments sees an honest empty state", await has(ap, "No payments recorded yet"));

  console.log("\n== package catalogue");
  await cp.goto(BASE + "/coach/packages");
  await cp.waitForSelector("button:has-text('Add package'):not([disabled])");
  await cp.click("button:has-text('Add package')");
  await cp.fill("#pk-name-new", "5-lesson package"); await cp.fill("#pk-price-new", "12x");
  await cp.click("form:has(#pk-name-new) button[type=submit]");
  check("bad price is refused inline", await toast(cp, "Enter an amount") || await toast(cp, "amount like"));
  await cp.fill("#pk-price-new", "1250");
  await cp.click("form:has(#pk-name-new) button[type=submit]");
  await cp.waitForFunction(() => document.body.innerText.includes("RM 1,250.00"));
  check("package saved with price in sen", sql("select price_sen||':'||total_credits||':'||validity_days from packages where name='5-lesson package'") === "125000:5:180");

  console.log("\n== assigning a package");
  await cp.selectOption("#as-client", aliceId);
  await cp.getByRole("button", { name: "Assign package" }).click();
  await cp.waitForURL((u) => /^\/coach\/packages\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 });
  check("assigning grants the credits", pk() === "5|0|0");
  check("a ledger line was written", ledgerTypes() === "grant");
  check("expiry counts from the purchase date", sql(`select (expires_at::date - purchased_at::date) from client_packages where client_id='${aliceId}'`) === "180");
  check("the client was notified", sql(`select count(*) from notifications where user_id='${aliceId}' and type='package_assigned'`) === "1");
  check("package detail shows the balance and the ledger", (await has(cp, "5 available")) && (await cp.textContent("main")).includes("Credits added"));
  const pkgId = sql(`select id from client_packages where client_id='${aliceId}'`);

  console.log("\n== client view and isolation");
  await ap.goto(BASE + "/app/packages");
  check("client sees their balance", await has(ap, "5 available"));
  const bobSees = await fetch(`${API}/rest/v1/client_packages?select=id`, { headers: { apikey: ANON, Authorization: `Bearer ${bobTok}` } });
  check("another client cannot read the package through the API", (await bobSees.json()).length === 0);
  const bobLedger = await fetch(`${API}/rest/v1/credit_transactions?select=id`, { headers: { apikey: ANON, Authorization: `Bearer ${bobTok}` } });
  check("...nor its ledger", (await bobLedger.json()).length === 0);
  for (const [fn, args] of [["assign_package", { p_client: aliceId, p_package: sql("select id from packages") }], ["adjust_credits", { p_client_package: pkgId, p_delta: 50, p_reason: "free lessons" }], ["record_payment", { p_client: aliceId, p_amount_sen: 100, p_paid_sen: 100, p_method: "cash" }], ["cancel_client_package", { p_client_package: pkgId }]]) {
    const r = await rpc(fn, args, aliceTok);
    check(`client cannot call ${fn}`, r.status === 403 || r.status === 401 || /not allowed|permission/i.test(JSON.stringify(r.body)), JSON.stringify(r.body).slice(0, 100));
  }
  check("credits unchanged after those attempts", pk() === "5|0|0");
  for (const p of ["/coach/packages", "/coach/payments", `/coach/packages/${pkgId}`]) {
    await ap.goto(BASE + p);
    check(`client cannot open ${p}`, path(ap) === "/app/dashboard", path(ap));
  }

  console.log("\n== booking with a package credit");
  await bp.goto(BASE + "/app/bookings/new"); await bp.waitForSelector("ul[aria-label^='Times on'] button");
  check("a client without credits is not offered the package option", (await bp.locator("text=Use a package credit").count()) === 0);
  await ap.goto(BASE + "/app/bookings/new"); await ap.waitForSelector("ul[aria-label^='Times on'] button");
  await ap.getByText("Use a package credit").click();
  await ap.locator("ul[aria-label^='Times on'] button", { hasText: "Instant" }).first().click();
  await ap.click("button:has-text('Book lesson')");
  await ap.waitForURL((u) => u.pathname === "/app/bookings", { timeout: 15000 });
  check("booking confirmed with a package credit", bookingOf() === "confirmed|package");
  check("one credit is held, none used", pk() === "5|1|0");
  check("ledger shows the hold", ledgerTypes() === "grant,reserve");
  await ap.goto(BASE + "/app/packages");
  check("client sees 4 available, 1 booked", (await has(ap, "4 available")) && (await ap.textContent("main")).includes("1 booked"));

  console.log("\n== cancelling returns the credit");
  await cp.goto(BASE + "/coach/bookings?tab=upcoming");
  await has(cp, "Alice Tan");
  await cp.getByRole("button", { name: "Cancel lesson" }).first().click();
  await cp.getByRole("dialog").getByRole("button", { name: "Cancel lesson" }).click();
  await toast(cp, "Booking cancelled");
  check("credit released", pk() === "5|0|0" && ledgerTypes() === "grant,reserve,release");

  console.log("\n== late cancellation keeps the credit; no double deduction");
  await cp.goto(BASE + "/coach/bookings/new"); await cp.waitForSelector("#client");
  await cp.selectOption("#client", aliceId);
  await cp.fill("#when", `${dateKL(20)}T07:00`);
  await cp.getByText("Use a package credit").click();
  await cp.getByRole("button", { name: "Book lesson" }).click();
  await cp.waitForURL((u) => u.pathname === "/coach/bookings", { timeout: 15000 });
  check("coach booking holds a credit", pk() === "5|1|0");
  const bookingId = sql(`select id from bookings where client_id='${aliceId}' and status='confirmed'`);
  await cp.goto(BASE + "/coach/bookings?tab=upcoming"); await has(cp, "Alice Tan");
  await cp.getByRole("button", { name: "Cancel lesson" }).first().click();
  await cp.getByText("Late cancellation: keep the credit").click();
  await cp.getByRole("dialog").getByRole("button", { name: "Cancel lesson" }).click();
  await toast(cp, "Booking cancelled");
  check("forfeited credit is used up", pk() === "5|0|1");
  const again = await Promise.all([rpc("cancel_booking", { p_booking: bookingId, p_forfeit_credit: true }, coachTok), rpc("cancel_booking", { p_booking: bookingId, p_forfeit_credit: false }, coachTok)]);
  check("repeating the cancellation (even at the same moment) changes nothing", again.every((r) => r.status === 200) && pk() === "5|0|1" && sql(`select count(*) from credit_transactions where booking_id='${bookingId}'`) === "2");

  console.log("\n== adjusting credits");
  await cp.goto(BASE + `/coach/packages/${pkgId}`); await has(cp, "Credit ledger");
  await cp.getByRole("button", { name: "Adjust credits" }).click();
  await cp.fill("#adj-delta", "1");
  await cp.getByRole("dialog").getByRole("button", { name: "Save adjustment" }).click();
  check("a reason is required", await cp.getByRole("dialog").getByText("Explain the change").waitFor({ timeout: 8000 }).then(() => true, () => false));
  await cp.fill("#adj-reason", "Goodwill lesson");
  await cp.getByRole("dialog").getByRole("button", { name: "Save adjustment" }).click();
  await toast(cp, "Credits adjusted");
  check("adjustment applied and logged", pk() === "6|0|1" && sql("select count(*) from credit_transactions where type='adjust' and note='Goodwill lesson'") === "1");
  await cp.getByRole("button", { name: "Adjust credits" }).click();
  await cp.fill("#adj-delta", "-50"); await cp.fill("#adj-reason", "Typo");
  await cp.getByRole("dialog").getByRole("button", { name: "Save adjustment" }).click();
  await cp.waitForTimeout(1500);
  check("removing more credits than exist is refused", pk() === "6|0|1");
  await cp.keyboard.press("Escape");
  const tamper = await fetch(`${API}/rest/v1/credit_transactions?type=eq.grant`, { method: "PATCH", headers: { apikey: ANON, Authorization: `Bearer ${coachTok}`, "content-type": "application/json" }, body: JSON.stringify({ available_after: 999 }) });
  check("even the coach cannot edit the ledger through the API", tamper.status === 403 || tamper.status === 401, String(tamper.status));
  check("ledger lines untouched", sql("select max(available_after) from credit_transactions") !== "999");

  console.log("\n== payments (manual records)");
  await cp.goto(BASE + `/coach/packages/${pkgId}`); await has(cp, "Credit ledger");
  await cp.getByRole("link", { name: "Record payment" }).click();
  await cp.waitForURL(/\/coach\/payments\?/);
  await cp.waitForSelector("#pay-amount");
  check("the form is pre-filled from the package", (await cp.inputValue("#pay-amount")) === "1250.00" && (await cp.inputValue("#pay-client")) === aliceId);
  await cp.fill("#pay-received", "500");
  await cp.fill("#pay-ref", "TRF-001");
  await cp.getByRole("button", { name: "Record payment" }).click();
  await toast(cp, "Payment recorded");
  check("partial payment is stored with the right status", sql("select status||'|'||amount_sen||'|'||paid_sen||'|'||source||'|'||coalesce(client_package_id::text,'') from payments") === `partially_paid|125000|50000|manual_entry|${pkgId}`);
  check("outstanding shows RM 750.00", await has(cp, "RM 750.00"));
  check("the page says nothing is bank-verified", (await cp.textContent("main")).includes("checked against a bank") && !/bank.verified/i.test(await cp.textContent("main")));
  await cp.getByRole("button", { name: "Add amount received" }).first().click();
  await cp.fill("input[id^='add-']", "800");
  await cp.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await cp.waitForTimeout(1500);
  check("receiving more than is due is refused", sql("select paid_sen from payments") === "50000");
  await cp.fill("input[id^='add-']", "750");
  await cp.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await toast(cp, "Amount added");
  check("settling the balance marks it paid", sql("select status||'|'||paid_sen from payments") === "paid|125000");
  const over = await rpc("settle_payment", { p_payment: sql("select id from payments"), p_additional_sen: 1 }, coachTok);
  check("a paid payment cannot be topped up", over.status !== 200);
  const bad = await rpc("record_payment", { p_client: aliceId, p_amount_sen: 100, p_paid_sen: 200, p_method: "cash" }, coachTok);
  check("the database refuses received > due", bad.status !== 200 && JSON.stringify(bad.body).includes("invalid_amount"));
  const zero = await rpc("record_payment", { p_client: aliceId, p_amount_sen: 0, p_paid_sen: 0, p_method: "cash" }, coachTok);
  check("...and a zero amount", zero.status !== 200);

  await cp.goto(BASE + "/coach/payments"); await has(cp, "RM 1,250.00");
  await cp.selectOption("#pay-client", aliceId); await cp.fill("#pay-amount", "100");
  await cp.getByRole("button", { name: "Record payment" }).click();
  await toast(cp, "Payment recorded");
  check("a payment with nothing received yet is pending", sql("select status from payments order by created_at desc limit 1") === "pending");
  check("dashboard-style totals: outstanding RM 100.00", await has(cp, "RM 100.00"));

  await cp.goto(BASE + "/coach/payments?tab=paid"); await has(cp, "RM 1,250.00");
  await cp.getByRole("button", { name: "Mark refunded" }).click();
  await cp.getByRole("dialog").getByRole("button", { name: "Mark refunded" }).click();
  await toast(cp, "marked as refunded");
  check("refund is recorded and final", sql("select status from payments where amount_sen=125000") === "refunded");
  const afterRefund = await rpc("settle_payment", { p_payment: sql("select id from payments where amount_sen=125000"), p_additional_sen: 100 }, coachTok);
  check("a refunded payment cannot change again", afterRefund.status !== 200);
  check("refunds do not touch credits", pk() === "6|0|1");
  check("every money action was audited", Number(sql("select count(*) from activity_logs where action like 'payment.%'")) >= 4);

  console.log("\n== client sees their own payments only");
  await ap.goto(BASE + "/app/payments");
  check("client sees RM 100.00 outstanding", await has(ap, "RM 100.00"));
  check("client sees the refund status", (await ap.textContent("main")).includes("Refunded"));
  check("client page explains the records are manual", (await ap.textContent("main")).includes("does not take payments"));
  const bobPay = await fetch(`${API}/rest/v1/payments?select=id`, { headers: { apikey: ANON, Authorization: `Bearer ${bobTok}` } });
  check("another client sees no payments through the API", (await bobPay.json()).length === 0);
  const forge = await fetch(`${API}/rest/v1/payments?client_id=eq.${aliceId}`, { method: "PATCH", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json" }, body: JSON.stringify({ status: "paid", paid_sen: 10000 }) });
  check("a client cannot mark their own payment as paid", forge.status === 403 || forge.status === 401, String(forge.status));
  check("payment still pending", sql("select status from payments where amount_sen=10000") === "pending");

  console.log("\n== cancelling a package");
  await ap.goto(BASE + "/app/bookings/new"); await ap.waitForSelector("ul[aria-label^='Times on'] button");
  await ap.getByText("Use a package credit").click();
  await ap.locator("ul[aria-label^='Times on'] button", { hasText: "Instant" }).first().click();
  await ap.click("button:has-text('Book lesson')");
  await ap.waitForURL((u) => u.pathname === "/app/bookings", { timeout: 15000 });
  check("a credit is held again", pk() === "6|1|1");
  await cp.goto(BASE + `/coach/packages/${pkgId}`); await has(cp, "Credit ledger");
  await cp.getByRole("button", { name: "Cancel package" }).click();
  await cp.getByRole("dialog").getByRole("button", { name: "Cancel package" }).click();
  await cp.waitForTimeout(1500);
  check("a package with a held credit cannot be cancelled", sql("select status from client_packages") === "active");
  check("the coach is told why", (await cp.textContent("main")).includes("upcoming lessons") || (await cp.textContent("body")).includes("upcoming lessons"));
  const lessonId = sql(`select id from bookings where client_id='${aliceId}' and status='confirmed'`);
  await rpc("cancel_booking", { p_booking: lessonId }, coachTok);
  await cp.reload(); await has(cp, "Credit ledger");
  await cp.getByRole("button", { name: "Cancel package" }).click();
  await cp.getByRole("dialog").getByRole("button", { name: "Cancel package" }).click();
  await toast(cp, "Package cancelled");
  check("package cancelled once nothing is held", sql("select status from client_packages") === "cancelled");
  await ap.goto(BASE + "/app/bookings/new"); await ap.waitForSelector("ul[aria-label^='Times on'] button");
  check("cancelled package no longer offered", (await ap.locator("text=Use a package credit").count()) === 0);
  const slot = (await rpc("get_available_slots", { p_location: sql("select id from locations"), p_lesson_type: sql("select id from lesson_types"), p_from: dateKL(3), p_to: dateKL(6) }, aliceTok)).body[0];
  const noCredit = await rpc("create_booking", { p_client: null, p_lesson_type: sql("select id from lesson_types"), p_location: sql("select id from locations"), p_starts_at: slot.starts_at, p_payment_mode: "package" }, aliceTok);
  check("the database refuses a package booking without credit", noCredit.status !== 200 && JSON.stringify(noCredit.body).includes("no_credit"), JSON.stringify(noCredit.body).slice(0, 120));
  check("nothing was booked by that attempt", sql(`select count(*) from bookings where client_id='${aliceId}' and status in ('confirmed','pending')`) === "0");

  console.log("\n== coach client page links");
  await cp.goto(BASE + `/coach/clients/${aliceId}`);
  check("client page links to assign and record payment", (await has(cp, "Assign package")) && (await cp.getByRole("link", { name: "Record payment" }).count()) === 1);

  console.log("\n== mobile (390px)");
  const phone = await newUser(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(phone.page, "alice@example.com");
  fs.mkdirSync("/tmp/coach-portal-e2e/shots", { recursive: true });
  for (const p of ["/app/packages", "/app/payments"]) {
    await phone.page.goto(BASE + p); await phone.page.waitForTimeout(800);
    check(`no sideways scroll on ${p}`, !(await phone.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await phone.page.screenshot({ path: `/tmp/coach-portal-e2e/shots/p5${p.replace(/\//g, "-")}.png` });
  }
  const phoneCoach = await newUser(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(phoneCoach.page, "coach@example.com");
  for (const p of ["/coach/packages", `/coach/packages/${pkgId}`, "/coach/payments"]) {
    await phoneCoach.page.goto(BASE + p); await phoneCoach.page.waitForTimeout(800);
    check(`no sideways scroll on ${p.replace(pkgId, ":id")}`, !(await phoneCoach.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await phoneCoach.page.screenshot({ path: `/tmp/coach-portal-e2e/shots/p5${p.replace(pkgId, "id").replace(/\//g, "-")}.png` });
  }

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
