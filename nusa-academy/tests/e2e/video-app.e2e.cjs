// The academy's outside video app (CoachNow, Skillest…) as a menu tab:
// the Super Admin sets its name and link in Settings → Swing videos (https
// only), coaches, students and parents then see a tab that opens it in a new
// tab (sidebar and the phone "More" menu), staff portals do not, and emptying
// the link removes the tab.
// Needs: local Supabase right after `npx supabase db reset`, the app on
// http://localhost:3000 using local Supabase, the local SUPABASE_SECRET_KEY in
// the environment, and Playwright.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/video-app.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const LINK = 'https://app.coachnow.io/';
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};

async function setup() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['vaowner@nusa.test', 'Vera Owner', { account_type: 'staff_invite' }],
    ['vacoach@nusa.test', 'Vic Coach', { account_type: 'staff_invite' }],
    ['vastudent@nusa.test', 'Vina Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['vaparent@nusa.test', 'Vadim Parent', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('vaowner@nusa.test')");
  psql(`begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='vaowner@nusa.test'), 'role','authenticated')::text, true);
    set local role authenticated;
    select public.grant_role((select id from profiles where email='vacoach@nusa.test'), 'coach');
    commit;`);
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t
        where p.email like 'va%@nusa.test' on conflict do nothing`);
}

async function login(browser, email, phone = false) {
  const ctx = await browser.newContext(phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1360, height: 900 } });
  // Never reach the real site from a test: answer the link here.
  await ctx.route('https://app.coachnow.io/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>CoachNow</title>ok' }));
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

const tab = (page) => page.locator(`aside nav a[data-external][href="${LINK}"]`);

(async () => {
  await setup();
  const browser = await chromium.launch();

  const s = await login(browser, 'vastudent@nusa.test');
  check('no tab while no link is set', (await s.locator('nav a[data-external]').count()) === 0);

  // ---------------------------------------------------------------- Admin sets the link
  const a = await login(browser, 'vaowner@nusa.test');
  await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  const form = a.locator('form:has(input[name="v_videos.app_url"])');
  await form.locator('input[name="v_videos.app_name"]').fill('CoachNow');
  await form.locator('input[name="v_videos.app_url"]').fill('http://app.coachnow.io');
  await form.locator('button[type=submit]').click();
  check('a link that is not https is refused', await form.locator('text=full https:// address').waitFor({ timeout: 15000 }).then(() => true, () => false));
  check('nothing was saved', psql("select value #>> '{}' from system_settings where key = 'videos.app_url'") === '');
  await form.locator('input[name="v_videos.app_url"]').fill(LINK);
  await form.locator('button[type=submit]').click();
  check('the Super Admin saves the name and link', await form.locator('text=Saved 2 settings').waitFor({ timeout: 15000 }).then(() => true, () => false));
  check('both are stored', psql("select string_agg(value #>> '{}', ' ' order by key) from system_settings where key in ('videos.app_name','videos.app_url')") === `CoachNow ${LINK}`);
  await a.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  check('staff portals get no tab', (await a.locator('nav a[data-external]').count()) === 0);

  // ---------------------------------------------------------------- Student, coach, parent
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('students see the CoachNow tab', (await tab(s).count()) === 1 && ((await tab(s).textContent()) ?? '').includes('CoachNow'));
  check('it opens in a new tab, safely', (await tab(s).getAttribute('target')) === '_blank' && ((await tab(s).getAttribute('rel')) ?? '').includes('noopener'));
  const [popup] = await Promise.all([s.context().waitForEvent('page'), tab(s).click()]);
  await popup.waitForLoadState();
  check('tapping it opens the video app', popup.url() === LINK, popup.url());
  check('the academy app stays open', s.url().startsWith(BASE));
  await s.screenshot({ path: path.join(SHOTS, 'video-app-student.png') });

  const c = await login(browser, 'vacoach@nusa.test');
  check('coaches see the tab', (await tab(c).count()) === 1);
  const p = await login(browser, 'vaparent@nusa.test');
  check('parents see the tab', (await tab(p).count()) === 1);

  const ph = await login(browser, 'vastudent@nusa.test', true);
  await ph.click('nav button:has-text("More")');
  const more = ph.locator(`#more-menu a[data-external][href="${LINK}"]`);
  check('on a phone it sits under More', (await more.count()) === 1);
  await ph.screenshot({ path: path.join(SHOTS, 'video-app-phone.png') });

  // ---------------------------------------------------------------- Emptying the link removes the tab
  await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  await form.locator('input[name="v_videos.app_url"]').fill('');
  await form.locator('button[type=submit]').click();
  check('the Super Admin can clear the link', await form.locator('text=Saved 1 setting').waitFor({ timeout: 15000 }).then(() => true, () => false));
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('the tab is gone again', (await s.locator('nav a[data-external]').count()) === 0);
  check('the video page in the app still works', (await s.goto(`${BASE}/student/progress`)).status() === 200);

  await browser.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED:', failed.map(([n]) => n).join('; '));
    process.exit(1);
  }
  console.log('ALL PASSED');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
