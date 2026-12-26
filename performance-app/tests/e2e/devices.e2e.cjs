// One player, two devices: nothing entered on one may be lost because of the other.
const { chromium } = require("playwright");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
const ID = (n) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, "0")}`;
const API_ALL = "http://127.0.0.1:54321/**";
const until = async (f, ms = 8000) => { for (let t = 0; t < ms && !f(); t += 200) await new Promise((s) => setTimeout(s, 200)); };
const OLD = "2026-12-01T03:00:00.000Z";
const hole = (n, x = {}) => ({ number: n, par: 4, strokes: null, putts: null, fairway: null, gir: null, shots: [], ...x });
const round = (n, name, holes = 9, x = {}) => ({ id: ID(n), courseName: name, courseId: null, holesCount: holes, playedAt: "2026-12-01T01:00:00.000Z", status: "in_progress", holes: Array.from({ length: holes }, (_, i) => hole(i + 1)), updatedAt: OLD, ...x });
const only = (process.env.ONLY || "").split(",").filter(Boolean);

// Each lane is one player with an own pair of devices, so the lanes can run side by side.
async function lane(b, email, parts) {
  if (only.length && !parts.some((x) => only.includes(x))) return;
  const me = await signUp(email, "Alice Tan");
  const part = async (name, fn) => {
    if (!parts.includes(name) || (only.length && !only.includes(name))) return;
    try { await fn(); } catch (e) { check(name, false, String(e.message).split("\n")[0]); }
  };
  const seed = (r) => sql(`insert into rounds (id, user_id, data, played_at, status, updated_at) values ('${r.id}', '${me.id}', '${JSON.stringify(r)}', '${r.playedAt}', '${r.status}', '${r.updatedAt}')`);
  const cloud = (n) => JSON.parse(sql(`select data || jsonb_build_object('deleted', deleted) from rounds where id='${ID(n)}'`) || "null");

  const device = async (name) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await login(p, me.email);
    const d = {
      name, ctx, p,
      sync: async () => {
        if (!p.url().endsWith("/profile")) await p.goto(BASE + "/profile");
        await p.getByRole("button", { name: "Sync now" }).click();
        await p.getByText(/^(Sent \d|Everything is up to date)/).waitFor();
        await p.reload(); // so the next result is a new one
        await p.getByRole("button", { name: "Sync now" }).waitFor();
      },
      // The app shell comes from this server in the tests, so only the cloud is cut off.
      cut: () => ctx.route(API_ALL, (r) => r.abort()),
      join: () => ctx.unroute(API_ALL),
      score: async (n, h, s) => {
        await p.goto(`${BASE}/rounds/${ID(n)}/play?hole=${h}`);
        await p.getByRole("button", { name: new RegExp(`^Score ${s},`) }).click();
        await p.getByRole("button", { name: new RegExp(`^Hole ${h}, score ${s}`) }).waitFor();
      },
      get: (n) => p.evaluate(async (id) => {
        const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); });
        const r = await new Promise((s) => { const q = d.transaction("rounds").objectStore("rounds").get(id); q.onsuccess = () => s(q.result); }); d.close(); return r ?? null;
      }, ID(n)),
    };
    return d;
  };
  const [A, B] = await Promise.all([device("A"), device("B")]);
  const both = async (f) => { for (const d of [A, B]) await f(d); };
  const scores = (r) => (r ? r.holes.map((h) => h.strokes ?? ".").join("") : "none");

  // --- 1. Different holes on two devices, the older edit sent last.
  await part("holes", async () => {
    seed(round(1, "Two Phones"));
    await both((d) => d.sync());
    await B.cut();
    await B.score(1, 3, 5); // B, no signal
    await A.score(1, 5, 4);
    await A.sync();
    await B.join();
    await B.sync();
    await A.sync();
    check("both scores are in the cloud", scores(cloud(1)) === "..5.4....", scores(cloud(1)));
    check("both scores are on device A", scores(await A.get(1)) === "..5.4....", scores(await A.get(1)));
    check("both scores are on device B", scores(await B.get(1)) === "..5.4....", scores(await B.get(1)));
  });

  // --- 2. A new phone where the units were changed before its first sync.
  await part("profile", async () => {
    sql(`update profiles set handicap = 12.4, home_club = 'Test Golf Club' where id = '${me.id}'`);
    await A.sync();
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
    const p = await ctx.newPage();
    await p.goto(BASE + "/profile");
    await p.getByRole("radio", { name: "Metres" }).click();
    await p.waitForTimeout(300);
    await login(p, me.email);
    await p.getByRole("button", { name: "Sync now" }).click();
    await p.waitForTimeout(1500);
    const row = sql(`select full_name || '|' || handicap || '|' || home_club || '|' || units from profiles where id = '${me.id}'`);
    check("a new phone does not wipe the profile", row === "Alice Tan|12.4|Test Golf Club|metres", row || "handicap is empty");
    await ctx.close();
  });

  const open = async (d, n, path = "") => { await d.p.goto(`${BASE}/rounds/${ID(n)}${path}`); };
  const question = (d) => d.p.getByRole("region", { name: /changed on two devices/ });

  // --- 3. The same hole on both: nothing is thrown away, the player chooses, and the answer travels.
  await part("clash", async () => {
    seed(round(2, "Same Hole"));
    await both((d) => d.sync());
    await both((d) => d.cut());
    await A.score(2, 7, 4);
    await B.score(2, 7, 6);
    await B.score(2, 1, 3);
    await both((d) => d.join());
    await A.sync();
    await B.sync();
    await A.sync();
    check("the later score shows on both", scores(await A.get(2)) === "3.....6.." && scores(await B.get(2)) === "3.....6..", scores(await A.get(2)));
    await open(A, 2);
    check("the round asks which one is right", /Hole 7: two different entries/.test(await question(A).innerText()) && (await question(A).getByRole("button", { name: "Score 4 Other entry" }).count()) === 1, await question(A).innerText());
    if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + "/clash.png" });
    await open(B, 2, "/play?hole=1");
    await question(B).getByRole("button", { name: /Score 4/ }).click();
    await question(B).waitFor({ state: "detached" });
    await B.sync();
    await A.sync();
    check("the answer reaches the other device", scores(await A.get(2)) === "3.....4.." && !(await A.get(2)).clash, scores(await A.get(2)));
    check("and the cloud", scores(cloud(2)) === "3.....4.." && !cloud(2).clash);
  });

  // --- 4. Both send at the same moment: the second one must notice.
  await part("race", async () => {
    seed(round(3, "Same Second"));
    await both((d) => d.sync());
    await both((d) => d.cut());
    await A.score(3, 2, 5);
    await B.score(3, 8, 4);
    await both((d) => d.join());
    let held = 0;
    await A.ctx.route("**/rest/v1/rounds?*", async (r) => {
      if (r.request().method() === "PATCH" && !held++) await B.sync(); // B gets in between A's look and A's send
      await r.continue();
    });
    await A.sync();
    await A.ctx.unroute("**/rest/v1/rounds?*");
    await B.sync();
    check("two devices sending at once both count", held > 0 && [cloud(3), await A.get(3), await B.get(3)].every((r) => scores(r) === ".5.....4."), scores(cloud(3)));
  });

  // --- 5. Weak signal: the score arrives, the answer does not. A correction afterwards is not a second device.
  await part("lost answer", async () => {
    seed(round(4, "Weak Signal"));
    await both((d) => d.sync());
    await A.cut();
    await A.score(4, 5, 4);
    await A.join();
    let lost = 0; // after that one the signal is gone
    await A.ctx.route(API_ALL, async (r) => {
      if (lost) return r.abort();
      if (r.request().method() !== "PATCH") return r.continue();
      lost++;
      await r.fetch();
      await r.abort();
    });
    await A.p.goto(BASE + "/profile");
    await until(() => scores(cloud(4)) === "....4....");
    check("the score arrived although the phone was not told", lost === 1 && scores(cloud(4)) === "....4....", scores(cloud(4)));
    await A.score(4, 5, 5);
    await A.join();
    await B.score(4, 1, 6);
    await B.sync();
    await A.sync();
    await B.sync();
    check("the correction counts and nothing is asked", [cloud(4), await A.get(4), await B.get(4)].every((r) => scores(r) === "6...5...." && !r.clash), scores(cloud(4)) + JSON.stringify(cloud(4).clash ?? ""));
  });

  // --- 6. A message that got stuck on the way and arrives after the correction.
  await part("late message", async () => {
    seed(round(5, "Late Message"));
    await both((d) => d.sync());
    await A.cut();
    await A.score(5, 5, 4);
    await A.join();
    let stuck = null, signal = true;
    await A.ctx.route(API_ALL, async (r) => {
      const q = r.request();
      if (!signal) return r.abort();
      if (q.method() !== "PATCH") return r.continue();
      if (!stuck) {
        signal = false;
        stuck = { url: q.url(), headers: await q.allHeaders(), body: q.postData() };
        return r.abort();
      }
      if (stuck.url) {
        await fetch(stuck.url, { method: "PATCH", headers: Object.fromEntries(Object.entries(stuck.headers).filter(([k]) => /^(apikey|authorization|content-type|prefer)$/.test(k))), body: stuck.body });
        stuck = { done: true };
      }
      return r.continue();
    });
    await A.p.goto(BASE + "/profile");
    await until(() => !signal);
    await A.score(5, 5, 5);
    signal = true;
    await A.sync();
    await A.join();
    await B.sync();
    check("an old message arriving late does not undo the correction", !!stuck?.done && [cloud(5), await A.get(5), await B.get(5)].every((r) => scores(r) === "....5...." && !r.clash), scores(cloud(5)) + JSON.stringify(cloud(5).clash ?? ""));
  });

  // --- 7. Deleted on one, played on with the other. And a plain delete still works.
  await part("delete", async () => {
    seed(round(6, "Deleted Once"));
    seed(round(7, "Deleted For Good"));
    await both((d) => d.sync());
    A.p.once("dialog", (x) => x.accept());
    await B.cut();
    await B.score(6, 2, 4);
    await open(A, 6);
    await A.p.getByRole("button", { name: "Delete round" }).click();
    await A.p.waitForURL(/scorecard/);
    A.p.once("dialog", (x) => x.accept());
    await open(A, 7);
    await A.p.getByRole("button", { name: "Delete round" }).click();
    await A.p.waitForURL(/scorecard/);
    await A.sync();
    await B.join();
    await B.sync();
    await A.sync();
    check("a round played on with the other device comes back", !cloud(6).deleted && !(await A.get(6)).deleted && scores(await A.get(6)) === ".4.......", JSON.stringify(cloud(6).deleted));
    check("a deleted round is gone from both", cloud(7).deleted && (await B.get(7)).deleted);
  });

  // --- 8. A phone with a wrong clock.
  await part("clock", async () => {
    seed(round(8, "Wrong Clock"));
    await both((d) => d.sync());
    await B.cut();
    await B.ctx.clock.install({ time: new Date(Date.now() - 3 * 864e5) });
    await B.score(8, 9, 5);
    await A.score(8, 1, 4);
    await A.sync();
    await B.join();
    await B.sync();
    await A.sync();
    check("scores from a phone whose clock is three days behind count too", [cloud(8), await A.get(8), await B.get(8)].every((r) => scores(r) === "4.......5"), scores(cloud(8)));
  });

  // --- 9. By itself: a change goes out without a button, and shows when the other device is picked up.
  await part("by itself", async () => {
    const [C, D] = await Promise.all([device("C"), device("D")]);
    seed(round(9, "By Itself"));
    await C.sync();
    await D.sync();
    await open(D, 9, "/play?hole=4");
    await C.score(9, 4, 5);
    await until(() => scores(cloud(9)) === "...5.....", 12000);
    check("a score is sent within seconds, without pressing sync", scores(cloud(9)) === "...5.....", scores(cloud(9)));
    await D.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    check("and is there when the other device is opened", await D.p.getByRole("button", { name: /^Hole 4, score 5/ }).waitFor({ timeout: 6000 }).then(() => true, () => false));
    await C.ctx.close();
    await D.ctx.close();
  });

  // --- 10. Phones coming from version 1.3, where an older copy had replaced a newer one in the cloud.
  await part("from 1.3", async () => {
    const E = await device("E");
    const newer = round(0, "From 1.3", 9, { updatedAt: "2026-12-05T03:00:00.000Z" });
    newer.holes[4].strokes = 4;
    const older = round(0, "From 1.3", 9);
    older.holes[2].strokes = 5;
    seed(older);
    await E.p.evaluate(async (r) => {
      const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); });
      const t = d.transaction(["rounds", "base", "meta"], "readwrite");
      t.objectStore("rounds").put(r); t.objectStore("base").clear();
      for (const k of ["seen.rounds", "seen.courses", "deviceId", "sends"]) t.objectStore("meta").delete(k);
      await new Promise((s) => (t.oncomplete = s)); d.close();
    }, newer);
    await E.sync();
    check("both halves of a round damaged by the old sync are put together", scores(cloud(0)) === "..5.4....", scores(cloud(0)));
    await E.ctx.close();
  });

  // --- 12. One device not updated yet: it still sends its whole copy without looking.
  await part("next to 1.3", async () => {
    seed(round(11, "Next To 1.3"));
    await both((d) => d.sync());
    await A.score(11, 5, 4);
    await A.sync();
    const old = round(11, "Next To 1.3", 9, { updatedAt: new Date().toISOString() });
    old.holes[2].strokes = 5;
    sql(`update rounds set data = '${JSON.stringify(old)}', updated_at = '${old.updatedAt}' where id = '${ID(11)}'`);
    await A.sync();
    await B.sync();
    check("what a device on the old version overwrote is put back", [cloud(11), await A.get(11), await B.get(11)].every((r) => scores(r) === "..5.4...."), scores(cloud(11)));
  });

  // --- 11. A new device gets everything, also when it is a lot.
  await part("many", async () => {
    sql(`insert into rounds (id, user_id, data, played_at, status, updated_at) select x.id, '${me.id}', '${JSON.stringify(round(1, "Old Round", 18))}'::jsonb || jsonb_build_object('id', x.id), now() - interval '40 days', 'complete', now() from (select gen_random_uuid() id from generate_series(1, 130)) x`);
    const F = await device("F");
    await F.sync();
    const n = await F.p.evaluate(async () => { const d = await new Promise((s) => { const o = indexedDB.open("miy-golf-performance"); o.onsuccess = () => s(o.result); }); const c = await new Promise((s) => { const q = d.transaction("rounds").objectStore("rounds").count(); q.onsuccess = () => s(q.result); }); d.close(); return c; });
    check("a new device receives every round", n === Number(sql(`select count(*) from rounds where user_id = '${me.id}'`)), String(n));
    await F.ctx.close();
  });

  await Promise.all([A.ctx.close(), B.ctx.close()]);
}

(async () => {
  reset();
  const b = await chromium.launch();
  await Promise.all([
    lane(b, "holes@example.com", ["holes", "profile", "clash"]),
    lane(b, "signal@example.com", ["race", "lost answer", "late message"]),
    lane(b, "delete@example.com", ["delete", "clock", "many"]),
    lane(b, "alone@example.com", ["by itself", "from 1.3", "next to 1.3"]),
  ]);
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
