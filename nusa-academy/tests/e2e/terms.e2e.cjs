// Terms & Conditions and the late-cancellation fee, end to end:
// the terms page and PDF, the "I agree" tick when buying a package (refused
// without it), the 50 % fee shown before and after a late cancellation of a
// single lesson, paying it, the admin waiving another one, and publishing a
// new version from Settings.
// Needs: local Supabase right after `npx supabase db reset` (development seed
// loaded), the app on http://localhost:3000 using local Supabase, the local
// SUPABASE_SECRET_KEY in the environment, and Playwright.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/terms.e2e.cjs
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const LOC = '7e2e0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001'; // seed: Private Lesson
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
const asUser = (email, sql) =>
  psql(`begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='${email}'), 'role','authenticated')::text, true);
    set local role authenticated;
    ${sql};
    commit;`);

async function setup() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['tcowner@nusa.test', 'Ain Owner', { account_type: 'staff_invite' }],
    ['tccoach@nusa.test', 'Aiman Coach', { account_type: 'staff_invite' }],
    ['tcstudent@nusa.test', 'Sara Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('tcowner@nusa.test')");
  asUser('tcowner@nusa.test', "select public.grant_role((select id from profiles where email='tccoach@nusa.test'), 'coach')");
  // A bay with no opening hours, so lessons can sit at any time for the test.
  psql(`insert into locations (id, name, slug, address_line1, city, state) values ('${LOC}', 'T&C Bay', 'tc-bay', '1 Jalan Ujian', 'Shah Alam', 'Selangor');
        insert into coach_locations (coach_id, location_id) select id, '${LOC}' from coaches where display_name = 'Aiman Coach';
        insert into programme_locations (programme_id, location_id) values ('${PRIVATE}', '${LOC}');
        insert into packages (name, audience, price_myr, credits, validity_days, is_active, sort_order) values ('T&C Five', 'all', 500, 5, 60, true, 1);`);
}

/** A confirmed single lesson (RM200, no package) starting in `hours` hours. */
function lesson(hours) {
  return psql(`with s as (
      insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity)
      select c.id, '${LOC}', '${PRIVATE}', now() + interval '${hours} hours', now() + interval '${hours + 1} hours', 1
      from coaches c where c.display_name = 'Aiman Coach' returning id, coach_id, starts_at, ends_at)
    insert into bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr)
    select s.id, st.id, s.coach_id, '${LOC}', '${PRIVATE}', s.starts_at, s.ends_at, 'confirmed', 'staff_created', 200
    from s, students st where st.first_name = 'Sara' returning id`).split('\n')[0];
}

