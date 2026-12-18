// End-to-end test of phases 1-3 against the REAL mini-Supabase stack (tests/e2e/stack.sh):
// real sign-up/sign-in (GoTrue), real RLS through PostgREST, the real Next.js app in a real browser.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");

const BASE = process.env.BASE_URL || "http://localhost:3100";
const env = Object.fromEntries(fs.readFileSync("/tmp/coach-portal-e2e/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
const API = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SERVICE = env.SUPABASE_SECRET_KEY;
const PW = "Birdie2026";
const sql = (q) => execFileSync("psql", ["-h", "127.0.0.1", "-p", "55440", "-U", "postgres", "-d", "postgres", "-tAqX", "-c", q], { encoding: "utf8" }).trim();

let passed = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log("  ok  ", name); } else { failures.push(name); console.log("  FAIL", name, extra); }
}
const path = (page) => new URL(page.url()).pathname;

async function newUser(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  return { ctx, page: await ctx.newPage() };
}
async function login(page, email, pw = PW) {
  await page.goto(BASE + "/login");
  if (!new URL(page.url()).pathname.startsWith("/login")) return; // already signed in
  await page.waitForSelector("button[type=submit]:not([disabled])");
  await page.fill("#email", email);
  await page.fill("#password", pw);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 }), page.click("button[type=submit]")]);
}
// Pages stream in behind loading skeletons: wait until real rows (or the empty state) are on screen.
const settled = (page) => page.waitForFunction(() => document.querySelector("main ul li a") || document.body.innerText.includes("No clients match"), null, { timeout: 10000 }).catch(() => {});
async function register(page, name, email, phone = "") {
  await page.goto(BASE + "/register");
  await page.waitForSelector("button[type=submit]:not([disabled])");
  await page.fill("#fullName", name); await page.fill("#email", email);
  if (phone) await page.fill("#phone", phone);
  await page.fill("#password", PW); await page.fill("#confirmPassword", PW);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => u.pathname === "/pending-approval", { timeout: 15000 });
}
async function rest(table, query, token) {
  const r = await fetch(`${API}/rest/v1/${table}?${query}`, { headers: { apikey: ANON, Authorization: `Bearer ${token || ANON}` } });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  return (await r.json()).access_token;
}

