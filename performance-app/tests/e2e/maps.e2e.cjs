// A coach shares a course map; approved students get it at their next sync, and keep what is their own.
const { chromium } = require("playwright");
const path = require("path");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
const kl = JSON.parse(require("fs").readFileSync(path.join(__dirname, "../fixtures/klgcc.json")));

(async () => {
  reset();
  const coach = await signUp("coach@example.com", "Coach Iqbal", "coach");
  const [alice, bob, carol] = await Promise.all([["alice", "Alice Tan"], ["bob", "Bob Lee"], ["carol", "Carol Ng"]].map(([m, n]) => signUp(`${m}@example.com`, n)));
  sql(`insert into coach_links (coach_id, student_id, status) values ('${coach.id}','${alice.id}','approved'),('${coach.id}','${carol.id}','approved'),('${coach.id}','${bob.id}','pending')`);
  const b = await chromium.launch();
  const device = async (email) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", hasTouch: true, serviceWorkers: "block", deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    await ctx.route(/overpass|maps\.mail\.ru/, (r) => {
      const q = decodeURIComponent((r.request().postData() || "").replace(/\+/g, " "));
      return r.fulfill({ json: { elements: /out tags bb/.test(q) ? [kl.course] : kl.features } });
    });
    await ctx.route(/nominatim/, (r) => r.fulfill({ json: [{ osm_type: "relation", osm_id: 9519926, type: "golf_course", name: "KLGCC", display_name: "KLGCC", lat: "3.14", lon: "101.64" }] }));
    await ctx.route(/arcgis/, (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#355e3b"/></svg>' }));
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => check("no page error", false, e.message));
    p.on("dialog", (d) => d.accept());
    await login(p, email);
    const d = {
      p, ctx,
      sync: async () => {
        if (!p.url().endsWith("/profile")) await p.goto(BASE + "/profile");
        await p.getByRole("button", { name: "Sync now" }).click();
        await p.getByText(/^(Sent \d|Everything is up to date)/).waitFor();
        await p.reload();
        await p.getByRole("button", { name: "Sync now" }).waitFor();
      },
      all: () => p.evaluate(async () => {
        const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); });
        const r = await new Promise((s) => { const q = d.transaction("courses").objectStore("courses").getAll(); q.onsuccess = () => s(q.result); }); d.close(); return r.filter((c) => c.source !== "sample");
      }),
      kl: async () => (await d.all()).filter((c) => !c.deleted && c.osm?.id === 9519926),
      download: async () => {
        await p.goto(BASE + "/courses");
        await p.getByLabel("Course name").fill("KLGCC");
        await p.getByRole("button", { name: "Search" }).click();
        await p.getByRole("button", { name: /KLGCC/ }).last().click();
        await p.getByText("All 18 holes on the map").waitFor();
      },
      draw: async (id, ref, x) => {
        await p.goto(`${BASE}/courses/${id}/map?loop=East&hole=${ref}`);
        await p.getByText(`Tap the tee of hole ${ref}`).waitFor();
        await p.waitForTimeout(700);
        await p.touchscreen.tap(x, 430);
        await p.touchscreen.tap(x + 50, 330);
        await p.waitForTimeout(500);
      },
    };
    return d;
  };
  const drawn = (c, loop = "East") => (c?.loops.find((l) => l.name === loop)?.holes ?? []).filter((h) => h.line).map((h) => h.ref).join();
  const tee = (c, ref) => JSON.stringify(c.loops.find((l) => l.name === "East").holes.find((h) => h.ref === ref).line[0]);
  try {
    const [C, A, B, D, D2] = await Promise.all([coach, alice, bob, carol, carol].map((u) => device(u.email)));
    // 1. The coach adds East, draws a hole and shares. Alice has KLGCC already.
    await Promise.all([
      (async () => {
        await C.download();
        await C.p.getByRole("button", { name: "Add another course here" }).click();
        await C.p.getByLabel("Name", { exact: true }).fill("East");
        await C.p.getByRole("button", { name: "Add and draw" }).click();
        await C.p.getByText("Tap the tee of hole 1").waitFor();
      })(),
      A.download().then(() => A.sync()),
    ]);
    const cid = (await C.kl())[0].id;
    await C.draw(cid, 1, 150);
    await C.p.goto(`${BASE}/courses/${cid}`);
    await C.p.getByRole("button", { name: "Share with my students" }).click();
    await C.p.getByText(/2 approved students can get this map/).waitFor();
    check("the coach shares, and sees for how many", true);
    if (process.env.SHOTS) { await C.p.getByText("When you stop, students keep").scrollIntoViewIfNeeded(); await C.p.evaluate(() => scrollBy(0, 160)); await C.p.waitForTimeout(400); await C.p.screenshot({ path: process.env.SHOTS + "/share-coach.png" }); }
    check("only the map is sent", sql("select string_agg(k, ',' order by k) from shared_maps, jsonb_object_keys(data) k") === "center,loops,name,osm", sql("select string_agg(k, ',' order by k) from shared_maps, jsonb_object_keys(data) k"));

    // 2. The students sync. Carol does it on two phones at the same time.
    await Promise.all([A, B, D, D2].map((d) => d.sync()));
    await Promise.all([D, D2].map((d) => d.sync()));
    const [a1, b1, d1, d2] = await Promise.all([A, B, D, D2].map((d) => d.kl()));
    check("Alice has one KLGCC, now with East", a1.length === 1 && drawn(a1[0]) === "1" && drawn(a1[0], "West").split(",").length === 18, JSON.stringify(a1.map((c) => drawn(c))));
    check("a pending student gets nothing", b1.length === 0);
    check("Carol gets the course without doing anything", d1.length === 1 && drawn(d1[0]) === "1");
    check("the same one on both phones", d2.length === 1 && d2[0].id === d1[0]?.id && sql(`select count(*) from courses where user_id='${carol.id}'`) === "1", sql(`select count(*) from courses where user_id='${carol.id}'`));
    await A.p.goto(`${BASE}/courses/${a1[0].id}`);
    await A.p.getByText("With the map Coach Iqbal shared.").waitFor();
    check("a student cannot share", (await A.p.getByRole("button", { name: "Share with my students" }).count()) === 0);
    if (process.env.SHOTS) { await A.p.goto(BASE + "/courses"); await A.p.getByText("From your coach").waitFor(); await A.p.screenshot({ path: process.env.SHOTS + "/share-student.png" }); }

    // 3. Alice draws hole 2 herself. The coach draws 2 and 3. It follows without sharing again.
    await A.draw(a1[0].id, 2, 120);
    const own = tee((await A.kl())[0], 2);
    await C.draw(cid, 2, 200);
    await C.draw(cid, 3, 220);
    await C.sync();
    await Promise.all([A, D].map((d) => d.sync()));
    const [a2, c2, d3] = [(await A.kl())[0], (await C.kl())[0], (await D.kl())[0]];
    check("new holes of the coach follow", drawn(a2).includes("3") && drawn(d3).includes("3"), drawn(a2) + " / " + drawn(d3));
    check("the hole Alice drew stays hers", tee(a2, 2) === own && tee(a2, 2) !== tee(c2, 2));
    check("Carol has the coach's", tee(d3, 2) === tee(c2, 2));
    await A.sync();
    check("nothing is left to send", (await A.p.getByText(/waiting/i).count()) === 0);

    // 4. Carol removes the course: it does not come back. The coach stops: Alice keeps hers.
    await D.p.goto(`${BASE}/courses/${d3.id}`);
    await D.p.getByRole("button", { name: "Remove course" }).click();
    await D.p.waitForURL(/\/courses$/);
    await D.sync();
    await C.draw(cid, 4, 180);
    await C.sync();
    await D.sync();
    await D2.sync();
    check("a removed course stays away, on both phones", (await D.kl()).length === 0 && (await D2.kl()).length === 0);
    await C.p.goto(`${BASE}/courses/${cid}`);
    await C.p.getByRole("button", { name: "Stop sharing" }).click();
    await C.p.getByRole("button", { name: "Share with my students" }).waitFor();
    await A.sync();
    check("after stopping the student keeps the map", sql("select count(*) from shared_maps") === "0" && drawn((await A.kl())[0]).startsWith("1,2,3"), drawn((await A.kl())[0]));
  } catch (e) {
    check("ran to the end", false, String(e.message).split("\n").slice(0, 3).join(" "));
  }
  await b.close();
  finish();
})();
