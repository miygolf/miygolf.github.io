// Phase 11 browser test: a confirmed booking uses package credit; the coach records and voids a payment; the student sees it.
const { chromium } = require("playwright");
const { reset, BASE, API, ANON, sql, check, signUp, login, finish } = require("./lib.cjs");
const SHOT = process.env.SHOT_DIR;
(async () => {
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  sql(`insert into coach_codes (coach_id, code) values ('${coach.id}', 'QBAL22');
       insert into coach_links (coach_id, student_id, status) values ('${coach.id}','${alice.id}','approved');
       insert into booking_settings (coach_id) values ('${coach.id}');
       insert into coach_availability (coach_id, weekday, start_time, end_time, location) select '${coach.id}', d, '09:00', '12:00', 'Range A' from generate_series(0,6) d;
       insert into coaching_packages (id, coach_id, student_id, name, sessions) values ('50000000-0000-0000-0000-000000000001', '${coach.id}', '${alice.id}', 'Pack of 5', 5)`);
  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kuala_Lumpur", locale: "en-US" }); const p = await c.newPage(); p.on("dialog", (d) => d.accept(d.type() === "prompt" ? (p._answer || "") : undefined)); await login(p, email); return p; };
  const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
  const a = await mk("alice@example.com");
  const c = await mk("coach@example.com");

  // Credits: the student sees her package before booking
  await a.goto(BASE + "/coaching/bookings");
  await a.waitForSelector("text=Pack of 5");
  check("student sees her package and credits", (await text(a)).includes("5 lessons left"));
  await a.click("button:has-text('9:00 AM')");
  await a.click("button:has-text('Request this time')");
  await a.waitForSelector("text=Request sent for");
  await c.goto(BASE + "/coaching/bookings");
  await c.waitForSelector("text=Requests (1)");
  await c.click("button:has-text('Confirm')");
  await c.waitForSelector("text=It is in your lessons");
  check("the confirmed lesson counts against the package", sql(`select package_id from coach_notes where student_id='${alice.id}' and status='planned'`) === "50000000-0000-0000-0000-000000000001");
  await a.reload();
  await a.waitForSelector("text=already booked");
  check("student sees one lesson already booked", (await text(a)).includes("1 already booked"));
  await c.goto(BASE + `/coaching/students/${alice.id}?tab=lessons`);
  await c.waitForSelector("text=Credit history");
  await c.click("summary:has-text('Credit history')");
  check("coach sees the credit history", (await text(c)).includes("Booked (credit reserved)") && (await text(c)).includes("Package started"));

  // Payments
  await c.click("button:has-text('Record payment')");
  await c.fill("input[type=number]", "1100");
  await c.selectOption("select >> nth=1", "50000000-0000-0000-0000-000000000001").catch(() => {});
  await c.fill("input[maxlength='200']", "Pack of 5");
  if (SHOT) await c.screenshot({ path: SHOT + "/ng-pay-form.png" });
  await c.click("button:has-text('Save payment')");
  await c.waitForSelector("text=Payment recorded");
  await c.waitForSelector("text=RM 1,100.00");
  check("payment stored in the database", sql(`select amount||'|'||method from payments`) === "1100.00|bank_transfer");
  check("the total shows what was received", (await text(c)).includes("Received RM 1,100.00"));
  await a.goto(BASE + "/coaching?tab=lessons");
  await a.waitForSelector("text=Payments");
  await a.waitForSelector("text=RM 1,100.00");
  check("student sees the payment", true);
  check("student has no way to record or void", (await a.locator("button:has-text('Void'), button:has-text('Record payment')").count()) === 0);
  if (SHOT) await a.screenshot({ path: SHOT + "/ng-pay-student.png" });
  c._answer = "Entered by mistake";
  await c.click("button:has-text('Void')");
  await c.waitForFunction(() => document.body.innerText.replace(/\s+/g, " ").includes("Received RM 0.00"));
  check("a voided payment stays in the list but stops counting", sql(`select (voided_at is not null)::text from payments`) === "true" && (await text(c)).includes("Void"));
  const del = await fetch(`${API}/rest/v1/payments?id=not.is.null`, { method: "DELETE", headers: { apikey: ANON, Authorization: "Bearer " + coach.token, Prefer: "return=representation" } });
  check("the coach cannot delete payments through the API either", del.status >= 400 && sql(`select count(*) from payments`) === "1", String(del.status));
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
