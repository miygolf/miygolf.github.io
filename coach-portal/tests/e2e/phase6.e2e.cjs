// End-to-end test of phase 6 (lessons, private notes, swing media on real Storage) against the real mini-Supabase stack.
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

(async () => {
  const browser = await chromium.launch();
  console.log("\n== setup");
  await createUser("coach@example.com", "Iqbal Yusoff"); await createUser("alice@example.com", "Alice Tan"); await createUser("bob@example.com", "Bob Lim");
  sql("select app_private.promote_to_coach('coach@example.com')");
  sql("update profiles set status='active' where email in ('alice@example.com','bob@example.com')");
  sql("insert into locations (name) values ('Xpark PJ South')");
  const coachU = await newUser(browser), aliceU = await newUser(browser), bobU = await newUser(browser);
  await login(coachU.page, "coach@example.com"); await login(aliceU.page, "alice@example.com"); await login(bobU.page, "bob@example.com");
  const cp = coachU.page, ap = aliceU.page, bp = bobU.page;
  const aliceId = sql("select id from profiles where email='alice@example.com'");
  const aliceTok = await tokenFor("alice@example.com"), bobTok = await tokenFor("bob@example.com"), coachTok = await tokenFor("coach@example.com");

  console.log("\n== empty states");
  await ap.goto(BASE + "/app/lessons");
  check("client with no lessons sees an honest empty state", await has(ap, "No lesson reports yet"));
  await cp.goto(BASE + "/coach/lessons");
  check("coach sees nothing waiting", await has(cp, "No reports waiting"));

  console.log("\n== creating a lesson record");
  await cp.goto(BASE + "/coach/lessons/new");
  await cp.waitForSelector("#nl-client");
  const create = cp.getByRole("button", { name: "Create lesson record" });
  await create.click();
  check("choosing no client is refused", await toast(cp, "Invalid selection") || await toast(cp, "Choose a client"));
  await cp.selectOption("#nl-client", aliceId);
  await create.click();
  await cp.waitForURL((u) => /^\/coach\/lessons\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 });
  const lessonId = path(cp).split("/").pop();
  check("lesson is created as an unpublished draft for that client", sql(`select client_id='${aliceId}' and published_at is null from lessons where id='${lessonId}'`) === "t");

  console.log("\n== report: save and publish rules");
  await cp.waitForSelector("#technicalObservations");
  await cp.getByRole("button", { name: "Publish to client" }).click();
  check("cannot publish an empty report", await toast(cp, "Write at least one section"));
  check("still a draft", sql(`select published_at is null from lessons where id='${lessonId}'`) === "t");
  await cp.fill("#technicalObservations", "Club path is too steep from the top.");
  await cp.fill("#strengths", "Great tempo.");
  await cp.fill("#improvementAreas", "Weight shift.");
  await cp.fill("#nextSessionGoals", "Half swings with a pause at the top.");
  await cp.fill("#privateNotes", "SECRET-COACH-NOTE: nervous about the tournament, go easy.");
  await cp.getByRole("button", { name: "Save report" }).click();
  check("report saved", await toast(cp, "Report saved"));
  check("client-visible text stored on the lesson", sql(`select strengths from lessons where id='${lessonId}'`) === "Great tempo.");
  check("private note stored in the coach-only table", sql(`select notes from lesson_private_notes where lesson_id='${lessonId}'`).startsWith("SECRET-COACH-NOTE"));
  check("the private note is NOT on the lesson row", !sql(`select to_jsonb(l)::text from lessons l where id='${lessonId}'`).includes("SECRET"));

  console.log("\n== client sees nothing before publishing");
  await ap.goto(BASE + "/app/lessons");
  check("draft is not listed", await has(ap, "No lesson reports yet"));
  await ap.goto(BASE + `/app/lessons/${lessonId}`);
  check("draft page is not found", (await ap.textContent("body")).toLowerCase().includes("could not be found") || (await ap.textContent("body")).includes("404") || (await ap.textContent("body")).toLowerCase().includes("not found"));
  let r = await fetch(`${API}/rest/v1/lessons?select=id`, { headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}` } });
  check("API: client cannot read the draft", (await r.json()).length === 0);

  console.log("\n== swing media upload through real Storage");
  await cp.goto(BASE + `/coach/lessons/${lessonId}`);
  await cp.waitForSelector("#media-file:not([disabled])");
  await cp.setInputFiles("#media-file", { name: "swing.mp4", mimeType: "video/mp4", buffer: MP4 });
  await cp.selectOption("#media-view", "down_the_line");
  await cp.fill("#media-caption", "7-iron, top of backswing");
  await cp.getByRole("button", { name: "Upload" }).click();
  check("video upload succeeds", await toast(cp, "Video added"));
  const vrow = sql(`select kind||'|'||view_label||'|'||mime_type||'|'||size_bytes||'|'||caption from lesson_media where lesson_id='${lessonId}'`);
  check("row records kind, angle, detected type, size and caption", vrow === `video|down_the_line|video/mp4|${MP4.length}|7-iron, top of backswing`, vrow);
  const vpath = sql(`select storage_path from lesson_media where lesson_id='${lessonId}' and kind='video'`);
  check("object path is <client>/<lesson>/<uuid>.mp4", new RegExp(`^${aliceId}/${lessonId}/[0-9a-f-]{36}\\.mp4$`).test(vpath), vpath);
  check("the video appears in the gallery with a player", await cp.locator("video").count() === 1);
  await cp.setInputFiles("#media-file", { name: "grip.jpg", mimeType: "image/jpeg", buffer: JPG });
  await cp.getByRole("button", { name: "Upload" }).click();
  check("photo upload succeeds", await toast(cp, "Photo added"));
  check("two files recorded", sql(`select count(*) from lesson_media where lesson_id='${lessonId}'`) === "2");
  const ppath = sql(`select storage_path from lesson_media where lesson_id='${lessonId}' and kind='photo'`);

  console.log("\n== bad uploads are refused");
  // 1) a file that claims to be a video but is HTML
  await cp.setInputFiles("#media-file", { name: "evil.mp4", mimeType: "video/mp4", buffer: HTML });
  await cp.getByRole("button", { name: "Upload" }).click();
  check("HTML disguised as MP4 is refused", await toast(cp, "not a supported photo or video"));
  check("no row was created for it", sql(`select count(*) from lesson_media where lesson_id='${lessonId}'`) === "2");
  await cp.waitForTimeout(500);
  check("its object was removed from Storage", sql(`select count(*) from storage.objects where bucket_id='swing-media' and name like '${aliceId}/${lessonId}/%'`) === "2");
  // 2) unsupported type chosen in the picker
  await cp.setInputFiles("#media-file", { name: "doc.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 hi") });
  check("PDF is refused in the browser", await has(cp, "Use an MP4, MOV, WebM, JPEG, PNG or WebP file"));
  // 3) direct API misuse: server refuses to sign for a lesson that is not found / HEIC
  const sign = await fetch(`${STORAGE}/object/upload/sign/swing-media/${aliceId}/${lessonId}/${"0".repeat(8)}-0000-0000-0000-000000000000.exe`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json" } });
  check("client cannot obtain an upload URL for swing-media", !sign.ok, String(sign.status));
  const put = await fetch(`${STORAGE}/object/swing-media/${aliceId}/${lessonId}/${"1".repeat(8)}-1111-1111-1111-111111111111.mp4`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "video/mp4" }, body: MP4 });
  check("client cannot write to swing-media directly", !put.ok, String(put.status));
  const bput = await fetch(`${STORAGE}/object/swing-media/${aliceId}/${lessonId}/${"2".repeat(8)}-2222-2222-2222-222222222222.mp4`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${coachTok}`, "content-type": "text/html" }, body: HTML });
  check("even the coach cannot store a type outside the bucket allow-list", !bput.ok, String(bput.status));

  console.log("\n== storage privacy before publishing");
  check("client cannot sign a URL for an unpublished lesson's video", !(await objStatus(vpath, aliceTok)).signed);
  check("another client cannot either", !(await objStatus(vpath, bobTok)).signed);
  check("anonymous cannot read the object", !(await fetch(`${STORAGE}/object/swing-media/${vpath}`)).ok);
  check("anonymous cannot read via the public URL form", !(await fetch(`${STORAGE}/object/public/swing-media/${vpath}`)).ok);
  const coachGet = await objStatus(vpath, coachTok);
  check("the coach can", coachGet.signed && coachGet.status === 200 && coachGet.bytes === MP4.length);

  console.log("\n== publishing");
  await cp.goto(BASE + `/coach/lessons/${lessonId}`);
  await cp.getByRole("button", { name: "Publish to client" }).waitFor();
  await cp.getByRole("button", { name: "Publish to client" }).click();
  check("published", await toast(cp, "Published. The client can now see"));
  check("published_at is set", sql(`select published_at is not null from lessons where id='${lessonId}'`) === "t");
  check("the client was notified once", sql(`select count(*) from notifications where user_id='${aliceId}' and type='lesson_published'`) === "1");

  console.log("\n== client view after publishing");
  await ap.goto(BASE + "/app/lessons");
  check("client lists the lesson", await has(ap, "Half swings with a pause at the top."));
  await ap.getByRole("link", { name: /Next:/ }).first().click();
  await ap.waitForURL((u) => u.pathname === `/app/lessons/${lessonId}`);
  check("client reads the report", (await has(ap, "Club path is too steep from the top.")) && (await ap.textContent("main")).includes("Great tempo."));
  check("private notes are nowhere on the page", !(await ap.content()).includes("SECRET-COACH-NOTE") && !(await ap.content()).includes("nervous about"));
  await ap.waitForSelector("video");
  check("client page shows the video and the photo", (await ap.locator("video").count()) === 1 && (await ap.locator("img[alt*='grip'], img[alt*='photo']").count()) >= 1);
  const vsrc = await ap.locator("video").getAttribute("src");
  check("video src is a short-lived signed URL (token), not a public one", /\/object\/sign\/swing-media\/.+\?token=/.test(vsrc || ""), vsrc);
  const vget = await fetch(vsrc, { headers: { Range: "bytes=0-99" } });
  check("the signed URL streams with range requests", vget.status === 206 || vget.status === 200, String(vget.status));
  check("client can read their own lesson rows through the API", (await (await fetch(`${API}/rest/v1/lessons?select=id,strengths`, { headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}` } })).json()).length === 1);
  check("API: client cannot read private notes", (await (await fetch(`${API}/rest/v1/lesson_private_notes?select=notes`, { headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}` } })).json()).length === 0);
  check("API: client cannot read the column even by embed", !JSON.stringify(await (await fetch(`${API}/rest/v1/lessons?select=*,lesson_private_notes(notes)`, { headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}` } })).json()).includes("SECRET"));
  check("client can sign her own published media", (await objStatus(vpath, aliceTok)).status === 200);

  console.log("\n== isolation between clients");
  await bp.goto(BASE + `/app/lessons/${lessonId}`);
  const btxt = (await bp.textContent("body")).toLowerCase();
  check("another client cannot open the lesson page", btxt.includes("not found") || btxt.includes("could not be found") || btxt.includes("404"));
  check("...and sees no lessons", await (async () => { await bp.goto(BASE + "/app/lessons"); return has(bp, "No lesson reports yet"); })());
  check("another client cannot sign the media", !(await objStatus(vpath, bobTok)).signed && !(await objStatus(ppath, bobTok)).signed);
  check("another client cannot list media rows", (await (await fetch(`${API}/rest/v1/lesson_media?select=id`, { headers: { apikey: ANON, Authorization: `Bearer ${bobTok}` } })).json()).length === 0);
  const lst = await fetch(`${STORAGE}/object/list/swing-media`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${bobTok}`, "content-type": "application/json" }, body: JSON.stringify({ prefix: `${aliceId}/${lessonId}`, limit: 100 }) });
  check("another client cannot list the folder", (await lst.json()).length === 0);

  console.log("\n== client cannot reach coach pages or write");
  for (const p of ["/coach/lessons", "/coach/lessons/new", `/coach/lessons/${lessonId}`]) {
    await ap.goto(BASE + p);
    check(`client cannot open ${p}`, path(ap) === "/app/dashboard", path(ap));
  }
  const up = await fetch(`${API}/rest/v1/lessons?id=eq.${lessonId}`, { method: "PATCH", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json", Prefer: "return=representation" }, body: JSON.stringify({ strengths: "hacked" }) });
  check("client cannot edit a report through the API", (await up.json()).length === 0 && sql(`select strengths from lessons where id='${lessonId}'`) === "Great tempo.");
  const ins = await fetch(`${API}/rest/v1/lesson_media`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${aliceTok}`, "content-type": "application/json" }, body: JSON.stringify({ lesson_id: lessonId, client_id: aliceId, kind: "photo", view_label: "other", storage_path: `${aliceId}/${lessonId}/${"3".repeat(8)}-3333-3333-3333-333333333333.jpg`, mime_type: "image/jpeg", size_bytes: 10 }) });
  check("client cannot add media rows through the API", !ins.ok);

  console.log("\n== unpublishing hides it again");
  await cp.goto(BASE + `/coach/lessons/${lessonId}`);
  await cp.getByRole("button", { name: "Unpublish" }).waitFor();
  await cp.getByRole("button", { name: "Unpublish" }).click();
  check("unpublished", await toast(cp, "Unpublished"));
  await ap.goto(BASE + "/app/lessons");
  check("client no longer lists it", await has(ap, "No lesson reports yet"));
  check("client can no longer sign the media", !(await objStatus(vpath, aliceTok)).signed);
  await cp.getByRole("button", { name: "Publish to client" }).waitFor();
  await cp.getByRole("button", { name: "Publish to client" }).click(); await toast(cp, "Published. The client can now see");
  check("re-publishing does not notify twice", sql(`select count(*) from notifications where user_id='${aliceId}' and type='lesson_published'`) === "1");

  console.log("\n== coach list and deleting media");
  await cp.goto(BASE + "/coach/lessons?tab=published");
  check("published tab lists it with its media count", (await has(cp, "Alice Tan")) && (await cp.textContent("main")).includes("Published"));
  await cp.goto(BASE + "/coach/lessons?tab=drafts");
  check("drafts tab is now empty", await has(cp, "No reports waiting"));
  await cp.goto(BASE + `/coach/lessons/${lessonId}`);
  await cp.getByRole("button", { name: "Delete file" }).first().waitFor();
  await cp.getByRole("button", { name: "Delete file" }).first().click();
  await cp.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  check("file deleted", await toast(cp, "File deleted"));
  check("row removed", sql(`select count(*) from lesson_media where lesson_id='${lessonId}'`) === "1");
  check("object removed from Storage", sql(`select count(*) from storage.objects where bucket_id='swing-media' and name like '${aliceId}/${lessonId}/%'`) === "1");

  console.log("\n== avatars through real Storage (closes the phase 3 gap)");
  await ap.goto(BASE + "/app/profile");
  await ap.waitForSelector("input[aria-label='Choose a profile photo']", { state: "attached" });
  await ap.setInputFiles("input[aria-label='Choose a profile photo']", { name: "me.jpg", mimeType: "image/jpeg", buffer: JPG });
  check("avatar upload reports success", await toast(ap, "photo"));
  await ap.waitForTimeout(800);
  check("avatar object exists in Storage", Number(sql(`select count(*) from storage.objects where bucket_id='avatars' and name like '${aliceId}/%'`)) >= 1);
  check("profile points at it", sql(`select avatar_path is not null from profiles where id='${aliceId}'`) === "t");

  console.log("\n== mobile layout");
  const mob = await newUser(browser, { viewport: { width: 390, height: 844 }, isMobile: true });
  await login(mob.page, "coach@example.com");
  for (const p of ["/coach/lessons", "/coach/lessons/new", `/coach/lessons/${lessonId}`]) {
    await mob.page.goto(BASE + p); await mob.page.waitForTimeout(1200);
    check(`coach ${p.replace(lessonId, "[id]")} has no sideways scroll at 390px`, await mob.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await mob.page.goto(BASE + `/coach/lessons/${lessonId}`); await mob.page.waitForTimeout(800);
  await mob.page.screenshot({ path: "/tmp/claude-0/s/881254608026/scratchpad/p6-coach-lesson.png", fullPage: true });
  const mobA = await newUser(browser, { viewport: { width: 390, height: 844 }, isMobile: true });
  await login(mobA.page, "alice@example.com");
  for (const p of ["/app/lessons", `/app/lessons/${lessonId}`]) {
    await mobA.page.goto(BASE + p); await mobA.page.waitForTimeout(1200);
    check(`client ${p.replace(lessonId, "[id]")} has no sideways scroll at 390px`, await mobA.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await mobA.page.screenshot({ path: "/tmp/claude-0/s/881254608026/scratchpad/p6-client-lesson.png", fullPage: true });

  await browser.close();
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
