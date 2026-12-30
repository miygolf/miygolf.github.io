// One player with a phone and a Galaxy Watch on the same account: the round of one is the round of the other.
const { chromium } = require("playwright");
const { reset, BASE, PW, sql, check, signUp, login, finish } = require("./lib.cjs");
const ID = "eeeeeeee-0000-4000-8000-0000000000aa";
const hole = (n) => ({ number: n, par: 4, strokes: null, putts: null, fairway: null, gir: null, shots: [] });

(async () => {
  reset();
  const me = await signUp("wrist@example.com", "Alice Tan");
  const now = new Date().toISOString();
  const r = { id: ID, courseName: "Wrist Hills", courseId: null, holesCount: 9, playedAt: now, status: "in_progress", holes: Array.from({ length: 9 }, (_, i) => hole(i + 1)), updatedAt: now };
  sql(`insert into rounds (id, user_id, data, played_at, status, updated_at) values ('${ID}', '${me.id}', '${JSON.stringify(r)}', '${now}', 'in_progress', '${now}')`);
  const cloud = () => JSON.parse(sql(`select data from rounds where id='${ID}'`));
  const card = (x) => x.holes.map((h) => h.strokes ?? ".").join("");
  const until = async (f, ms = 15000) => { for (let t = 0; t < ms && !f(); t += 250) await new Promise((s) => setTimeout(s, 250)); return f(); };
  const b = await chromium.launch();
  try {
    const phone = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" })).newPage();
    const watch = await (await b.newContext({ viewport: { width: 225, height: 225 }, screen: { width: 225, height: 225 }, locale: "en-US" })).newPage();
    for (const p of [phone, watch]) p.setDefaultTimeout(15000);
    await login(phone, me.email);

    await watch.goto(BASE + "/");
    await watch.getByRole("button", { name: "Sign in" }).click();
    await watch.getByLabel("Email").fill(me.email);
    await watch.getByLabel("Password").fill("wrong-password");
    await watch.getByRole("button", { name: "Sign in", exact: true }).click();
    await watch.getByRole("alert").waitFor();
    check("a wrong password is said on the watch", true);
    await watch.getByLabel("Password").fill(PW);
    await watch.getByRole("button", { name: "Sign in", exact: true }).click();
    await watch.getByRole("button", { name: "Continue" }).click();
    await watch.getByRole("button", { name: /Wrist Hills/ }).click();
    check("the round of the phone is on the watch after signing in", true);

    // The watch scores hole 1, the phone hole 2.
    await watch.getByRole("button", { name: "Score", exact: true }).click();
    await watch.getByRole("button", { name: "Score plus one" }).click();
    await phone.goto(`${BASE}/rounds/${ID}/play?hole=2`);
    await phone.getByRole("button", { name: /^Score 5,/ }).click();
    await until(() => card(cloud()) === "45.......");
    check("scores from both reach the account by themselves", card(cloud()) === "45.......", card(cloud()));

    await watch.goto(BASE + "/watch");
    await watch.getByRole("button", { name: /Open the menu/ }).click();
    await watch.getByText("Thru 2 · 9 (+1)").waitFor();
    check("the watch shows the phone's score", true);
    await watch.getByText("Your phone has everything.").waitFor();
    await watch.getByRole("button", { name: "Finish round" }).click();
    await watch.getByRole("button", { name: "Finish anyway" }).click();
    await watch.getByText("Round saved.").waitFor();
    const s = await until(() => sql(`select status from rounds where id='${ID}'`) === "complete");
    check("finishing on the watch finishes it for the phone", s);
    await phone.goto(`${BASE}/scorecard`);
    await phone.reload();
    await phone.locator(`a[href$="/rounds/${ID}"]`).first().waitFor();
    check("the phone lists it as a finished round", true);
  } catch (e) {
    check("watch and phone", false, String(e.message).split("\n").slice(0, 4).join(" "));
  }
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
