// Phase 2 end-to-end test: locations, programmes, coaches, students, settings,
// dashboards, manager permissions and the phone "More" menu.
// Needs: local Supabase right after `npx supabase db reset` (development seed
// loaded), the app on http://localhost:3000 using local Supabase, the local
// SUPABASE_SECRET_KEY in the environment, and Playwright.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/phase2.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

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

async function setupUsers() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['p2owner@nusa.test', 'Ain Owner', { account_type: 'staff_invite' }],
    ['p2mgr@nusa.test', 'Mira Manager', { account_type: 'staff_invite' }],
    ['p2coach@nusa.test', 'Hafiz Rahman', { account_type: 'staff_invite' }],
    ['p2parent@nusa.test', 'Nurul Huda', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p2owner@nusa.test')");
  // The Super Admin grants the staff roles (same RPC the Users screen uses).
  psql(`begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='p2owner@nusa.test'), 'role','authenticated')::text, true);
    set local role authenticated;
    select public.grant_role((select id from profiles where email='p2mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p2coach@nusa.test'), 'coach');
    commit;`);
}

async function login(browser, email, opts = {}) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  const ctx = await browser.newContext(opts.mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

/** Submits a form, waits for the server action to answer and the page to re-render, returns the form's message. */
async function submitAndRead(page, form, buttonText) {
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE), { timeout: 60000 });
  await form.locator(`button[type=submit]:has-text("${buttonText}")`).click();
  await answered;
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  const box = form.locator('[role=alert], [role=status]');
  return (await box.count()) ? ((await box.first().textContent()) ?? '').trim() : '';
}