async function login(browser, email) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`);
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

const seen = (page, selector) =>
  page.locator(selector).first().waitFor({ timeout: 15000 }).then(() => true, () => false);

(async () => {
  await setup();
  const sara = psql("select id from students where first_name='Sara'");
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Terms page and PDF
  const signedOut = await (await browser.newContext()).newPage();
  await signedOut.goto(`${BASE}/terms`, { waitUntil: 'networkidle' });
  check('signed-out visitors are sent to sign in', signedOut.url().includes('/login'));

  const s = await login(browser, 'tcstudent@nusa.test');
  await s.goto(`${BASE}/terms`, { waitUntil: 'networkidle' });
  const termsText = (await s.locator('[data-testid=terms]').textContent()) ?? '';
  check('the terms page shows version 1', termsText.includes('Version 1'));
  check('the fee and window are filled in from the settings', termsText.includes('50% of the lesson price is charged') && termsText.includes('up to 24 hours before'), termsText.slice(0, 80));
  check('no placeholder is left unfilled', !/\{[a-z_]+\}/.test(termsText));
  await s.screenshot({ path: path.join(SHOTS, 'tc-terms.png'), fullPage: true });
  const [download] = await Promise.all([s.waitForEvent('download'), s.click('a:has-text("Download PDF")')]);
  const pdfPath = path.join(SHOTS, 'tc-terms.pdf');
  await download.saveAs(pdfPath);
  const pdf = require('fs').readFileSync(pdfPath);
  check('the PDF downloads', pdf.subarray(0, 5).toString() === '%PDF-' && /terms-v1\.pdf$/.test(download.suggestedFilename()), download.suggestedFilename());
  check('the PDF holds the terms text', pdf.toString('latin1').includes('late cancellation') && /\/Count [1-9]/.test(pdf.toString('latin1')));

  // ---------------------------------------------------------------- Buying a package needs the tick
  await s.goto(`${BASE}/student/packages/buy`, { waitUntil: 'networkidle' });
  await s.locator('button:has-text("Buy T&C Five")').click();
  const dlg = s.locator('dialog[open]');
  await dlg.waitFor();
  check('the buy dialog asks to agree to the terms', (await dlg.locator('[data-testid=terms-tick]').count()) === 1);
  check('the tick names the 50% charge', ((await dlg.locator('[data-testid=terms-tick]').textContent()) ?? '').includes('50%'));
  await s.screenshot({ path: path.join(SHOTS, 'tc-buy.png') });
  await dlg.locator('button[type=submit]:has-text("Continue")').click();
  await s.waitForTimeout(1500);
  check('without the tick nothing is bought', psql(`select count(*) from package_purchases where student_id='${sara}'`) === '0' && (await dlg.isVisible()));
  const toPay = s.waitForURL(/\/student\/packages\/pay\?purchase=/, { timeout: 60000 });
  await dlg.locator('input[name=terms_version_id]').check();
  await dlg.locator('button[type=submit]:has-text("Continue")').click();
  await toPay;
  const purchase = new URL(s.url()).searchParams.get('purchase');
  check('with the tick the purchase is made and the agreement recorded',
    psql(`select count(*) from terms_acceptances where package_purchase_id='${purchase}' and context='package' and late_fee_percent=50`) === '1');
  asUser('tcstudent@nusa.test', `select public.cancel_purchase('${purchase}')`); // so the lessons below stay single lessons

  // ---------------------------------------------------------------- Late cancellation of a single lesson
  const late = lesson(3);
  const waived = lesson(5);
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  await s.locator('li', { has: s.locator('text=T&C Bay') }).first().locator('button[type=button]:has-text("Cancel")').first().click();
  const cdlg = s.locator('dialog[open]');
  await cdlg.waitFor();
  const warn = (await cdlg.textContent()) ?? '';
  check('before cancelling, the student sees the fee', /RM\s?100\.00 \(50% of the lesson price\)/.test(warn), warn.replace(/\s+/g, ' ').slice(0, 120));
  await s.screenshot({ path: path.join(SHOTS, 'tc-cancel.png') });
  await cdlg.locator('button[type=submit]:has-text("Cancel lesson")').click();
  await s.waitForLoadState('networkidle');
  check('after cancelling, the lesson shows its fee', await seen(s, 'text=Late cancellation fee RM'));
  check('the lesson now carries a RM100 fee', psql(`select price_myr::int || '/' || late_fee_percent from bookings where id='${late}'`) === '100/50');

  await s.goto(`${BASE}/student/packages`, { waitUntil: 'networkidle' });
  check('the fee is listed under To pay', await seen(s, 'text=Late cancellation fee (50%)'));
  await s.screenshot({ path: path.join(SHOTS, 'tc-to-pay.png'), fullPage: true });
  const cash = psql("select id from payment_methods where key='cash'");
  asUser('tcstudent@nusa.test', `select public.submit_payment(null, '${late}', '${cash}', 100)`);
  check('the student can pay the fee', psql(`select count(*) from payments where booking_id='${late}' and status='submitted'`) === '1');

  // ---------------------------------------------------------------- Admin waives a fee
  asUser('tcstudent@nusa.test', `select public.cancel_booking('${waived}')`);
  const a = await login(browser, 'tcowner@nusa.test');
  await a.goto(`${BASE}/admin/students/${sara}/packages`, { waitUntil: 'networkidle' });
  check('staff see the fee on the student', await seen(a, 'text=Late cancellation fee (50%)'));
  await a.locator('button:has-text("Waive fee")').first().click();
  const wdlg = a.locator('dialog[open]');
  await wdlg.waitFor();
  await wdlg.locator('textarea, input[name=reason]').first().fill('Family emergency');
  await wdlg.locator('button[type=submit]:has-text("Waive fee")').click();
  await a.waitForLoadState('networkidle');
  await a.waitForTimeout(1000);
  check('the admin waives it with a reason', psql(`select price_myr::int || '/' || late_fee_waived_reason from bookings where id='${waived}'`) === '0/Family emergency');

  // ---------------------------------------------------------------- Admin publishes a new version
  await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  check('settings link to the Terms & Conditions tab', (await a.locator('[data-testid=terms-link] a[href="/admin/terms"]').count()) === 1);
  await a.locator('nav a[href="/admin/terms"]').first().click();
  await a.waitForURL('**/admin/terms');
  await a.waitForLoadState('networkidle');
  const card = a.locator('[data-testid=terms-settings]');
  check('the tab shows the current version', await seen(a, '[data-testid=terms-settings] >> text=version 1'));
  check('the tab shows the fee setting', (await a.locator('[data-testid=terms-rules] input[name="v_booking.late_cancel_fee_percent"]').inputValue()) === '50');
  check('publish waits for a change', await card.locator('button[type=submit]:has-text("Publish as version 2")').isDisabled());
  const box = card.locator('textarea[name=body]');
  await box.fill(((await box.inputValue()) + '\n- Please bring your own water bottle.').trim());
  check('unpublished changes are flagged', await seen(a, '[data-testid=terms-unsaved]'));
  await card.locator('button[role=tab]:has-text("Preview")').click();
  const preview = ((await a.locator('[data-testid=terms-preview]').textContent()) ?? '');
  check('preview shows the new line with the fee filled in', preview.includes('water bottle') && preview.includes('50% of the lesson price'));
  await a.screenshot({ path: path.join(SHOTS, 'tc-preview.png'), fullPage: true });
  await card.locator('button[type=submit]:has-text("Publish as version 2")').click();
  check('version 2 is published', await seen(a, 'text=Version 2 published'));
  check('the version list counts agreements', ((await a.locator('[data-testid=terms-versions]').textContent()) ?? '').includes('agreed'));
  await a.screenshot({ path: path.join(SHOTS, 'tc-terms-tab.png'), fullPage: true });
  await s.goto(`${BASE}/terms`, { waitUntil: 'networkidle' });
  check('students now read version 2', ((await s.locator('[data-testid=terms]').textContent()) ?? '').includes('water bottle'));
  await s.goto(`${BASE}/terms?v=1`, { waitUntil: 'networkidle' });
  check('the earlier version stays readable', await seen(s, 'text=This is an earlier version'));
  await s.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  check('My account shows the last agreement', ((await s.locator('[data-testid=account-terms]').textContent()) ?? '').includes('v1'));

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
