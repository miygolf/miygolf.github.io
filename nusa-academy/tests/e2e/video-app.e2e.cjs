// The academy's outside video app (CoachNow, Skillest…) as a menu tab:
// the Super Admin sets its name and link in Settings → Swing videos (https
// only), coaches, students and parents then see a tab that opens it in a new
// tab (sidebar and the phone "More" menu), staff portals do not, and emptying
// the link removes the tab. Each coach can also set their own profile link
// (My account, or staff on the coach's page): their students and parents then
// get that link; with two coaches the tab opens a page listing both; a coach
// with no link falls back to the academy's.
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
    ['vacoach2@nusa.test', 'Val Coach', { account_type: 'staff_invite' }],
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
    select public.grant_role((select id from profiles where email='vacoach2@nusa.test'), 'coach');
    commit;`);
  // The parent's child is the test student.
  psql(`insert into parent_students (parent_id, student_id)
        select pa.id, st.id from parents pa join profiles pp on pp.id = pa.profile_id, students st join profiles sp on sp.id = st.profile_id
        where pp.email = 'vaparent@nusa.test' and sp.email = 'vastudent@nusa.test'`);
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t
        where p.email like 'va%@nusa.test' on conflict do nothing`);
}

async function login(browser, email, phone = false) {
  const ctx = await browser.newContext(phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1360, height: 900 } });
  // Never reach the real sites from a test: answer the links here.
  await ctx.route('https://app.coachnow.io/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>CoachNow</title>ok' }));
  await ctx.route('https://skillest.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Skillest</title>ok' }));
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

const tab = (page, href = LINK) => page.locator(`aside nav a[data-external][href="${href}"]`);
const VIC = 'https://app.coachnow.io/vic';
const VAL = 'https://skillest.com/val';
const assign = (coachEmail, primary) =>
  psql(`insert into student_coaches (student_id, coach_id, is_primary)
        select st.id, co.id, ${primary} from students st join profiles sp on sp.id = st.profile_id, coaches co join profiles cp on cp.id = co.profile_id
        where sp.email = 'vastudent@nusa.test' and cp.email = '${coachEmail}'`);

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

  // ---------------------------------------------------------------- Each coach's own profile link
  await c.goto(`${BASE}/account#video-app`, { waitUntil: 'networkidle' });
  const mine = c.locator('[data-testid=my-video-app]');
  await mine.locator('input[name=video_app_url]').fill('http://app.coachnow.io/vic');
  await mine.locator('button[type=submit]').click();
  check('a coach\'s http link is refused', await mine.locator('text=full https:// address').first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  await mine.locator('input[name=video_app_url]').fill(VIC);
  await mine.locator('button[type=submit]').click();
  check('a coach saves their own profile link', await mine.locator('text=Your students now see a tab').waitFor({ timeout: 15000 }).then(() => true, () => false));
  check('it is stored on the coach', psql("select video_app_url from coaches co join profiles p on p.id = co.profile_id where p.email = 'vacoach@nusa.test'") === VIC);
  await c.goto(`${BASE}/coach`, { waitUntil: 'networkidle' });
  check('the coach\'s own tab opens their profile', (await tab(c, VIC).count()) === 1);

  assign('vacoach@nusa.test', true);
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('a student of that coach gets the coach\'s link', (await tab(s, VIC).count()) === 1 && (await tab(s).count()) === 0);
  await p.goto(`${BASE}/parent`, { waitUntil: 'networkidle' });
  check('so does their parent', (await tab(p, VIC).count()) === 1);

  // Staff set the second coach's link on the coach's page.
  const valId = psql("select co.id from coaches co join profiles p on p.id = co.profile_id where p.email = 'vacoach2@nusa.test'");
  await a.goto(`${BASE}/admin/coaches/${valId}`, { waitUntil: 'networkidle' });
  await a.fill('input[name=video_app_name]', 'Skillest');
  await a.fill('input[name=video_app_url]', VAL);
  await a.click('button:has-text("Save coach")');
  check('staff set a coach\'s link', await a.locator('text=Coach saved').waitFor({ timeout: 15000 }).then(() => true, () => false));
  check('it is stored', psql(`select video_app_name || ' ' || video_app_url from coaches where id = '${valId}'`) === `Skillest ${VAL}`);

  assign('vacoach2@nusa.test', false);
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  const list = s.locator('aside nav a[href="/student/video-app"]');
  check('with two coaches the tab opens a list', (await list.count()) === 1 && ((await list.textContent()) ?? '').includes('Video apps'));
  await list.click();
  await s.waitForURL('**/student/video-app');
  const items = s.locator('[data-testid=video-app-list] li');
  await items.nth(1).waitFor({ timeout: 15000 }).catch(() => {});
  check('the list shows both coaches, primary first', (await items.count()) === 2 && ((await items.nth(0).textContent()) ?? '').includes('Vic Coach') && ((await items.nth(1).textContent()) ?? '').includes('Val Coach'));
  const [skill] = await Promise.all([s.context().waitForEvent('page'), items.nth(1).locator('a:has-text("Open Skillest")').click()]);
  await skill.waitForLoadState();
  check('each button opens that coach\'s profile', skill.url() === VAL, skill.url());
  await s.setViewportSize({ width: 412, height: 860 });
  await s.screenshot({ path: path.join(SHOTS, 'video-app-list-phone.png'), fullPage: true });
  await s.setViewportSize({ width: 1360, height: 900 });
  await p.goto(`${BASE}/parent/video-app`, { waitUntil: 'networkidle' });
  check('parents get the same list', (await p.locator('[data-testid=video-app-list] li').count()) === 2);

  // Coaches without a link use the academy's: two coaches on it share one tab.
  await c.goto(`${BASE}/account#video-app`, { waitUntil: 'networkidle' });
  await mine.locator('input[name=video_app_url]').fill('');
  await mine.locator('button[type=submit]').click();
  check('a coach can clear their link', await mine.locator('text=Removed').waitFor({ timeout: 15000 }).then(() => true, () => false));
  psql(`update coaches set video_app_name = null, video_app_url = null where id = '${valId}'`);
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('with no coach links, the academy link is used once', (await tab(s).count()) === 1 && (await s.locator('aside nav a[href="/student/video-app"]').count()) === 0);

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
