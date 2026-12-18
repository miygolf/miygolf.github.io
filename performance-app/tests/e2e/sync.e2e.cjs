// A second account signing in on a phone that already holds another account's data must be told why it cannot sync.
const { chromium } = require("playwright");
const { reset, BASE, sql, check, signUp, login, finish } = require("./lib.cjs");
(async () => {
  reset();
  await signUp("coach@example.com", "Coach Iqbal", "coach");
  await signUp("alice@example.com", "Alice Tan");
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  const p = await ctx.newPage();
  const body = async () => (await p.locator("body").innerText()).replace(/\s+/g, " ");

  await login(p, "coach@example.com");
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=Everything is up to date");
  check("the first account syncs", true);

  await p.click("button:has-text('Sign out')");
  await p.waitForSelector("input[type=email]");
  await login(p, "alice@example.com"); // same phone, different person, data not erased
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=still holds another account");
  check("pressing Sync now shows why it cannot sync", true);
  await p.reload();
  await p.waitForSelector("text=Data synchronisation");
  await p.waitForSelector("text=still holds another account");
  check("the reason is still shown after reopening the page", true);

  p.on("dialog", (d) => d.accept());
  await p.click("button:has-text('Erase all data on this device')");
  await p.waitForSelector("input[type=email]");
  await login(p, "alice@example.com");
  await p.goto(BASE + "/profile");
  await p.waitForSelector("text=Data synchronisation");
  await p.click("button:has-text('Sync now')");
  await p.waitForSelector("text=Everything is up to date");
  check("after erasing the phone, the second account syncs", !(await body(p)).includes("holds another account"));
  await b.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
