// The demo deployment: example academy for people trying the system.
// Needs: the LOCAL database as a brand-new project filled by the demo scripts,
// and the app built and started in demo mode:
//   (an empty local database: `supabase db reset --no-seed` from a folder whose
//    supabase/migrations is empty, then)
//   bash scripts/demo-reset.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
//   NEXT_PUBLIC_DEMO_MODE=true npm run build && npm start
// Checks: the banner and the one-tap demo sign-in for each role; every role's
// pages open on a phone with example data and no errors; the guide opens on the
// first visit; and what would lock others out (password change, suspending,
// removing roles) or send email (sign-up, invitations, password links) is off.
// Run: node tests/e2e/demo.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');

const BASE = 'http://localhost:3000';
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};

/** Signs in with the demo button for that role, on a phone. */
async function demoLogin(browser, role) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(`page error: ${e.message}`));
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('[data-testid=demo-accounts] button', { hasText: `${role} ·` }).click();
  await page.waitForURL((u) => !/^\/(login)?$/.test(u.pathname), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

async function closeGuide(page) {
  const card = page.locator('[data-testid=tour-card]');
  const shown = await card.waitFor({ timeout: 8000 }).then(() => true, () => false);
  if (shown) await page.click('[aria-label="Close the guide"]');
  return shown;
}

/** Opens every page in the menu and checks it renders cleanly on a phone. */
async function sweep(page, role) {
  const hrefs = await page.evaluate(() =>
    [...new Set([...document.querySelectorAll('nav a[href^="/"]')].map((a) => a.getAttribute('href')))],
  );
  const pages = [...new Set([...hrefs.filter((h) => !h.startsWith('/auth')), '/account', '/notifications'])];
  const bad = [];
  for (const href of pages) {
    page.problems = [];
    const res = await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle' });
    const shape = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      banner: Boolean(document.querySelector('[data-testid=demo-banner]')),
      crashed: /Application error|Something went wrong/i.test(document.body.innerText),
    }));
    const why = [];
    if (!res || res.status() >= 400) why.push(`status ${res && res.status()}`);
    if (shape.overflow > 1) why.push(`scrolls sideways by ${shape.overflow}px`);
    if (!shape.banner) why.push('no demo banner');
    if (shape.crashed) why.push('error screen');
    why.push(...page.problems);
    if (why.length) bad.push(`${href}: ${why.join('; ')}`);
  }
  check(`${role}: all ${pages.length} pages open on a phone with the banner and no errors`, bad.length === 0, bad.join(' | '));
}

