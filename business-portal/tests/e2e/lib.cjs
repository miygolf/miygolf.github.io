// Small helpers for driving the app the way a person does on a phone.
const { chromium, devices } = require("playwright"), assert = require("node:assert/strict"), path = require("path");
const BASE = process.env.BASE_URL ?? "http://localhost:3100", PASSWORD = "Fairway12345";
// The iPhone run uses the size, touch and browser name of an iPhone, but Chromium's engine: this machine has no Safari.
const DEVICES = { android: devices["Pixel 7"], android_small: { ...devices["Pixel 5"], viewport: { width: 360, height: 740 } }, ios: { ...devices["iPhone 14"], defaultBrowserType: "chromium" }, desktop: { viewport: { width: 1280, height: 860 } } };
let failed = 0; const problems = [];
async function step(name, fn) { const t = Date.now(); try { await fn(); console.log(`  ok    ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.stack ?? e).split("\n").slice(0, 7).join("\n        ")}`); const q = pages.filter((x) => !x.isClosed()).at(-1); if (q) await q.screenshot({ path: `/tmp/business-portal-e2e/fail-${failed}.png` }).catch(() => {}); if (process.env.BAIL) process.exit(1); } }
const pages = [];
async function open(browser, device, more = {}) {
  const c = await browser.newContext({ ...DEVICES[device], locale: "en-GB", timezoneId: "Asia/Kuala_Lumpur", ...more }), p = await c.newPage(); pages.push(p); p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => problems.push(`${p.url()} ${e.message}`)); return p;
}
async function login(p, who) { await p.goto(BASE + "/login"); await p.getByLabel("Email").fill(`${who}@demo.test`); await p.getByLabel("Password", { exact: true }).fill(PASSWORD); await p.getByRole("button", { name: "Sign in" }).click(); await p.waitForURL((u) => !u.pathname.startsWith("/login")); }
/** Opens an address, waits for its content, and checks that nothing sticks out sideways. */
async function go(p, url) { await p.goto(BASE + url); await p.locator("h1").first().waitFor(); assert.ok(!/could not be loaded|went wrong/.test(await p.locator("h1").first().innerText()), `${url} shows an error page`); await fits(p); }
async function fits(p) { const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${p.url()} is ${over}px too wide`); const d = p.locator("[role=dialog]"); if (await d.count()) { const x = await d.last().evaluate((e) => e.scrollWidth - e.clientWidth); assert.ok(x <= 1, `dialog on ${p.url()} is ${x}px too wide`); } }
/** Fills one control found by its label, whatever kind it is. */
async function set(scope, label, value) {
  const el = scope.getByLabel(new RegExp("^" + label.replace(/[()?.*+]/g, "\\$&"))).first(); await el.waitFor(); const kind = await el.evaluate((e) => (e.tagName === "SELECT" ? "select" : e.tagName === "BUTTON" ? "combo" : e.type));
  if (kind === "select") { const v = await el.evaluate((e, t) => [...e.options].find((o) => o.text === t)?.value ?? [...e.options].find((o) => o.text.startsWith(t))?.value ?? [...e.options].find((o) => o.text.includes(t))?.value, value); assert.notEqual(v, undefined, `"${value}" is not offered under ${label}`); await el.selectOption(v); }
  else if (kind === "combo") { await el.click(); const s = scope.getByPlaceholder("Search").first(); if (await s.isVisible().catch(() => false)) await s.fill(value); await scope.getByRole("option", { name: new RegExp(value.replace(/[()?.*+]/g, "\\$&")) }).first().click(); }
  else if (kind === "checkbox") await el.setChecked(value); else await el.fill(value);
}
/** Presses the button that opens a form, fills it, saves it and waits until it is closed. */
async function form(p, button, values, save = "Save") {
  if (button) await p.getByRole("button", { name: button, exact: true }).first().click();
  const d = p.getByRole("dialog"); await d.waitFor(); for (const [k, v] of Object.entries(values)) await set(d, k, v); await fits(p);
  await d.getByRole("button", { name: save, exact: true }).click(); await Promise.race([d.waitFor({ state: "detached" }), d.getByRole("alert").first().waitFor().then(async () => { throw new Error("the form says: " + (await d.getByRole("alert").allTextContents()).join(" | ")); })]);
}
const num = (t) => Number(String(t).replace(/RM|,|\s/g, ""));
/** Reads the last figure of a row in a report, as shown on the phone. */
async function figure(p, slug, row, params = "p=year") {
  await go(p, `/reports/${slug}?${params}`);
  const v = await p.evaluate((name) => { for (const r of document.querySelectorAll("main section ul li, main tbody tr")) { if (!r.getClientRects().length) continue; const t = r.tagName === "TR" ? [...r.cells].map((c) => c.textContent.trim()) : [...r.querySelectorAll(":scope > * > div:first-child > span, :scope > * > span")].map((c) => c.textContent.trim()); if (t.includes(name)) return t.filter(Boolean).at(-1); } return null; }, row);
  return v === null ? null : num(v);
}
/** The amount shown under a small heading (Outstanding, Total, ...). */
const fact = async (p, label) => num(await p.locator("dt", { hasText: new RegExp(`^${label}$`) }).first().locator("xpath=following-sibling::dd[1]").textContent());
/** The month the financial year starts in: 0 = this month, 1 = next month, null = January. Keeps the tests right on any day of the year. */
const THIS_YEAR = new Date(Date.now() + 8 * 3600e3).getUTCFullYear(), fyStart = async (p, n) => {
  const m = n === null ? 0 : (new Date(Date.now() + 8 * 3600e3).getUTCMonth() + n) % 12; await go(p, "/settings"); await p.locator("section", { hasText: "Accounting rules" }).last().getByRole("button", { name: "Edit" }).click();
  await form(p, null, { "Financial year starts in": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m] });
};
const done = async (b) => { await b.close(); if (problems.length) { failed++; console.log("  FAIL  script errors in the browser:\n        " + [...new Set(problems)].join("\n        ")); } console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0); };
module.exports = { THIS_YEAR, fyStart, chromium, assert, path, BASE, PASSWORD, step, open, login, go, fits, set, form, figure, fact, num, done };
