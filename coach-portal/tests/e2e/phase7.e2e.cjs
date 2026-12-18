// End-to-end test of phase 7 (drills, practice, notifications) against the real mini-Supabase stack.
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


const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const MP4 = Buffer.from([0, 0, 0, 0x20, ...ascii("ftypisom"), 0, 0, 2, 0, ...ascii("isomiso2mp41"), ...Array(2000).fill(7)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, ...Array(500).fill(1), 0xff, 0xd9]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>" + "x".repeat(200));
const STORAGE = `${API}/storage/v1`;
const objStatus = async (path, token, bucket = "swing-media") => {
  const r = await fetch(`${STORAGE}/object/sign/${bucket}/${path}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.signedURL) return { signed: false, status: r.status };
  const g = await fetch(`${STORAGE}${j.signedURL}`);
  return { signed: true, status: g.status, bytes: (await g.arrayBuffer()).byteLength };
};


const unreadOf = (uid) => Number(sql(`select count(*) from notifications where user_id='${uid}' and read_at is null`));

(async () => {
  const browser = await chromium.launch();
  console.log("\n== setup");
  await createUser("coach@example.com", "Iqbal Yusoff"); await createUser("alice@example.com", "Alice Tan"); await createUser("bob@example.com", "Bob Lim");
  sql("select app_private.promote_to_coach('coach@example.com')");
  sql("update profiles set status='active' where email in ('alice@example.com','bob@example.com')");
  const coachU = await newUser(browser), aliceU = await newUser(browser), bobU = await newUser(browser);
  await login(coachU.page, "coach@example.com"); await login(aliceU.page, "alice@example.com"); await login(bobU.page, "bob@example.com");
  const cp = coachU.page, ap = aliceU.page, bp = bobU.page;
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  const coachId = sql("select id from profiles where email='coach@example.com'");
  const aliceTok = await tokenFor("alice@example.com"), bobTok = await tokenFor("bob@example.com"), coachTok = await tokenFor("coach@example.com");
  const api = (path, tok, init = {}) => fetch(`${API}/rest/v1/${path}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${tok}`, "content-type": "application/json", ...(init.headers || {}) } });

  console.log("\n== empty states");
  await cp.goto(BASE + "/coach/drills");
  check("coach library starts empty", await has(cp, "No drills yet"));
  await ap.goto(BASE + "/app/practice");
  check("client sees an honest empty practice list", await has(ap, "Nothing to practise right now"));
  await ap.goto(BASE + "/app/notifications");
  check("client sees an empty notifications list", await has(ap, "No notifications yet"));

  console.log("\n== creating a drill");
  await cp.goto(BASE + "/coach/drills/new");
  await cp.waitForSelector("#dr-title");
  const save = cp.getByRole("button", { name: "Create drill" });
  await cp.waitForFunction(() => !document.querySelector("form button[type=submit]")?.hasAttribute("disabled"));
  await save.click();
  check("a drill needs a name", await toast(cp, "Give the drill a name") || await has(cp, "Give the drill a name"));
  await cp.fill("#dr-title", "Gate drill"); await cp.fill("#dr-reps", "2.5");
  await save.click();
  check("repetitions must be a whole number", await has(cp, "enter a whole number"));
  await cp.fill("#dr-desc", "Roll putts through two tees."); await cp.fill("#dr-instr", "1. Set two tees a ball width apart.\n2. Roll 20 putts through the gate.");
  await cp.fill("#dr-reps", "20"); await cp.fill("#dr-min", "10");
  await save.click();
  await cp.waitForURL((u) => /^\/coach\/drills\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 });
  const drillId = path(cp).split("/").pop();
  check("drill stored with numbers", sql(`select title||'|'||repetitions||'|'||duration_minutes||'|'||active from drills where id='${drillId}'`) === "Gate drill|20|10|true");
  check("created_by is the coach", sql(`select created_by='${coachId}' from drills where id='${drillId}'`) === "t");
  await cp.waitForSelector("#dr-title");
  await cp.fill("#dr-title", "Gate drill (putting)");
  await cp.getByRole("button", { name: "Save drill" }).click();
  check("editing saves", await toast(cp, "Drill saved"));
  check("title updated", sql(`select title from drills where id='${drillId}'`) === "Gate drill (putting)");

  console.log("\n== demo video through real Storage");
  await cp.waitForSelector("#drill-video:not([disabled])");
  await cp.setInputFiles("#drill-video", { name: "photo.jpg", mimeType: "image/jpeg", buffer: JPG });
  check("a photo is refused in the browser", await has(cp, "Use an MP4, MOV or WebM video"));
  await cp.setInputFiles("#drill-video", { name: "evil.mp4", mimeType: "video/mp4", buffer: HTML });
  await cp.getByRole("button", { name: "Upload" }).click();
  check("HTML disguised as MP4 is refused", await toast(cp, "not a supported video"));
  await cp.waitForTimeout(500);
  check("nothing recorded and the stray object was removed", sql(`select video_path is null from drills where id='${drillId}'`) === "t" && sql(`select count(*) from storage.objects where bucket_id='drill-media'`) === "0");
  await cp.setInputFiles("#drill-video", { name: "demo.mp4", mimeType: "video/mp4", buffer: MP4 });
  await cp.getByRole("button", { name: "Upload" }).click();
  check("real video upload succeeds", await toast(cp, "Demo video added"));
  const vpath = sql(`select video_path from drills where id='${drillId}'`);
  check("stored under the drill's folder", new RegExp(`^${drillId}/[0-9a-f-]{36}\\.mp4$`).test(vpath), vpath);
  check("the coach page shows a player", await cp.waitForSelector("video", { timeout: 8000 }).then(() => true, () => false));
  const old = vpath;
  await cp.waitForSelector("#drill-video:not([disabled])");
  await cp.setInputFiles("#drill-video", { name: "demo2.mp4", mimeType: "video/mp4", buffer: Buffer.concat([MP4, Buffer.from([1, 2, 3])]) });
  await cp.getByRole("button", { name: "Upload" }).click();
  await toast(cp, "Demo video added");
  await cp.waitForTimeout(500);
  check("replacing swaps the file and deletes the old object", sql(`select video_path<>'${old}' from drills where id='${drillId}'`) === "t" && sql(`select count(*) from storage.objects where bucket_id='drill-media'`) === "1");
  const vpath2 = sql(`select video_path from drills where id='${drillId}'`);

  console.log("\n== storage privacy before assignment");
  check("client without the drill cannot sign its video", !(await objStatus(vpath2, aliceTok, "drill-media")).signed);
  check("anonymous cannot read it", !(await fetch(`${STORAGE}/object/drill-media/${vpath2}`)).ok);
  check("the coach can", (await objStatus(vpath2, coachTok, "drill-media")).status === 200);
  check("client cannot list drills through the API", (await (await api("drills?select=id", aliceTok)).json()).length === 0);

  console.log("\n== assigning");
  await cp.getByRole("heading", { name: "Assign to a client" }).waitFor();
  await cp.selectOption(`#ad-client-${drillId}`, aliceId);
  await cp.fill(`#ad-note-${drillId}`, "Focus on a slow takeaway");
  await cp.fill(`#ad-due-${drillId}`, dateKL(3));
  await cp.getByRole("button", { name: "Assign drill" }).click();
  check("assigned", await toast(cp, "Drill assigned"));
  const cd = sql(`select id from client_drills where client_id='${aliceId}' and drill_id='${drillId}'`);
  check("assignment stored with due date and note", sql(`select due_date::text||'|'||coach_note||'|'||status from client_drills where id='${cd}'`) === `${dateKL(3)}|Focus on a slow takeaway|assigned`);
  check("client notified", sql(`select count(*) from notifications where user_id='${aliceId}' and type='drill_assigned'`) === "1");
  await cp.selectOption(`#ad-client-${drillId}`, aliceId);
  await cp.getByRole("button", { name: "Assign drill" }).click();
  check("assigning the same open drill twice is refused", await toast(cp, "already has that drill"));
  check("still one assignment", sql(`select count(*) from client_drills where client_id='${aliceId}'`) === "1");

  console.log("\n== isolation");
  check("another client cannot see the assignment or drill", (await (await api("client_drills?select=id", bobTok)).json()).length === 0 && (await (await api("drills?select=id", bobTok)).json()).length === 0);
  check("another client cannot sign the demo video", !(await objStatus(vpath2, bobTok, "drill-media")).signed);
  await bp.goto(BASE + `/app/practice/${cd}`);
  const bt = (await bp.textContent("body")).toLowerCase();
  check("another client cannot open the drill page", bt.includes("not found") || bt.includes("could not be found") || bt.includes("404"));
  const r1 = await api("rpc/complete_drill", bobTok, { method: "POST", body: JSON.stringify({ p_client_drill: cd }) });
  check("another client cannot complete it", !r1.ok && sql(`select status from client_drills where id='${cd}'`) === "assigned");
  check("the assigned client CAN sign the video", (await objStatus(vpath2, aliceTok, "drill-media")).status === 200);

  console.log("\n== client: notifications and practice");
  await ap.goto(BASE + "/app/dashboard");
  check("the top navigation shows the unread count", await ap.locator("header nav a[href='/app/notifications']").innerText().then((t) => /1/.test(t), () => false));
  await ap.goto(BASE + "/app/notifications");
  check("the assignment is listed as unread", (await has(ap, "New practice drill")) && (await ap.textContent("main")).includes("(unread)"));
  await ap.getByRole("link", { name: /New practice drill/ }).click();
  await ap.waitForURL((u) => u.pathname === `/app/practice/${cd}`, { timeout: 10000 });
  check("clicking it opens the drill", await has(ap, "Gate drill (putting)"));
  await ap.waitForTimeout(800);
  check("...and marks it read", unreadOf(aliceId) === 0);
  const txt = await ap.textContent("main");
  check("drill page shows instructions, coach note and numbers", txt.includes("Roll 20 putts through the gate") && txt.includes("Focus on a slow takeaway") && txt.includes("20 reps") && txt.includes("10 min"));
  await ap.waitForSelector("video");
  const src = await ap.locator("video").getAttribute("src");
  check("demo video uses a signed URL", /\/object\/sign\/drill-media\/.+\?token=/.test(src || ""), src);
  await ap.goto(BASE + "/app/practice");
  check("practice list shows it under To do with its due date", (await has(ap, "Gate drill (putting)")) && (await ap.textContent("main")).includes("Due"));
  const direct = await api(`client_drills?id=eq.${cd}`, aliceTok, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "completed", completed_at: new Date().toISOString() }) });
  check("a client cannot mark it done by writing the table directly", (await direct.json()).length === 0 && sql(`select status from client_drills where id='${cd}'`) === "assigned");
  await ap.goto(BASE + `/app/practice/${cd}`);
  await ap.waitForSelector("#cd-feedback");
  await ap.waitForFunction(() => !document.querySelector("#cd-feedback")?.closest("form")?.querySelector("button[type=submit]")?.hasAttribute("disabled"));
  await ap.fill("#cd-feedback", "Hit 16 of 20, left side was hard");
  await ap.getByRole("button", { name: "Mark as done" }).click();
  check("marked done", await toast(ap, "Marked as done"));
  check("status, time and feedback stored", sql(`select status||'|'||(completed_at is not null)||'|'||client_feedback from client_drills where id='${cd}'`) === "completed|true|Hit 16 of 20, left side was hard");
  check("the coach was notified once", sql(`select count(*) from notifications where user_id='${coachId}' and type='drill_completed'`) === "1");
  await ap.reload();
  check("the page now shows it as done and the form is gone", (await has(ap, "Done")) && (await ap.locator("#cd-feedback").count()) === 0 && (await ap.textContent("main")).includes("Hit 16 of 20"));
  await ap.goto(BASE + "/app/practice");
  check("it moved to Completed", (await has(ap, "Completed")) && (await ap.textContent("main")).includes("Nothing to practise right now"));
  const again = await api("rpc/complete_drill", aliceTok, { method: "POST", body: JSON.stringify({ p_client_drill: cd, p_feedback: "second" }) });
  check("completing again changes nothing", again.ok && sql(`select client_feedback from client_drills where id='${cd}'`) === "Hit 16 of 20, left side was hard" && sql(`select count(*) from notifications where type='drill_completed'`) === "1");

  console.log("\n== coach: notifications and completions");
  await cp.goto(BASE + "/coach/notifications");
  check("coach sees the completion, unread", (await has(cp, "Drill completed")) && (await cp.textContent("main")).includes("(unread)"));
  check("the sidebar shows an unread badge", await cp.locator("aside a[href='/coach/notifications']").innerText().then((t) => /1/.test(t), () => false));
  await cp.getByRole("link", { name: /Drill completed/ }).click();
  await cp.waitForURL((u) => u.pathname === "/coach/drills" && u.searchParams.get("tab") === "done", { timeout: 10000 });
  check("it leads to the completed list with the client's feedback", (await has(cp, "Hit 16 of 20")) && (await cp.textContent("main")).includes("Alice Tan"));
  await cp.waitForTimeout(600);
  check("opening it marked it read", unreadOf(coachId) === 0);
  sql(`select app_private.notify('${coachId}','booking_new','Test one','body','booking',null)`);
  sql(`select app_private.notify('${coachId}','booking_new','Test two','body',null,null)`);
  await cp.goto(BASE + "/coach/notifications?filter=unread");
  check("unread filter lists only unread", (await has(cp, "Test two")) && (await has(cp, "Test one")));
  await cp.getByRole("button", { name: "Mark all as read" }).click();
  check("mark all as read", await toast(cp, "All caught up"));
  check("nothing is left unread", unreadOf(coachId) === 0);
  await cp.reload();
  check("the unread filter now says all caught up", await has(cp, "You are all caught up"));
  const bobRead = await api(`notifications?user_id=eq.${aliceId}&select=id`, bobTok);
  check("another user cannot read someone else's notifications", (await bobRead.json()).length === 0);

  console.log("\n== coach: client page and assignments");
  sql("insert into drills (title, instructions) values ('Tempo drill', 'Count 3 on the way back, 1 on the way down')");
  await cp.goto(BASE + `/coach/clients/${aliceId}`);
  check("client page lists the completed drill with feedback", (await has(cp, "Practice drills")) && (await cp.textContent("main")).includes("Hit 16 of 20"));
  await cp.waitForSelector(`#ad-drill-${aliceId}`);
  await cp.selectOption(`#ad-drill-${aliceId}`, { label: "Tempo drill" });
  await cp.getByRole("button", { name: "Assign drill" }).click();
  check("assigning from the client page works", await toast(cp, "Drill assigned"));
  check("two assignments now", sql(`select count(*) from client_drills where client_id='${aliceId}'`) === "2");
  await cp.getByRole("button", { name: "Remove assignment" }).first().click();
  await cp.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  check("a to-do drill can be taken back", await toast(cp, "Assignment removed"));
  check("only the completed one remains", sql(`select status from client_drills where client_id='${aliceId}'`) === "completed");
  check("a completed drill has no remove button", await cp.waitForFunction(() => !document.querySelector("button[aria-label='Remove assignment']"), null, { timeout: 8000 }).then(() => true, () => false));
  const del = await api(`client_drills?id=eq.${cd}`, coachTok, { method: "GET" });
  check("history is intact", (await del.json()).length === 1);

  console.log("\n== archive, restore, delete");
  await cp.goto(BASE + `/coach/drills/${drillId}`);
  await cp.getByRole("button", { name: "Delete" }).first().click();
  await cp.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  check("a drill that has been assigned cannot be deleted", await toast(cp, "kept for their history"));
  check("it still exists", sql(`select count(*) from drills where id='${drillId}'`) === "1");
  await cp.getByRole("button", { name: "Archive" }).click();
  check("archived", await toast(cp, "Drill archived"));
  await cp.goto(BASE + "/coach/drills?tab=archived");
  check("shows in the Archived tab", await has(cp, "Gate drill (putting)"));
  await cp.goto(BASE + "/coach/drills");
  check("...and not in the library", (await has(cp, "Tempo drill")) && !(await cp.textContent("main")).includes("Gate drill (putting)"));
  await cp.goto(BASE + `/coach/clients/${aliceId}`);
  await cp.waitForSelector(`#ad-drill-${aliceId}`);
  check("an archived drill is not offered for assigning", (await cp.locator(`#ad-drill-${aliceId} option`, { hasText: "Gate drill" }).count()) === 0);
  await ap.goto(BASE + `/app/practice/${cd}`);
  check("the client keeps their completed history", await has(ap, "Gate drill (putting)"));
  await cp.goto(BASE + `/coach/drills/${drillId}`);
  await cp.getByRole("button", { name: "Restore" }).click();
  check("restored", await toast(cp, "Drill restored"));
  const tempoId = sql("select id from drills where title='Tempo drill'");
  await cp.goto(BASE + `/coach/drills/${tempoId}`);
  await cp.getByRole("button", { name: "Delete" }).first().click();
  await cp.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await cp.waitForURL((u) => u.pathname === "/coach/drills", { timeout: 10000 });
  check("a never-assigned drill can be deleted", sql(`select count(*) from drills where id='${tempoId}'`) === "0");
  await cp.goto(BASE + `/coach/drills/${drillId}`);
  await cp.getByRole("button", { name: "Remove video" }).click();
  await cp.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  check("removing the video clears the path", await toast(cp, "Demo video removed") && sql(`select video_path is null from drills where id='${drillId}'`) === "t");
  await cp.waitForTimeout(400);
  check("and deletes the object", sql(`select count(*) from storage.objects where bucket_id='drill-media'`) === "0");

  console.log("\n== access control");
  for (const p of ["/coach/drills", "/coach/drills/new", `/coach/drills/${drillId}`, "/coach/notifications"]) {
    await ap.goto(BASE + p);
    check(`client cannot open ${p}`, path(ap) === "/app/dashboard", path(ap));
  }
  for (const p of ["/app/practice", "/app/notifications"]) {
    await cp.goto(BASE + p);
    check(`coach is not served the client page ${p}`, path(cp) === "/coach/dashboard", path(cp));
  }
  const mk = await api("drills", aliceTok, { method: "POST", body: JSON.stringify({ title: "mine" }) });
  check("a client cannot create a drill through the API", !mk.ok);
  const asg = await api("client_drills", aliceTok, { method: "POST", body: JSON.stringify({ client_id: aliceId, drill_id: drillId }) });
  check("a client cannot assign themselves a drill", !asg.ok);
  const forge = await api("notifications", aliceTok, { method: "POST", body: JSON.stringify({ user_id: coachId, type: "x", title: "forged" }) });
  check("a client cannot forge a notification", !forge.ok);

  console.log("\n== mobile layout");
  const mobA = await newUser(browser, { viewport: { width: 390, height: 844 }, isMobile: true });
  await login(mobA.page, "alice@example.com");
  sql(`insert into client_drills (client_id, drill_id, due_date) values ('${aliceId}','${drillId}', current_date - 1)`);
  const mp = mobA.page;
  await mp.goto(BASE + "/app/practice"); await mp.waitForTimeout(1000);
  check("client bottom bar fits: five items + More", (await mp.locator("nav[aria-label=Main].fixed li").count()) === 6, String(await mp.locator("nav[aria-label=Main].fixed li").count()));
  check("an overdue drill is flagged", await has(mp, "Overdue"));
  await mp.getByRole("button", { name: "More" }).click();
  check("More lists Packages, Payments and Profile", (await mp.getByRole("dialog").getByRole("link").allTextContents()).join(",") === "Packages,Payments,Profile");
  await mp.keyboard.press("Escape");
  const newCd = sql(`select id from client_drills where client_id='${aliceId}' and status='assigned'`);
  for (const p of ["/app/practice", `/app/practice/${newCd}`, "/app/notifications", "/app/dashboard"]) {
    await mp.goto(BASE + p); await mp.waitForTimeout(1000);
    check(`client ${p.replace(newCd, "[id]")} has no sideways scroll at 390px`, await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await mp.goto(BASE + `/app/practice/${newCd}`); await mp.waitForTimeout(800);
  await mp.screenshot({ path: "/tmp/claude-0/s/881254608026/scratchpad/p7-client-drill.png", fullPage: true });
  await mp.goto(BASE + "/app/practice"); await mp.waitForTimeout(800);
  await mp.screenshot({ path: "/tmp/claude-0/s/881254608026/scratchpad/p7-client-practice.png" });
  const mobC = await newUser(browser, { viewport: { width: 390, height: 844 }, isMobile: true });
  await login(mobC.page, "coach@example.com");
  for (const p of ["/coach/drills", "/coach/drills?tab=done", "/coach/drills/new", `/coach/drills/${drillId}`, "/coach/notifications", `/coach/clients/${aliceId}`]) {
    await mobC.page.goto(BASE + p); await mobC.page.waitForTimeout(1000);
    check(`coach ${p.replace(drillId, "[id]").replace(aliceId, "[id]")} has no sideways scroll at 390px`, await mobC.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await mobC.page.goto(BASE + `/coach/drills/${drillId}`); await mobC.page.waitForTimeout(800);
  await mobC.page.screenshot({ path: "/tmp/claude-0/s/881254608026/scratchpad/p7-coach-drill.png", fullPage: true });

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
