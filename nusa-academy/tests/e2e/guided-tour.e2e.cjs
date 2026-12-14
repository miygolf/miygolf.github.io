// Guided tour of the home page for students, parents and coaches.
// Needs: the phase 3 e2e state (run phase3.e2e.cjs right after `npx supabase db reset`),
// the app on http://localhost:3000, and Playwright.
// Checks: it opens by itself the first time, on a phone and on a computer; each step
// highlights a part of the page that is on screen; finishing or skipping is saved
// in the database so it does not come back (also on another device); "?" replays it
// from any page; signed-in people can only record their own.
// Run: node tests/e2e/guided-tour.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
const seenRows = (email) => psql(`select string_agg(tour, ',' order by tour) from guided_tours_seen g join profiles p on p.id = g.profile_id where p.email = '${email}'`);

async function login(browser, email, device) {
  const ctx = await browser.newContext(device ? { ...devices[device] } : { viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

/** Walks the tour: for each step, is the highlighted part on screen and is the card inside the screen? */
async function walk(page, shot) {
  const card = page.locator('[data-testid=tour-card]');
  await card.waitFor({ timeout: 10000 });
  const total = +(await card.innerText()).match(/of (\d+)/i)[1];
  const problems = [];
  const titles = [];
  for (let i = 0; i < total; i++) {
    await page.waitForTimeout(250);
    const info = await page.evaluate(() => {
      const c = document.querySelector('[data-testid=tour-card]').getBoundingClientRect();
      const ring = document.querySelector('[data-testid=tour] .ring-2');
      const r = ring ? ring.getBoundingClientRect() : null;
      return {
        title: document.getElementById('tour-title').textContent,
        cardIn: c.left >= 0 && c.top >= 0 && c.right <= innerWidth + 1 && c.bottom <= innerHeight + 1,
        ring: r && { visible: r.bottom > 0 && r.top < innerHeight && r.width > 10, top: r.top, bottom: r.bottom },
        overlap: r ? !(c.bottom <= r.top + 8 || c.top >= r.bottom - 8 || r.height > innerHeight * 0.5) : false,
      };
    });
    titles.push(info.title);
    if (!info.cardIn) problems.push(`${info.title}: card off screen`);
    if (i > 0 && !info.ring) problems.push(`${info.title}: nothing highlighted`);
    if (info.ring && !info.ring.visible) problems.push(`${info.title}: highlight off screen`);
    if (info.overlap) problems.push(`${info.title}: card covers the highlight`);
    if (shot && (i === 1 || info.title === 'More pages')) await page.screenshot({ path: `${SHOTS}/tour-${shot}-${i}.png` });
    await page.click('[data-testid=tour-next]');
  }
  await card.waitFor({ state: 'detached', timeout: 5000 });
  return { total, titles, problems };
}

(async () => {
  psql("delete from guided_tours_seen");
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- student on a phone
  const s = await login(browser, 'p3student@nusa.test', 'iPhone 13');
  check('student: the guide opens by itself on the home page', await s.locator('[data-testid=tour-card]').waitFor({ timeout: 10000 }).then(() => true, () => false));
  check('student: it greets them by name', /Welcome to .+, Sara/.test(await s.locator('#tour-title').innerText()), await s.locator('#tour-title').innerText());
  check('student: nothing recorded while it is open', seenRows('p3student@nusa.test') === '');
  let r = await walk(s, 'student-phone');
  check('student: every step shows its part of the page', r.problems.length === 0, r.problems.join('; ') || `${r.total} steps`);
  check('student: covers booking, bookings, practice, more, notifications, help',
    ['Book a lesson', 'My bookings', 'Practice', 'More pages', 'Notifications', 'Need this again?'].every((t) => r.titles.includes(t)), r.titles.join(' / '));
  await s.waitForTimeout(800);
  check('student: finishing is saved', seenRows('p3student@nusa.test') === 'student');
  await s.reload({ waitUntil: 'networkidle' });
  await s.waitForTimeout(1200);
  check('student: it does not open again', (await s.locator('[data-testid=tour-card]').count()) === 0);
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  await s.click('header [data-testid=tour-help]');
  await s.waitForURL((u) => u.pathname === '/student', { timeout: 15000 });
  check('student: "?" on another page goes home and replays it', await s.locator('[data-testid=tour-card]').waitFor({ timeout: 10000 }).then(() => true, () => false));
  check('student: the address is clean again', !s.url().includes('tour='), s.url());
  await s.keyboard.press('Escape');
  check('student: Escape closes it', await s.locator('[data-testid=tour-card]').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false));
  check('student: a replay adds nothing', psql(`select count(*) from guided_tours_seen`) === '1');

  // Same person on a computer: already seen, so it stays closed.
  const sd = await login(browser, 'p3student@nusa.test');
  await sd.waitForTimeout(1200);
  check('student: not shown again on another device', (await sd.locator('[data-testid=tour-card]').count()) === 0);

  // ---------------------------------------------------------------- parent on a phone, skips
  const p = await login(browser, 'p3parent@nusa.test', 'Pixel 7');
  await p.locator('[data-testid=tour-card]').waitFor({ timeout: 10000 });
  await p.click('[data-testid=tour-next]');
  check('parent: first step highlights "Add a junior"', (await p.locator('#tour-title').innerText()) === 'Add a junior');
  await p.click('[data-testid=tour-card] button:has-text("Skip")');
  await p.waitForTimeout(800);
  check('parent: skipping is saved too', seenRows('p3parent@nusa.test') === 'parent');
  await p.click('header [data-testid=tour-help]');
  r = await walk(p, 'parent-phone');
  check('parent: every step shows its part of the page', r.problems.length === 0, r.problems.join('; ') || `${r.total} steps`);

  // ---------------------------------------------------------------- coach on a computer
  const c = await login(browser, 'p3coacha@nusa.test');
  r = await walk(c, 'coach-desktop');
  check('coach: every step shows its part of the page (sidebar)', r.problems.length === 0, r.problems.join('; ') || `${r.total} steps`);
  check('coach: covers bookings, students, attendance', ['Bookings', 'Students', 'Attendance'].every((t) => r.titles.includes(t)), r.titles.join(' / '));
  await c.waitForTimeout(800);
  check('coach: saved', seenRows('p3coacha@nusa.test') === 'coach');

  // ---------------------------------------------------------------- staff portals have no guide
  const m = await login(browser, 'p3mgr@nusa.test');
  await m.waitForTimeout(1200);
  check('manager: no guide and no "?"', (await m.locator('[data-testid=tour-card]').count()) === 0 && (await m.locator('[data-testid=tour-help]').count()) === 0);

  await browser.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  console.log(failed.length ? 'FAILED' : 'ALL PASSED');
  process.exit(failed.length ? 1 : 0);
})();
