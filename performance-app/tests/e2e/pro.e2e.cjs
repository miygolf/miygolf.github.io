// NGShot Pro in the browser: locked, opened with a code, free for the owner's students, coach's tools closed without it.
const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
(async () => {
  reset();
  sql("delete from ng_owners; delete from ng_codes");
  const owner = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const two = await signUp("coach2@example.com", "Coach Two", "coach");
  const alice = await signUp("alice@example.com", "Alice Tan");
  const bob = await signUp("bob@example.com", "Bob Lee");
  sql(`insert into coach_codes (coach_id, code) values ('${owner.id}', 'QBAL22')`);
  const track = [{ lie: "T", dist: 350, club: "D" }, { lie: "F", dist: 130, club: "8i" }, { lie: "G", dist: 6, club: "PT" }, { lie: "G", dist: 0.5, club: "PT" }];
  const id = "10000000-0000-4000-8000-0000000000";
  const seed = (u, n) => {
    const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokes: 4, putts: 2, fairway: "hit", gir: null, track }));
    const at = new Date(Date.now() - 86400000).toISOString();
    const r = { id: id + n, courseName: "Kelab Golf Ujian", courseId: null, holesCount: 18, playedAt: at, status: "complete", holes, updatedAt: at };
    sql(`insert into rounds (id, user_id, data, played_at, status, deleted, updated_at) values ('${r.id}', '${u}', '${JSON.stringify(r)}', '${at}', 'complete', false, '${at}')`);
  };
  seed(alice.id, "01"); seed(bob.id, "02");
  const errors = [];
  const b = await chromium.launch();
  const mk = async (email) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOT_DIR ? 2 : 1 }); const p = await c.newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept()); await login(p, email); return p; };
  // Headings are shown in capitals, so words are compared without case.
  const words = (s) => Object.assign(new String(s), { includes: (x) => s.toLowerCase().includes(x.toLowerCase()) });
  const text = async (p) => words((await p.locator("main").innerText()).replace(/\s+/g, " "));
  const go = async (p, path, wait) => { await p.goto(BASE + path); await p.waitForSelector(wait); return text(p); };
  let n = 0;
  const shot = async (p, name) => process.env.SHOT_DIR && (await p.waitForTimeout(500), p.screenshot({ path: `${process.env.SHOT_DIR}/pro-${String(++n).padStart(2, "0")}-${name}.png`, fullPage: false }));

  // 1. Not switched on: everything is open
  const bp = await mk("bob@example.com");
  check("off: tracker is open", (await go(bp, "/shots", "text=Rounds with shots")).includes("72 shots"));
  check("off: coach tools are open", (await (async () => { const p = await mk("coach2@example.com"); return go(p, "/coaching", "text=Get my coach code"); })()).includes("Get my coach code"));

  // 2. Switched on: Bob has no Pro
  sql(`insert into ng_owners values ('${owner.id}')`);
  await bp.evaluate(() => localStorage.removeItem("ng.pro"));
  let t = await go(bp, "/shots", "text=See NGShot Pro");
  check("tracker is locked and names what is saved", t.includes("72 shots from 1 round saved") && !t.includes("Work on this first"));
  await shot(bp, "tracker-locked");
  t = await go(bp, `/rounds/${id}02`, "text=See NGShot Pro");
  check("round: score free, strokes gained locked", t.includes("Scorecard") && t.includes("72 shots on every hole") && !t.includes("Cost you most") && !t.includes("What stood out"));
  await shot(bp, "round-locked");
  await bp.click("main button:has-text('Share')");
  await bp.waitForURL(/\/pro$/);
  check("share leads to Pro", (await text(bp)).includes("RM 49 for one year"));
  t = await go(bp, `/rounds/${id}02/shots`, "text=See NGShot Pro");
  check("replay is locked, shots can still be changed", (await bp.locator("a:has-text('Change shots')").count()) === 1);
  await bp.click("a:has-text('Change shots')");
  await bp.waitForSelector("button[aria-label='Change shot 1']");
  t = await text(bp);
  check("recording is free, without strokes gained", !/strokes gained/i.test(t), t.slice(0, 400));
  t = await go(bp, "/performance", "text=See NGShot Pro");
  check("averages free, trends locked", t.includes("Scoring avg") && !t.includes("Score to par") && !t.includes("By part of the game"));
  await shot(bp, "stats-locked");
  check("report is locked", (await go(bp, "/report", "text=See NGShot Pro")) && (await bp.locator("button:has-text('Print')").count()) === 0);
  check("handicap is free", (await go(bp, "/handicap", "main h1")).includes("Handicap"));
  t = await go(bp, "/more", "main a[href*='/shots']");
  check("More marks the tracker", (await bp.locator("main a[href*='/shots']:has-text('Pro')").count()) === 1);
  await shot(bp, "more");
  t = await go(bp, "/coaching", "input[placeholder=ABC123]");
  check("a player can still type a coach code", t.includes("you use it with them for free"));

  // 3. A coach without Pro
  const cp = await mk("coach2@example.com");
  t = await go(cp, "/coaching", "text=See NGShot Pro");
  check("coach's tools are locked", !t.includes("Get my coach code") && t.includes("Try it with sample students"));
  await shot(cp, "coach-locked");
  check("bookings are locked for the coach", !(await go(cp, "/coaching/bookings", "text=See NGShot Pro")).includes("Set my times"));
  await go(cp, "/coaching/availability", "text=See NGShot Pro");
  await go(cp, `/coaching/students/${bob.id}`, "text=See NGShot Pro");
  await go(cp, "/coaching", "text=Try it with sample students");
  await cp.click("text=Try it with sample students");
  await cp.waitForSelector("text=Sample preview");
  await cp.locator("a[href*='/coaching/students/']").first().click();
  await cp.waitForSelector("text=Overview");
  check("the sample preview is open", !(await text(cp)).includes("See NGShot Pro"));
  await cp.evaluate(() => sessionStorage.clear());

  // 4. The owner makes codes
  const op = await mk("coach@example.com");
  await go(op, "/pro", "text=You are the owner");
  await op.click("main a:has-text('Pro codes')");
  await op.fill("input[placeholder^='Name']", "Bob Lee");
  await op.click("text=Make a code");
  const code = await op.locator("[data-testid=new-code]").innerText();
  await op.waitForSelector("text=Not used");
  await op.waitForSelector("text=Receipt NG-0001");
  const sent = decodeURIComponent(await op.locator("a[href^='https://wa.me/?text=']").getAttribute("href"));
  check("the message names the code and the receipt", sent.includes(code) && sent.includes("Your receipt NG-0001 opens"), sent);
  await shot(op, "codes");
  check("others cannot open the codes page", (await go(bp, "/pro/codes", "text=Only the owner")).includes("Only the owner"));

  // 5. Bob types it
  await go(bp, "/pro", "input[placeholder^='ABCD']");
  await shot(bp, "pro-page");
  await bp.click("text=Buy Pro");
  await bp.waitForURL(/\/pro\/buy$/);
  check("the DuitNow QR is shown", await bp.locator("img[alt='DuitNow QR of MIY GOLF TRADING']").evaluate(async (i) => (await i.decode(), i.naturalWidth === 467)));
  check("the refund promise is shown before paying", (await text(bp)).includes("Full refund within 7 days of paying"));
  await shot(bp, "buy");
  const [qr] = await Promise.all([bp.waitForEvent("download"), bp.click("button:has-text('Save the QR')")]);
  check("the saved QR is the owner's picture, unchanged", readFileSync(await qr.path()).equals(readFileSync(path.join(__dirname, "../../public/pay/duitnow-qr.png"))));
  const slip = decodeURIComponent(await bp.locator("a:has-text('Send on WhatsApp')").getAttribute("href"));
  check("the slip goes to the owner with the price", slip.startsWith("https://wa.me/60198728829") && slip.includes("RM 49"), slip);
  await bp.locator("text=Send on WhatsApp").scrollIntoViewIfNeeded();
  await bp.evaluate(() => scrollTo(0, 1e6));
  await shot(bp, "buy-steps");
  await bp.fill("input[placeholder^='ABCD']", "AAAA-AAAA-AAAA");
  await bp.click("text=Use this code");
  await bp.waitForSelector("text=This code is not right");
  await bp.fill("input[placeholder^='ABCD']", code.toLowerCase());
  await bp.click("text=Use this code");
  await bp.waitForSelector("dialog[aria-label='Receipt NG-0001']");
  const paper = await bp.locator("dialog canvas").getAttribute("aria-label");
  check("the receipt opens by itself", ["NG-0001", "Bob Lee", "bob@example.com", "RM 49.00", "MIY GOLF TRADING", "one year", "Full refund within 7 days"].every((x) => paper.includes(x)), paper);
  await bp.waitForSelector("dialog button:has-text('Save as PDF'):enabled");
  await shot(bp, "receipt");
  const [pdf] = await Promise.all([bp.waitForEvent("download"), bp.click("text=Save as PDF")]);
  check("the receipt is saved as a PDF", pdf.suggestedFilename() === "NGShot-receipt-NG-0001.pdf" && readFileSync(await pdf.path()).subarray(0, 5).toString() === "%PDF-");
  if (process.env.SHOT_DIR) await pdf.saveAs(process.env.SHOT_DIR + "/receipt.pdf");
  await bp.click("dialog button[aria-label=Close]");
  await bp.waitForSelector("text=Pro is on until");
  await go(bp, "/pro", "text=Your receipts");
  await bp.click("button:has-text('NG-0001')");
  await bp.waitForSelector("dialog[aria-label='Receipt NG-0001']");
  check("the receipt stays on the Pro page", true);
  check("tracker opens", (await go(bp, "/shots", "text=Rounds with shots")).includes("Strokes gained, per 18 holes"));
  t = await go(bp, `/rounds/${id}02`, "text=Replay the round");
  check("round opens", t.includes("Cost you most") || t.includes("Best shots"));
  check("trends open", (await go(bp, "/performance", "text=Score to par")).includes("Greens in regulation"));
  // The service worker is not needed for this: only the check for Pro fails.
  await bp.route(/ng_pro_status/, (r) => r.abort());
  check("Pro stays on when the cloud cannot be reached", (await go(bp, "/shots", "text=Rounds with shots")).includes("72 shots"));

  // 6. Alice is free once the owner approves her
  const ap = await mk("alice@example.com");
  await go(ap, "/shots", "text=See NGShot Pro");
  await go(ap, "/coaching", "input[placeholder=ABC123]");
  await ap.fill("input[placeholder=ABC123]", "QBAL22");
  await ap.click("text=Ask to join this coach");
  await ap.waitForSelector("text=Request sent to Coach Iqbal");
  await ap.reload();
  await go(ap, "/shots", "text=See NGShot Pro");
  await go(op, "/coaching", "text=Requests to join (1)");
  await op.click("button:has-text('Approve')");
  await op.waitForSelector("a:has-text('Alice Tan')");
  await ap.reload();
  await ap.waitForSelector("text=Rounds with shots");
  check("approved student has Pro", (await go(ap, "/pro", "text=your coach has approved you")).includes("free"));
  sql(`update profiles set role='coach' where id='${alice.id}'`);
  await ap.evaluate(() => indexedDB.deleteDatabase("miy-golf-performance"));
  const a2 = await mk("alice@example.com");
  check("but no coach's tools", !(await go(a2, "/coaching", "text=See NGShot Pro")).includes("Get my coach code"));

  // 7. The owner takes the code back
  await go(op, "/pro/codes", "text=bob@example.com");
  await op.click("button:has-text('Take back')");
  await op.waitForSelector("text=Stopped");
  await op.click("button[aria-label='Receipt NG-0001']");
  await op.waitForSelector("dialog[aria-label='Cancelled receipt NG-0001'] button:has-text('Save as PDF'):enabled");
  await shot(op, "receipt-cancelled");
  await op.click("dialog button[aria-label=Close]");
  await op.getByRole("radio", { name: "Free" }).click();
  await op.fill("input[placeholder^='Name']", "Tester");
  await op.click("text=Make a code");
  await op.waitForSelector("text=Free · Tester");
  check("a free code has no receipt", (await op.locator("button[aria-label^='Receipt']").count()) === 1);
  await bp.unroute(/ng_pro_status/);
  await bp.reload();
  await go(bp, "/shots", "text=See NGShot Pro");
  check("closed after a refund", (await go(bp, "/pro", "text=Pro ended on")).includes("Everything you recorded is still here"));
  await bp.waitForSelector("text=Cancelled on");
  check("and the buyer's receipt is cancelled", true);

  // 8. Signed out
  const sp = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await sp.goto(BASE + "/shots"); await sp.click("text=Load sample rounds");
  await sp.waitForSelector("text=Rounds with shots");
  check("sample rounds show everything", true);
  check("signed out: sign in first", (await go(sp, "/pro", "text=Sign in or create an account")).includes("works on all your devices"));
  const wide = [];
  for (const u of ["/pro", "/pro/buy", "/more", "/shots"]) { await sp.goto(BASE + u); await sp.waitForTimeout(300); if (await sp.evaluate(() => document.documentElement.scrollWidth > innerWidth)) wide.push(u); }
  check("nothing is wider than the phone", !wide.length, wide.join());
  check("no errors in the browser", !errors.length, errors.join(" | "));
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
