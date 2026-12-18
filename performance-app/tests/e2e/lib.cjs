// Shared helpers for the NGShot browser tests (real GoTrue + PostgREST from coach-portal/tests/e2e/stack.sh).
const { execFileSync } = require("child_process");
const BASE = process.env.NG_BASE || "http://localhost:4173";
const API = "http://127.0.0.1:54321";
const env = Object.fromEntries(require("fs").readFileSync("/tmp/coach-portal-e2e/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
const ANON = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PW = "Birdie2026";
const sql = (q) => execFileSync("psql", ["-h", "127.0.0.1", "-p", "55440", "-U", "postgres", "-d", "postgres", "-tAqX", "-c", q], { encoding: "utf8" }).trim();
let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) { pass++; console.log("ok   " + name); } else { fail++; console.log("FAIL " + name + (extra ? "  -> " + extra : "")); } };
// Fresh start: remove accounts from an earlier run (rows cascade).
const reset = () => sql("delete from auth.users where email like '%@example.com'");
const signUp = async (email, name, role = "player") => {
  const r = await fetch(`${API}/auth/v1/signup`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const j = await r.json();
  if (!j.user) throw new Error("signup failed " + JSON.stringify(j));
  sql(`update profiles set full_name='${name}', role='${role}' where id='${j.user.id}'`);
  return { id: j.user.id, email, token: j.access_token };
};
const login = async (page, email) => {
  await page.goto(BASE + "/profile");
  await page.waitForSelector('input[type=email]');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', PW);
  await page.click('form:has(input[type=email]) button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('input[type=email]'), null, { timeout: 15000 });
};
const finish = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };
module.exports = { reset, BASE, API, ANON, PW, sql, check, signUp, login, finish };