(async () => {
  const browser = await chromium.launch();

  // ------------------------------------------------------------------ sign-in page
  const anon = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  await anon.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  const buttons = await anon.locator('[data-testid=demo-accounts] button').allInnerTexts();
  check('sign-in page offers the five demo roles', buttons.length === 5 && ['Super Admin', 'Manager', 'Coach', 'Student', 'Parent'].every((r) => buttons.some((b) => b.startsWith(r))), buttons.join(' / '));
  check('sign-in page shows the demo banner', await anon.locator('[data-testid=demo-banner]').isVisible());
  check('sign-in page has no "Create an account" link', (await anon.locator('a[href="/signup"]').count()) === 0);
  await anon.screenshot({ path: `${SHOTS}/demo-login.png`, fullPage: true });
  await anon.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  check('landing page says "Try the demo"', await anon.locator('a[href="/login"]', { hasText: 'Try the demo' }).isVisible());
  // Sign-up is off: no account is created.
  await anon.goto(`${BASE}/signup`, { waitUntil: 'networkidle' });
  check('sign-up page says it is off', /Creating accounts is off in the demo/.test(await anon.locator('main').innerText()));
  const before = psql('select count(*) from auth.users');
  await anon.fill('input[name=full_name]', 'Visitor Test');
  await anon.fill('input[name=email]', 'visitor@example.com');
  await anon.fill('input[name=password]', 'Visitor-pass-2026');
  for (const box of await anon.locator('input[name=pdpa_consent], input[name=is_adult]').all()) await box.check().catch(() => {});
  await anon.locator('form button[type=submit]').click();
  await anon.waitForTimeout(1500);
  check('sign-up is refused and creates no account', psql('select count(*) from auth.users') === before && /turned off in the demo/.test(await anon.locator('main').innerText()));
  await anon.goto(`${BASE}/forgot-password`, { waitUntil: 'networkidle' });
  await anon.fill('input[name=email]', 'student@demo.nusagolf.com');
  await anon.locator('form button[type=submit]').click();
  await anon.waitForTimeout(1000);
  check('password emails are off', /turned off in the demo/.test(await anon.locator('main').innerText()));

  // ------------------------------------------------------------------ Super Admin
  const admin = await demoLogin(browser, 'Super Admin');
  check('Super Admin: lands on the admin home', admin.url().endsWith('/admin'), admin.url());
  check('Super Admin: the guide opens on the first visit', await closeGuide(admin));
  const adminText = await admin.locator('main').innerText();
  check('Super Admin: home shows example figures', /Students\s*\n\s*11/.test(adminText), adminText.slice(0, 200).replace(/\n/g, ' '));
  await admin.screenshot({ path: `${SHOTS}/demo-admin.png`, fullPage: true });
  await admin.goto(`${BASE}/admin/payments`, { waitUntil: 'networkidle' });
  check('Super Admin: one payment waits to be checked', /Hakimi|Danish/.test(await admin.locator('main').innerText()));
  await admin.goto(`${BASE}/admin/users`, { waitUntil: 'networkidle' });
  const usersText = await admin.locator('main').innerText();
  check('Super Admin: users page lists the demo accounts', ['Ain Zulkifli', 'Mira Hassan', 'Aiman Rashid', 'Sara Lim', 'Nurul Huda'].every((n) => usersText.includes(n)));
  await admin.locator('details summary').first().click();
  check('Super Admin: no Suspend or remove-role buttons in the demo',
    (await admin.getByRole('button', { name: /Suspend|✕/ }).count()) === 0 && /off in the demo/.test(await admin.locator('main').innerText()));
  await admin.getByRole('button', { name: /Invite user/ }).click();
  await admin.fill('#invite_name', 'Visitor Coach');
  await admin.fill('#invite_email', 'visitor.coach@example.com');
  await admin.getByRole('button', { name: 'Send invitation' }).click();
  await admin.waitForTimeout(1200);
  check('Super Admin: invitations are off', /Invitations: This is turned off in the demo/.test(await admin.locator('main').innerText()));
  check('Super Admin: no account was created by the invitation', psql("select count(*) from auth.users where email = 'visitor.coach@example.com'") === '0');
  await sweep(admin, 'Super Admin');

  // ------------------------------------------------------------------ Manager
  const mgr = await demoLogin(browser, 'Manager');
  check('Manager: lands on the manager home', mgr.url().endsWith('/manager'), mgr.url());
  await closeGuide(mgr);
  await sweep(mgr, 'Manager');

  // ------------------------------------------------------------------ Coach
  const coach = await demoLogin(browser, 'Coach');
  check('Coach: lands on the coach home', coach.url().endsWith('/coach'), coach.url());
  await closeGuide(coach);
  const coachText = await coach.locator('main').innerText();
  check('Coach: today shows Sara\'s lesson', /Sara/.test(coachText), coachText.slice(0, 160).replace(/\n/g, ' '));
  await coach.screenshot({ path: `${SHOTS}/demo-coach.png`, fullPage: true });
  await sweep(coach, 'Coach');

  // ------------------------------------------------------------------ Student
  const st = await demoLogin(browser, 'Student');
  check('Student: lands on the student home', st.url().endsWith('/student'), st.url());
  await closeGuide(st);
  check('Student: home greets Sara', /Hi, Sara/.test(await st.locator('main').innerText()));
  await sweep(st, 'Student');
  // Changing the shared password is off.
  await st.goto(`${BASE}/reset-password`, { waitUntil: 'networkidle' });
  const pw = st.locator('input[type=password]');
  await pw.nth(0).fill('Changed-pass-2026');
  await pw.nth(1).fill('Changed-pass-2026');
  await st.locator('form button[type=submit]').click();
  await st.waitForTimeout(1200);
  check('Student: changing the password is off', /Changing the password: This is turned off in the demo/.test(await st.locator('main').innerText()));
  const stillWorks = await demoLogin(browser, 'Student');
  check('Student: the demo password still works', stillWorks.url().endsWith('/student'));

  // ------------------------------------------------------------------ Parent
  const par = await demoLogin(browser, 'Parent');
  check('Parent: lands on the parent home', par.url().endsWith('/parent'), par.url());
  await closeGuide(par);
  const parText = await par.locator('main').innerText();
  check('Parent: home shows both juniors', /Danish/.test(parText) && /Aisyah/.test(parText));
  await sweep(par, 'Parent');

  await browser.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
  console.log('ALL PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