(async () => {
  await setupUsers();
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Admin
  const a = await login(browser, 'p2owner@nusa.test');

  // Locations: create
  await a.goto(`${BASE}/admin/locations/new`, { waitUntil: 'networkidle' });
  await a.fill('#name', 'NUSA Test Bay — Bangi');
  await a.fill('#address_line1', '1 Jalan Ujian');
  await a.fill('#postcode', '43650');
  await a.fill('#city', 'Bangi');
  await a.selectOption('#state', 'Selangor');
  await a.fill('#max_concurrent_sessions', '3');
  await a.click('button:has-text("Create location")');
  await a.waitForURL(/\/admin\/locations\/[0-9a-f-]+\?created=1/, { timeout: 60000 });
  await a.waitForLoadState('networkidle');
  const locId = a.url().split('/locations/')[1].split('?')[0];
  check('location created and saved', psql(`select slug || '|' || max_concurrent_sessions from locations where id='${locId}'`) === 'nusa-test-bay-bangi|3');

  // Opening hours: overlap refused, then valid hours saved
  const hours = a.locator('form', { has: a.locator('button:has-text("Save hours")') });
  await hours.locator('input[name=d1_open]').check();
  await hours.locator('input[name=d1_s1]').fill('08:00');
  await hours.locator('input[name=d1_e1]').fill('12:00');
  await hours.locator('div.flex-wrap', { has: a.locator('input[name=d1_s1]') }).locator('button:has-text("Add break")').click();
  await hours.locator('input[name=d1_s2]').fill('11:00');
  await hours.locator('input[name=d1_e2]').fill('14:00');
  let msg = await submitAndRead(a, hours, 'Save hours');
  check('overlapping opening hours refused', /overlap/i.test(msg), msg);
  check('refused hours not saved', psql(`select count(*) from location_operating_hours where location_id='${locId}'`) === '0');
  await hours.locator('input[name=d1_s2]').fill('14:00');
  await hours.locator('input[name=d1_e2]').fill('21:00');
  await hours.locator('input[name=d6_open]').check();
  await hours.locator('input[name=d6_s1]').fill('08:00');
  await hours.locator('input[name=d6_e1]').fill('15:00');
  msg = await submitAndRead(a, hours, 'Save hours');
  check('opening hours saved', psql(`select count(*) from location_operating_hours where location_id='${locId}'`) === '3', msg);

  // Closures
  const closure = a.locator('form', { has: a.locator('input[name=starts_on]') });
  await closure.locator('input[name=starts_on]').fill('2027-03-31');
  await closure.locator('input[name=ends_on]').fill('2027-04-01');
  await closure.locator('input[name=reason]').fill('Hari Raya Aidilfitri');
  await submitAndRead(a, closure, 'Add');
  check('closure saved', psql(`select reason from location_closures where location_id='${locId}'`) === 'Hari Raya Aidilfitri');

  // Facilities: add, then duplicate name refused
  const fac = a.locator('form', { has: a.locator('button:has-text("Add facility")') });
  await fac.locator('input[name=name]').fill('Bay 1');
  await fac.locator('select[name=facility_type]').selectOption('simulator');
  await fac.locator('input[name=is_bookable]').check();
  await submitAndRead(a, fac, 'Add facility');
  check('facility saved', psql(`select is_bookable from location_facilities where location_id='${locId}' and name='Bay 1'`) === 't');
  await fac.locator('input[name=name]').fill('Bay 1');
  msg = await submitAndRead(a, fac, 'Add facility');
  check('duplicate facility name refused', /already has a facility/i.test(msg), msg);

  // Programmes: create, then offer at the new location with its own price
  await a.goto(`${BASE}/admin/programmes/new`, { waitUntil: 'networkidle' });
  await a.fill('#name', 'Ladies Clinic');
  await a.selectOption('#category', 'group');
  await a.selectOption('#audience', 'adult');
  await a.fill('#default_duration_minutes', '90');
  await a.fill('#max_participants', '6');
  await a.fill('#base_price_myr', '120');
  await a.click('button:has-text("Create programme")');
  await a.waitForURL(/\/admin\/programmes\/[0-9a-f-]+\?created=1/, { timeout: 60000 });
  await a.waitForLoadState('networkidle');
  const progId = a.url().split('/programmes/')[1].split('?')[0];
  const locs = a.locator('form', { has: a.locator('button:has-text("Save locations & prices")') });
  await locs.locator(`input[name="offer_${locId}"]`).check();
  await locs.locator(`input[name="price_${locId}"]`).fill('99.50');
  await locs.locator('input[name="offer_5eed0000-0000-0000-0000-000000000001"]').check();
  await submitAndRead(a, locs, 'Save locations & prices');
  check('programme offered at 2 locations with a location price',
    psql(`select count(*) || '|' || max(price_myr) from programme_locations where programme_id='${progId}'`) === '2|99.50');
  await locs.locator('input[name="offer_5eed0000-0000-0000-0000-000000000001"]').uncheck();
  await submitAndRead(a, locs, 'Save locations & prices');
  check('unticked location removed from programme', psql(`select count(*) from programme_locations where programme_id='${progId}'`) === '1');

  // Coaches: add two locations, switch home base, removal blocked by an upcoming lesson
  const coachId = psql("select c.id from coaches c join profiles p on p.id=c.profile_id where p.email='p2coach@nusa.test'");
  await a.goto(`${BASE}/admin/coaches/${coachId}`, { waitUntil: 'networkidle' });
  const addLoc = a.locator('form', { has: a.locator('select[name=location_id]') });
  await addLoc.locator('select[name=location_id]').selectOption(locId);
  await submitAndRead(a, addLoc, 'Add');
  await a.waitForLoadState('networkidle');
  await addLoc.locator('select[name=location_id]').selectOption('5eed0000-0000-0000-0000-000000000001');
  await submitAndRead(a, addLoc, 'Add');
  check('coach assigned to 2 locations, first is home base',
    psql(`select count(*) || '|' || bool_or(is_primary and location_id='${locId}') from coach_locations where coach_id='${coachId}'`) === '2|true');
  await a.goto(`${BASE}/admin/coaches/${coachId}`, { waitUntil: 'networkidle' });
  await a.click('button:has-text("Make home base")');
  await a.waitForTimeout(1500);
  await a.waitForLoadState('networkidle');
  check('home base switched', psql(`select location_id from coach_locations where coach_id='${coachId}' and is_primary`) === '5eed0000-0000-0000-0000-000000000001');
  psql(`insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
        values ('${coachId}', '${locId}', '${progId}', '2031-01-07 09:00+08', '2031-01-07 10:30+08')`);
  await a.goto(`${BASE}/admin/coaches/${coachId}`, { waitUntil: 'networkidle' });
  const row = a.locator('li', { hasText: 'NUSA Test Bay' });
  await row.locator('button[type=button]:has-text("Remove")').click();
  await row.locator('dialog button[type=submit]:has-text("Remove")').click();
  await row.locator('p[role=alert]').waitFor({ timeout: 60000 });
  msg = (await row.locator('p[role=alert]').textContent()).trim();
  check('coach with upcoming lessons cannot be removed from location', /upcoming lessons/i.test(msg), msg);
  check('coach location kept', psql(`select count(*) from coach_locations where coach_id='${coachId}'`) === '2');

  // Closing a location with upcoming lessons is refused
  await a.goto(`${BASE}/admin/locations/${locId}`, { waitUntil: 'networkidle' });
  await a.click('button:has-text("Close location")');
  await a.click('dialog[open] button[type=submit]');
  await a.locator('p[role=alert]').first().waitFor({ timeout: 60000 });
  check('location with upcoming lessons cannot be closed', psql(`select is_active from locations where id='${locId}'`) === 't');

  // Students: create adult walk-in with recorded consent
  await a.goto(`${BASE}/admin/students/new`, { waitUntil: 'networkidle' });
  await a.fill('#first_name', 'Daniel');
  await a.fill('#last_name', 'Tan');
  await a.fill('#date_of_birth', '1988-06-15');
  await a.selectOption('#home_location_id', locId);
  await a.fill('#contact_phone', '+60 12-555 0101');
  await a.click('button:has-text("Add student")');
  await a.locator('form [role=alert]').first().waitFor();
  msg = (await a.locator('form [role=alert]').first().textContent()).trim();
  check('student without recorded consent refused', /consent/i.test(msg), msg);
  check('typed student values kept after refusal', (await a.inputValue('#first_name')) === 'Daniel');
  await a.selectOption('#consent_method', 'paper_form');
  await a.fill('#consent_given_by', 'Daniel Tan');
  await a.check('input[name=consent_confirm]');
  await a.click('button:has-text("Add student")');
  await a.waitForURL(/\/admin\/students\/[0-9a-f-]+\?created=1/, { timeout: 60000 });
  await a.waitForLoadState('networkidle');
  const stuId = a.url().split('/students/')[1].split('?')[0];
  check('student + PDPA consent saved',
    psql(`select s.is_junior || '|' || c.consent_type || '|' || c.consent_method from students s join consent_records c on c.student_id=s.id where s.id='${stuId}'`) === 'false|pdpa_processing|paper_form');

  // Assign coach, link guardian, edit golf details
  const assign = a.locator('form', { has: a.locator('select[name=coach_id]') });
  await assign.locator('select[name=coach_id]').selectOption(coachId);
  await submitAndRead(a, assign, 'Assign');
  check('main coach assigned', psql(`select is_primary from student_coaches where student_id='${stuId}' and coach_id='${coachId}'`) === 't');
  const link = a.locator('form', { has: a.locator('input[name=email][type=email]') }).last();
  await link.locator('input[name=email]').fill('nobody@nusa.test');
  msg = await submitAndRead(a, link, 'Link guardian');
  check('unknown parent email refused', /No active parent account/i.test(msg), msg);
  await link.locator('input[name=email]').fill('p2parent@nusa.test');
  await link.locator('select[name=relationship]').selectOption('other');
  msg = await submitAndRead(a, link, 'Link guardian');
  check('guardian linked', psql(`select count(*) from parent_students where student_id='${stuId}'`) === '1', msg);
  const edit = a.locator('form', { has: a.locator('button:has-text("Save student")') });
  await edit.locator('input[name=handicap]').fill('18.4');
  await edit.locator('input[name=goals]').fill('Break 80 this season');
  await submitAndRead(a, edit, 'Save student');
  check('student golf details saved', psql(`select handicap || '|' || goals from students where id='${stuId}'`) === '18.4|Break 80 this season');

  // Search and filters
  await a.goto(`${BASE}/admin/students?q=daniel+tan`, { waitUntil: 'networkidle' });
  check('search finds student by full name', (await a.locator('a:visible', { hasText: 'Daniel Tan' }).count()) === 1);
  await a.goto(`${BASE}/admin/students?type=junior`, { waitUntil: 'networkidle' });
  check('junior filter excludes adults', (await a.locator('a:visible', { hasText: 'Daniel Tan' }).count()) === 0);

  // Settings: valid change saved, out-of-range refused
  await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  const booking = a.locator('form', { has: a.locator('input[name="v_booking.min_lead_hours"]') });
  await booking.locator('input[name="v_booking.min_lead_hours"]').fill('24');
  await submitAndRead(a, booking, 'Save');
  check('setting saved with who changed it',
    psql("select s.value::text || '|' || p.email from system_settings s join profiles p on p.id=s.updated_by where key='booking.min_lead_hours'") === '24|p2owner@nusa.test');
  await booking.locator('input[name="v_booking.max_advance_days"]').fill('999');
  check('browser blocks an out-of-range number', await booking.locator('input[name="v_booking.max_advance_days"]').evaluate((el) => !el.checkValidity()));
  await booking.evaluate((f) => { f.noValidate = true; }); // prove the server refuses it too
  msg = await submitAndRead(a, booking, 'Save');
  check('out-of-range setting refused', /between/i.test(msg) && psql("select value from system_settings where key='booking.max_advance_days'") === '60', msg);

  // Academy name: saved in Settings, shown at once on the logo, titles and sign-up text
  const nameForm = a.locator('form', { has: a.locator('input[name="v_academy.name"]') });
  const saveName = async (name) => {
    await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
    await nameForm.locator('input[name="v_academy.name"]').fill(name);
    await submitAndRead(a, nameForm, 'Save');
    await a.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    return (await a.locator('aside a').first().innerText()).trim();
  };
  let shellLogo = await saveName('Nusa');
  check('one-word name: logo shows only the wordmark', shellLogo === 'NUSA', shellLogo);
  shellLogo = await saveName('Nusa Golf');
  check('two-word name: wordmark with a second line', /^NUSA\s+Golf$/i.test(shellLogo) && !/golf academy/i.test(await a.locator('body').innerText()), shellLogo);
  check('page title follows the academy name', /· Nusa Golf$/.test(await a.title()), await a.title());
  {
    const anon = await browser.newPage();
    await anon.goto(`${BASE}/signup`, { waitUntil: 'networkidle' });
    const text = await anon.locator('body').innerText();
    check('signed-out pages use the new name', text.includes('I agree to Nusa Golf processing') && !/golf academy/i.test(text) && /Nusa Golf/.test(await anon.title()), await anon.title());
    await anon.close();
  }
  shellLogo = await saveName('NUSA Golf Academy'); // back to the seed name for the other suites
  check('name change can be undone', /NUSA\s+Golf Academy/i.test(shellLogo), shellLogo);

  // Dashboard figures come from the database
  await a.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  const dash = await a.locator('main').textContent();
  check('dashboard shows per-location figures', dash.includes('By location') && dash.includes('NUSA Test Bay — Bangi'));
  await a.screenshot({ path: `${SHOTS}/p2-admin-dashboard.png`, fullPage: true });

  // ---------------------------------------------------------------- Parent sees the linked student
  const pa = await login(browser, 'p2parent@nusa.test');
  check('linked guardian sees the student in the parent portal', (await pa.locator('main').textContent()).includes('Daniel'));

  // ---------------------------------------------------------------- Manager: default permissions
  const m = await login(browser, 'p2mgr@nusa.test');
  await m.goto(`${BASE}/manager/locations`, { waitUntil: 'networkidle' });
  check('manager can manage locations (default permission)', (await m.locator('h1').textContent()).includes('Coaching locations'));
  const nav = await m.locator('aside nav').textContent();
  check('manager menu hides Programmes and Settings by default', !nav.includes('Programmes') && !nav.includes('Settings'));
  // loading.tsx streams the shell first, so a blocked page answers 200 with the not-found UI.
  const blocked = async (path) => {
    await m.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const body = await m.locator('body').textContent();
    return /off the fairway/i.test(body) && (await m.locator('form').count()) === 0 && !/Ladies Clinic|max_advance_days/.test(body);
  };
  const b1 = await blocked('/manager/programmes');
  const b2 = await blocked('/manager/settings');
  check('manager blocked from programmes and settings without permission', b1 && b2, `${b1}/${b2}`);
  await m.goto(`${BASE}/manager/students/${stuId}`, { waitUntil: 'networkidle' });
  check('manager sees student detail', (await m.locator('h1').textContent()).includes('Daniel Tan'));

  // Super Admin grants programmes.manage → manager gets the screen
  psql(`begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='p2owner@nusa.test'), 'role','authenticated')::text, true);
    set local role authenticated;
    select public.set_role_permission('manager', 'programmes.manage', true);
    commit;`);
  const r3 = await m.goto(`${BASE}/manager/programmes`, { waitUntil: 'networkidle' });
  check('granted permission opens the programmes screen for managers', r3.status() === 200 && (await m.locator('aside nav').textContent()).includes('Programmes'));

  // ---------------------------------------------------------------- Coach cannot reach staff screens
  const c = await login(browser, 'p2coach@nusa.test');
  await c.goto(`${BASE}/admin/students`);
  await c.waitForLoadState('networkidle');
  check('coach cannot open admin student list', !c.url().includes('/admin/students'));
  const r4 = await c.goto(`${BASE}/manager/locations`);
  await c.waitForLoadState('networkidle');
  check('coach cannot open manager locations', !c.url().includes('/manager/locations') || r4.status() === 404);

  // ---------------------------------------------------------------- Phone: "More" menu
  const ph = await login(browser, 'p2owner@nusa.test', { mobile: true });
  await ph.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
  await ph.click('nav button:has-text("More")');
  await ph.click('#more-menu a:has-text("Settings")');
  await ph.waitForURL('**/admin/settings', { timeout: 60000 });
  check('phone "More" menu reaches Settings', ph.url().endsWith('/admin/settings'));
  await ph.goto(`${BASE}/admin/locations/${locId}`, { waitUntil: 'networkidle' });
  await ph.screenshot({ path: `${SHOTS}/p2-location-mobile.png` });
  await ph.goto(`${BASE}/admin/students/${stuId}`, { waitUntil: 'networkidle' });
  await ph.screenshot({ path: `${SHOTS}/p2-student-mobile.png` });
  await ph.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await ph.screenshot({ path: `${SHOTS}/p2-dashboard-mobile.png`, fullPage: true });

  await browser.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(failed.length ? `E2E: ${failed.length} FAILED` : `E2E: ALL ${results.length} PASSED`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