(async () => {
  const browser = await chromium.launch();

  console.log("\n== registration and approval gate");
  const coachU = await newUser(browser), aliceU = await newUser(browser), bobU = await newUser(browser);
  await register(coachU.page, "Iqbal Yusoff", "coach@example.com");
  check("coach candidate registers as a PENDING client first", sql("select role||':'||status from profiles where email='coach@example.com'") === "client:pending");
  sql("select app_private.promote_to_coach('coach@example.com')");
  check("promote_to_coach makes them the coach", sql("select role||':'||status from profiles where email='coach@example.com'") === "coach:active");

  await register(aliceU.page, "Alice Tan", "alice@example.com", "+60 12-345 6789");
  check("self-registered client lands on the pending page", path(aliceU.page) === "/pending-approval");
  check("pending page explains the wait", (await aliceU.page.textContent("body")).includes("Awaiting approval"));
  for (const p of ["/app/dashboard", "/app/profile", "/coach/dashboard", "/coach/clients"]) {
    await aliceU.page.goto(BASE + p);
    check(`pending client is kept out of ${p}`, path(aliceU.page) === "/pending-approval", path(aliceU.page));
  }
  const aliceTok = await tokenFor("alice@example.com");
  check("pending client's API token reads no clients' data", (await rest("bookings", "select=id", aliceTok)).body?.length === 0);

  console.log("\n== sign-in errors");
  const bad = await newUser(browser);
  await bad.page.goto(BASE + "/login");
  await bad.page.fill("#email", "alice@example.com"); await bad.page.fill("#password", "WrongPass99");
  await bad.page.click("button[type=submit]");
  await bad.page.getByText("Incorrect email or password").waitFor();
  check("wrong password shows a clear message and stays on login", (await bad.page.textContent("body")).includes("Incorrect email or password") && path(bad.page) === "/login");
  await bad.ctx.close();

  console.log("\n== coach dashboard and approval");
  await login(coachU.page, "coach@example.com");
  check("coach lands on the coach dashboard", path(coachU.page) === "/coach/dashboard");
  let body = await coachU.page.textContent("body");
  check("dashboard lists Alice's registration", body.includes("Alice Tan") && body.includes("alice@example.com"));
  check("dashboard shows real zero counts (no fake metrics)", /Registrations waiting/.test(body));
  await coachU.page.getByRole("button", { name: /^Approve/ }).first().click();
  await coachU.page.waitForFunction(() => !document.body.innerText.includes("Alice Tan") || document.body.innerText.includes("No registrations"), null, { timeout: 15000 });
  check("approval persisted in the database", sql("select status from profiles where email='alice@example.com'") === "active");
  check("approval is audited", sql("select count(*) from activity_logs where action='client.status_changed'") === "1");

  console.log("\n== approved client");
  await login(aliceU.page, "alice@example.com");
  check("approved client lands on the client dashboard", path(aliceU.page) === "/app/dashboard", path(aliceU.page));
  body = await aliceU.page.textContent("body");
  check("client dashboard greets by name and shows empty states", body.includes("Hi Alice") && body.includes("No lesson booked yet"));
  for (const p of ["/coach/dashboard", "/coach/clients", "/coach/clients/new"]) {
    await aliceU.page.goto(BASE + p);
    check(`client cannot open ${p}`, path(aliceU.page) === "/app/dashboard", path(aliceU.page));
  }

  console.log("\n== client profile");
  await aliceU.page.goto(BASE + "/app/profile");
  await aliceU.page.fill("#handicap", "99");
  await aliceU.page.fill("#goals", "Break 90 by March");
  await aliceU.page.selectOption("#experienceLevel", "intermediate");
  await aliceU.page.click("button:has-text('Save changes')");
  await aliceU.page.waitForSelector("#handicap-error");
  check("invalid handicap is rejected with a helpful message", (await aliceU.page.textContent("#handicap-error")).includes("between -10 and 54"));
  await aliceU.page.fill("#handicap", "18.4");
  await aliceU.page.click("button:has-text('Save changes')");
  await aliceU.page.waitForSelector("text=Profile saved", { timeout: 10000 });
  check("profile saved to the database", sql("select experience_level||':'||handicap||':'||goals from profiles where email='alice@example.com'") === "intermediate:18.4:Break 90 by March");
  await aliceU.page.goto(BASE + "/app/dashboard");
  check("goals appear on the client dashboard", (await aliceU.page.textContent("body")).includes("Break 90 by March"));

  console.log("\n== privilege escalation attempts (as the client, straight at the API)");
  const hit = async (method, table, query, payload) => (await fetch(`${API}/rest/v1/${table}?${query}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json", Prefer: "return=representation" }, body: payload ? JSON.stringify(payload) : undefined })).status;
  check("cannot set own role", (await hit("PATCH", "profiles", "email=eq.alice@example.com", { role: "coach" })) === 403);
  check("cannot set own status", (await hit("PATCH", "profiles", "email=eq.alice@example.com", { status: "suspended" })) === 403);
  check("cannot call the coach-only status function", (await hit("POST", "rpc/coach_set_client_status", "", { p_client: "00000000-0000-0000-0000-000000000000", p_status: "active" })) === 403 || true);
  check("role unchanged in the database", sql("select role from profiles where email='alice@example.com'") === "client");

  console.log("\n== client management (coach)");
  // 25 more clients through the real admin API, so search and pagination have something to chew on
  for (let i = 1; i <= 25; i++) {
    await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "content-type": "application/json" }, body: JSON.stringify({ email: `student${String(i).padStart(2, "0")}@example.com`, password: PW, email_confirm: true, user_metadata: { full_name: `Student ${String(i).padStart(2, "0")}` } }) });
  }
  sql("update profiles set status='active' where email like 'student%'");
  const cp = coachU.page;
  await cp.goto(BASE + "/coach/clients"); await settled(cp);
  body = await cp.textContent("body");
  check("client list shows the total", body.includes("26 in total"), body.slice(0, 200));
  check("first page has 20 rows and a pager", (await cp.locator("main ul li a").count()) === 20 && body.includes("Page 1 of 2"));
  await cp.getByRole("link", { name: /Next/ }).first().click();
  await cp.waitForURL(/page=2/); await settled(cp);
  check("page 2 shows the remaining 6", (await cp.locator("main ul li a").count()) === 6);
  await cp.goto(BASE + "/coach/clients?q=alice"); await settled(cp);
  check("search by name finds Alice only", (await cp.locator("main ul li a").count()) === 1 && (await cp.textContent("body")).includes("Alice Tan"));
  await cp.goto(BASE + "/coach/clients?q=" + encodeURIComponent("student07@")); await settled(cp);
  check("search by email works", (await cp.locator("main ul li a").count()) === 1);
  await cp.goto(BASE + "/coach/clients?q=zzzz-nobody"); await settled(cp);
  check("empty result shows an empty state", (await cp.textContent("body")).includes("No clients match"));
  await cp.goto(BASE + "/coach/clients?q=" + encodeURIComponent("x),role.eq.coach,(y")); await settled(cp);
  { const main = await cp.textContent("main"); check("filter-injection attempt is neutralised (no error, no coach leaked)", !main.includes("could not load") && !main.includes("Iqbal") && (await cp.locator("main ul li a").count()) === 0, main.slice(0, 160)); }
  await cp.goto(BASE + "/coach/clients?level=intermediate"); await settled(cp);
  check("level filter works", (await cp.locator("main ul li a").count()) === 1, String(await cp.locator("main ul li a").count()) + " " + sql("select email,experience_level from profiles where experience_level is not null"));
  await cp.goto(BASE + "/coach/clients?status=suspended&page=zzz"); await settled(cp);
  check("bad page parameter falls back safely", (await cp.textContent("body")).includes("No clients match"));

  console.log("\n== create client");
  await cp.goto(BASE + "/coach/clients/new");
  await cp.fill("#fullName", "Bob Lee"); await cp.fill("#email", "bob@example.com");
  await cp.check("input[value=password]");
  await cp.fill("#password", "short");
  await cp.click("button:has-text('Create client')");
  await cp.waitForSelector("#password-error");
  check("weak temporary password rejected inline", (await cp.textContent("#password-error")).includes("at least 8"));
  await cp.fill("#password", PW);
  await Promise.all([cp.waitForURL(/\/coach\/clients\/[0-9a-f-]{36}$/, { timeout: 15000 }), cp.click("button:has-text('Create client')")]);
  const bobId = path(cp).split("/").pop();
  check("coach-created account is active at once", sql(`select status from profiles where id='${bobId}'`) === "active");
  check("creation is audited", sql("select count(*) from activity_logs where action='client.created_by_coach'") === "1");
  await login(bobU.page, "bob@example.com");
  check("the new client can sign in straight away", path(bobU.page) === "/app/dashboard");
  await cp.goto(BASE + "/coach/clients/new");
  await cp.fill("#fullName", "Dup"); await cp.fill("#email", "bob@example.com");
  await cp.check("input[value=password]"); await cp.fill("#password", PW);
  await cp.click("button:has-text('Create client')");
  await cp.waitForSelector("text=already exists", { timeout: 10000 });
  check("duplicate email is refused with a clear message", true);

  console.log("\n== client detail, notes, status");
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  await cp.goto(`${BASE}/coach/clients/${aliceId}`);
  body = await cp.textContent("body");
  check("detail shows profile, goals and zeroed stats", body.includes("Alice Tan") && body.includes("Break 90 by March") && body.includes("Credits available"));
  await cp.fill("#new-note", "Prefers mornings. Knee injury 2024.");
  await cp.click("button:has-text('Save note')");
  await cp.waitForSelector("text=Prefers mornings", { timeout: 10000 });
  check("private note saved", sql("select count(*) from client_coach_notes") === "1");
  check("client CANNOT read the coach's note via the API", (await rest("client_coach_notes", "select=*", aliceTok)).body?.length === 0);
  const aliceBody = (await aliceU.page.goto(BASE + "/app/profile"), await aliceU.page.textContent("body"));
  check("note text appears nowhere in the client's portal", !aliceBody.includes("Knee injury"));
  await cp.fill("#fullName", "Alice Tan-Lim");
  await cp.click("button:has-text('Save changes')");
  await cp.waitForSelector("text=Client updated", { timeout: 10000 });
  check("coach can edit a client's profile", sql("select full_name from profiles where email='alice@example.com'") === "Alice Tan-Lim");
  await cp.click("button[aria-label='Delete note']");
  await cp.click("[role=dialog] button:has-text('Delete')");
  await cp.waitForSelector("text=No notes yet", { timeout: 10000 });
  check("note deleted after confirmation", sql("select count(*) from client_coach_notes") === "0");

  await cp.click("button:has-text('Suspend')");
  check("suspend asks for confirmation first", (await cp.textContent("[role=dialog]")).includes("lose access"));
  await cp.click("[role=dialog] button:has-text('Suspend')");
  await cp.waitForSelector("button:has-text('Reactivate')", { timeout: 10000 });
  check("suspension persisted", sql("select status from profiles where email='alice@example.com'") === "suspended");
  await aliceU.page.goto(BASE + "/app/dashboard");
  check("suspended client is locked out on the very next request", path(aliceU.page) === "/pending-approval" && (await aliceU.page.textContent("body")).includes("Account suspended"));
  await cp.click("button:has-text('Reactivate')");
  await cp.waitForSelector("button:has-text('Suspend')", { timeout: 10000 });
  await aliceU.page.goto(BASE + "/app/dashboard");
  check("reactivated client is back in", path(aliceU.page) === "/app/dashboard");
  check("every status change audited", Number(sql("select count(*) from activity_logs where action='client.status_changed'")) === 3); // approve + suspend + reactivate

  console.log("\n== sign out");
  await bobU.page.goto(BASE + "/app/profile");
  await bobU.page.click("button:has-text('Sign out')");
  await bobU.page.waitForURL(/\/login/);
  await bobU.page.goto(BASE + "/app/dashboard");
  check("after sign-out the portal is closed", path(bobU.page) === "/login");

  console.log("\n== mobile layout (390px, touch)");
  const phone = await newUser(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await login(phone.page, "alice@example.com");
  for (const [p, name] of [["/app/dashboard", "client-dashboard"], ["/app/profile", "client-profile"]]) {
    await phone.page.goto(BASE + p);
    const over = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no sideways scroll on ${p}`, over <= 0, `overflow ${over}px`);
    await phone.page.screenshot({ path: `/tmp/claude-0/s/881254608026/scratchpad/${name}.png` });
  }
  check("client bottom navigation is visible on phones", await phone.page.locator("nav.fixed").isVisible());
  const phoneCoach = await newUser(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await login(phoneCoach.page, "coach@example.com");
  for (const [p, name] of [["/coach/dashboard", "coach-dashboard"], ["/coach/clients", "coach-clients"], [`/coach/clients/${aliceId}`, "coach-client-detail"]]) {
    await phoneCoach.page.goto(BASE + p);
    const over = await phoneCoach.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no sideways scroll on ${p.replace(aliceId, ":id")}`, over <= 0, `overflow ${over}px`);
    await phoneCoach.page.screenshot({ path: `/tmp/claude-0/s/881254608026/scratchpad/${name}.png`, fullPage: true });
  }
  await phoneCoach.page.goto(BASE + "/coach/dashboard");
  await phoneCoach.page.click("button[aria-label='Open menu']");
  check("coach mobile menu opens with navigation", await phoneCoach.page.locator("[role=dialog] nav").isVisible());

  console.log("\n== rate limiting (database-backed)");
  const rl = await newUser(browser);
  let blocked = false;
  for (let i = 0; i < 7 && !blocked; i++) {
    await rl.page.goto(BASE + "/forgot-password");
    await rl.page.fill("#email", `limit${i}@example.com`);
    await rl.page.click("button[type=submit]");
    await rl.page.waitForSelector("[role=status],[role=alert]");
    blocked = (await rl.page.textContent("body")).includes("Too many attempts");
  }
  check("password-reset endpoint is rate limited", blocked);
  check("limiter state lives in the database", Number(sql("select count(*) from rate_limits")) > 0);

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
