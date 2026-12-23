// Phase 3 end-to-end test: coach availability and time off, student and
// guardian booking (instant and on request), approval and decline, reschedule,
// cancellation, staff calendar and staff booking, permission blocks.
// Needs: local Supabase right after `npx supabase db reset` (development seed
// loaded), the app on http://localhost:3000 using local Supabase, the local
// SUPABASE_SECRET_KEY in the environment, and Playwright.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/phase3.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const RANGE = '5eed0000-0000-0000-0000-000000000001'; // seed: NUSA Range — Shah Alam (closed Mondays)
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
    ['p3owner@nusa.test', 'Ain Owner', { account_type: 'staff_invite' }],
    ['p3mgr@nusa.test', 'Mira Manager', { account_type: 'staff_invite' }],
    ['p3coacha@nusa.test', 'Aiman Coach', { account_type: 'staff_invite' }],
    ['p3coachb@nusa.test', 'Bella Coach', { account_type: 'staff_invite' }],
    ['p3student@nusa.test', 'Sara Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['p3parent@nusa.test', 'Nurul Huda', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p3owner@nusa.test')");
  asUser('p3owner@nusa.test', `
    select public.grant_role((select id from profiles where email='p3mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p3coacha@nusa.test'), 'coach');
    select public.grant_role((select id from profiles where email='p3coachb@nusa.test'), 'coach')`);
  asUser('p3parent@nusa.test', "select public.register_junior('Danish', 'Huda', (current_date - interval '11 years')::date, 'mother', true)");
  // Both coaches teach at the Range; Coach B approves every booking.
  psql(`insert into coach_locations (coach_id, location_id, is_primary)
        select id, '${RANGE}', true from coaches where display_name in ('Aiman Coach', 'Bella Coach');
        update coaches set auto_booking_enabled = false where display_name = 'Bella Coach';`);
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

async function submitAndRead(page, form, buttonText) {
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE), { timeout: 60000 });
  const button = form.locator(`button[type=submit]:has-text("${buttonText}")`);
  await button.click();
  await answered;
  // The answer has started to arrive; the message shows once the button is free again.
  await button.and(page.locator(':not([disabled])')).waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  const box = form.locator('[role=alert], [role=status]');
  return (await box.count()) ? ((await box.first().textContent()) ?? '').trim() : '';
}

/** Ticks every day and fills 08:00–20:00 (the location's hours still apply). */
async function fillWeek(form) {
  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    await form.locator(`input[name=d${d}_open]`).check();
    await form.locator(`input[name=d${d}_s1]`).fill('08:00');
    await form.locator(`input[name=d${d}_e1]`).fill('20:00');
  }
}

/** Walks the booking flow from the location step and opens the first free time. */
async function pickFirstSlot(page) {
  for (let i = 0; i < 3; i++) {
    const slot = page.locator('a[href*="at="]').first();
    if (await slot.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await slot.click();
      await page.waitForURL(/at=/, { timeout: 30000 });
      await page.waitForLoadState('networkidle');
      return true;
    }
    const before = page.url();
    await page.click('a[aria-label="Next week"]');
    await page.waitForURL((u) => u.href !== before, { timeout: 30000 });
    await page.waitForLoadState('networkidle');
  }
  return false;
}

/** Clicks a link and waits until the next step has rendered. */
async function clickTo(page, selector, urlPart) {
  await page.click(selector);
  await page.waitForURL((u) => u.href.includes(urlPart), { timeout: 30000 });
  await page.waitForLoadState('networkidle');
}

const seen = (page, selector) =>
  page.locator(selector).first().waitFor({ timeout: 15000 }).then(() => true, () => false);

async function confirmBooking(page, label) {
  const done = page.waitForURL(/booked=/, { timeout: 60000 });
  const tick = page.locator('input[name=terms_version_id]');
  if (await tick.count()) await tick.check(); // new bookings ask for the Terms & Conditions
  await page.click(`button[type=submit]:has-text("${label}")`);
  await done;
  await page.waitForLoadState('networkidle');
  return new URL(page.url()).searchParams.get('booked');
}

(async () => {
  await setup();
  const coachA = psql("select id from coaches where display_name='Aiman Coach'");
  const coachB = psql("select id from coaches where display_name='Bella Coach'");
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Coach A: own availability + time off
  const ca = await login(browser, 'p3coacha@nusa.test');
  await ca.goto(`${BASE}/coach/availability`, { waitUntil: 'networkidle' });
  let form = ca.locator('form:has(input[name=location_id])').first();
  await fillWeek(form);
  let msg = await submitAndRead(ca, form, 'Save availability');
  check('coach saves own weekly availability', /saved/i.test(msg), msg);
  check('availability stored (7 days)', psql(`select count(*) from coach_availability where coach_id='${coachA}'`) === '7');

  form = ca.locator('form:has(input[name=d1_open])').first();
  await form.locator('input[name=d1_s1]').fill('12:00');
  await form.locator('input[name=d1_e1]').fill('11:00');
  msg = await submitAndRead(ca, form, 'Save availability');
  check('end before start is refused with a clear message', /after the start/i.test(msg), msg);

  const far = psql("select (current_date + 50)::text");
  form = ca.locator('form:has(input[name=start_date])');
  await form.locator('input[name=start_date]').fill(far);
  await form.locator('input[name=end_date]').fill(far);
  await form.locator('input[name=reason]').fill('Tournament');
  msg = await submitAndRead(ca, form, 'Add time off');
  check('coach adds time off', /time off added/i.test(msg), msg);
  check('time off stored', psql(`select count(*) from coach_time_off where coach_id='${coachA}' and reason='Tournament'`) === '1');
  await ca.goto(`${BASE}/manager/schedule`, { waitUntil: 'networkidle' });
  check('coach cannot open the manager schedule', !ca.url().includes('/manager/schedule'));

  // ---------------------------------------------------------------- Manager: Coach B's availability
  const m = await login(browser, 'p3mgr@nusa.test');
  await m.goto(`${BASE}/manager/coaches/${coachB}/availability`, { waitUntil: 'networkidle' });
  form = m.locator('form:has(input[name=location_id])').first();
  await fillWeek(form);
  msg = await submitAndRead(m, form, 'Save availability');
  check('manager sets another coach\'s availability', /saved/i.test(msg) && psql(`select count(*) from coach_availability where coach_id='${coachB}'`) === '7', msg);

  // ---------------------------------------------------------------- Student: instant booking with Coach A
  const s = await login(browser, 'p3student@nusa.test', { mobile: true });
  check('phone bottom bar shows Book', (await s.locator('nav[aria-label=Main] a:has-text("Book")').count()) > 0);
  await s.goto(`${BASE}/student/book`, { waitUntil: 'networkidle' });
  await clickTo(s, 'a:has-text("NUSA Range")', 'location=');
  await clickTo(s, 'a:has-text("Private Lesson")', 'programme=');
  check('coach A shown as instant, coach B on request',
    (await seen(s, 'a:has-text("Aiman Coach") >> text=Instant')) && (await seen(s, 'a:has-text("Bella Coach") >> text=On request')));
  await clickTo(s, 'a:has-text("Aiman Coach")', 'coach=');
  // Book next week, so the lesson is still outside the 24-hour change window.
  await clickTo(s, 'a[aria-label="Next week"]', 'week=');
  // Wait for next week's times to replace this week's (client navigation).
  await s.waitForFunction(() => {
    const at = [...document.querySelectorAll('a[href*="at="]')].map((a) => new Date(decodeURIComponent(a.href.split('at=')[1].split('&')[0])));
    return at.length > 0 && at.every((d) => d.getTime() > Date.now() + 2 * 864e5);
  }, null, { timeout: 30000 });
  check('free times are listed', await pickFirstSlot(s));
  await s.screenshot({ path: `${SHOTS}/p3-confirm.png` });
  let booked = await confirmBooking(s, 'Confirm booking');
  check('instant booking is confirmed', booked === 'confirmed');
  check('student sees the lesson in My bookings', (await seen(s, 'text=Lesson booked')) && (await seen(s, 'text=Confirmed')));
  const firstId = psql("select b.id from bookings b join students st on st.id=b.student_id where st.first_name='Sara' and b.status='confirmed'");
  check('booking saved as confirmed with a session', psql(`select count(*) from bookings where id='${firstId}' and session_id is not null and method='automatic'`) === '1');
  check('coach A notified', psql(`select count(*) from notifications n join profiles p on p.id=n.recipient_id where p.email='p3coacha@nusa.test' and n.type='booking_confirmed'`) === '1');

  // Request with Coach B
  await s.goto(`${BASE}/student/book?location=${RANGE}&programme=5eed1000-0000-0000-0000-000000000001&coach=${coachB}`, { waitUntil: 'networkidle' });
  // Same week as the first lesson (next week), so the slots are always there;
  // skip the slot the student already holds (students cannot be in two lessons).
  await clickTo(s, 'a[aria-label="Next week"]', 'week=');
  const slots = s.locator('a[href*="at="]');
  await slots.first().waitFor({ timeout: 15000 });
  if ((await slots.count()) > 4) await slots.nth(4).click();
  else await slots.last().click();
  await s.waitForURL(/at=/);
  await s.waitForLoadState('networkidle');
  await s.fill('#note', 'Driver slicing');
  booked = await confirmBooking(s, 'Send request');
  check('booking with coach B becomes a request', booked === 'requested' && (await seen(s, 'text=Request sent')));
  check('request stored without a session',
    psql("select count(*) from bookings b join students st on st.id=b.student_id where st.first_name='Sara' and b.status='requested' and b.session_id is null and b.student_note='Driver slicing'") === '1');

  // ---------------------------------------------------------------- Coach B approves
  const cb = await login(browser, 'p3coachb@nusa.test');
  await cb.goto(`${BASE}/coach/bookings`, { waitUntil: 'networkidle' });
  check('coach B sees the request with the note', await seen(cb, 'text=Driver slicing'));
  const approved = cb.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await cb.click('button:has-text("Approve")');
  await approved;
  await cb.waitForLoadState('networkidle');
  await cb.waitForTimeout(500);
  check('approved request is confirmed', psql("select count(*) from bookings b join students st on st.id=b.student_id where st.first_name='Sara' and b.status='confirmed'") === '2');
  check('student told about the approval', psql("select count(*) from notifications n join profiles p on p.id=n.recipient_id where p.email='p3student@nusa.test' and n.type='booking_confirmed'") === '1');

  // ---------------------------------------------------------------- Parent books for junior → coach B declines
  const p = await login(browser, 'p3parent@nusa.test');
  await p.goto(`${BASE}/parent/book`, { waitUntil: 'networkidle' });
  await clickTo(p, 'a:has-text("NUSA Range")', 'location=');
  check('adult-only programmes hidden for a junior',
    (await seen(p, 'a:has-text("Junior Development")')) && (await p.locator('a:has-text("Adult Group Clinic")').count()) === 0);
  await clickTo(p, 'a:has-text("Junior Development")', 'programme=');
  await clickTo(p, 'a:has-text("Bella Coach")', 'coach=');
  await pickFirstSlot(p);
  booked = await confirmBooking(p, 'Send request');
  check('guardian sends a request for the junior', booked === 'requested');

  await cb.goto(`${BASE}/coach/bookings`, { waitUntil: 'networkidle' });
  await cb.click('button:has-text("Decline")');
  const dlg = cb.locator('dialog[open]');
  await dlg.locator('textarea[name=reason]').fill('Fully booked — please try Saturday');
  const declined = cb.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await dlg.locator('button[type=submit]').click();
  await declined;
  await cb.waitForLoadState('networkidle');
  check('decline stores the reason',
    psql("select count(*) from bookings b join students st on st.id=b.student_id where st.first_name='Danish' and b.status='rejected' and b.rejection_reason like 'Fully booked%'") === '1');
  await p.goto(`${BASE}/parent/bookings`, { waitUntil: 'networkidle' });
  check('guardian sees the decline and the reason', (await seen(p, 'text=Declined')) && (await seen(p, 'text=please try Saturday')));

  // ---------------------------------------------------------------- Student reschedules, then cancels
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  await s.locator(`a[href*="reschedule=${firstId}"]`).click();
  await s.waitForURL(/reschedule=/);
  await s.waitForLoadState('networkidle');
  check('reschedule opens on the time step', await seen(s, 'text=Choose a new time'));
  const later = s.locator('a[href*="at="]');
  if ((await later.count()) > 8) await later.nth(8).click();
  else await pickFirstSlot(s);
  await s.waitForURL(/at=/);
  await s.waitForLoadState('networkidle');
  booked = await confirmBooking(s, 'Confirm booking');
  check('reschedule confirmed', booked === 'confirmed');
  check('old lesson cancelled, new one linked',
    psql(`select status from bookings where id='${firstId}'`) === 'cancelled' && psql(`select count(*) from bookings where rescheduled_from_id='${firstId}' and status='confirmed'`) === '1');

  const movedId = psql(`select id from bookings where rescheduled_from_id='${firstId}'`);
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  await seen(s, 'text=Moved from an earlier time');
  const row = s.locator('li', { hasText: 'Moved from an earlier time' });
  await row.locator('button[type=button]:has-text("Cancel")').click();
  const cd = s.locator('dialog[open]');
  await cd.locator('textarea[name=reason]').fill('Work trip');
  const cancelled = s.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await cd.locator('button[type=submit]').click();
  await cancelled;
  await s.waitForLoadState('networkidle');
  check('student cancels a lesson', psql(`select status || '/' || cancellation_reason from bookings where id='${movedId}'`) === 'cancelled/Work trip');
  check('coach A told about the cancellation', psql("select count(*) from notifications n join profiles p on p.id=n.recipient_id where p.email='p3coacha@nusa.test' and n.type='booking_cancelled'") === '1');

  // ---------------------------------------------------------------- Manager: calendar + staff booking
  await m.goto(`${BASE}/manager/schedule/new`, { waitUntil: 'networkidle' });
  const sf = m.locator('form:has(#student_id)');
  const junior = psql("select id from students where first_name='Danish'");
  const day = psql("select (current_date + ((2 - extract(dow from current_date)::int + 7) % 7) + 7)::text"); // a Tuesday 7–13 days ahead
  await sf.locator('#student_id').selectOption(junior);
  await sf.locator('#location_id').selectOption(RANGE);
  await sf.locator('#coach_id').selectOption(coachA);
  await sf.locator('#programme_id').selectOption('5eed1000-0000-0000-0000-000000000003');
  await sf.locator('#date').fill(day);
  await sf.locator('#time').fill('06:00');
  msg = await submitAndRead(m, sf, 'Book lesson');
  check('staff booking outside opening hours is refused clearly', /closed at that time/i.test(msg), msg);
  check('choices are kept after a refused save', (await sf.locator('#coach_id').inputValue()) === coachA && (await sf.locator('#programme_id').inputValue()) !== '');
  await sf.locator('#time').fill('16:00');
  const went = m.waitForURL(/booked=confirmed/, { timeout: 60000 });
  await sf.locator('button[type=submit]:has-text("Book lesson")').click();
  await went;
  await m.waitForLoadState('networkidle');
  check('staff booking confirmed and shown on the schedule',
    (await seen(m, 'text=Danish Huda')) && psql(`select count(*) from bookings where student_id='${junior}' and method='staff_created' and status='confirmed'`) === '1');
  check('guardian told about the staff booking', psql("select count(*) from notifications n join profiles p on p.id=n.recipient_id where p.email='p3parent@nusa.test' and n.type='booking_confirmed'") === '1');
  await m.screenshot({ path: `${SHOTS}/p3-schedule.png`, fullPage: true });

  await m.goto(`${BASE}/manager/schedule?view=week&date=${day}`, { waitUntil: 'networkidle' });
  check('week view lists the lesson', await seen(m, 'text=Junior Development'));
  const lesson = m.locator('li', { hasText: 'Danish Huda' }).last();
  await lesson.locator('button[type=button]:has-text("Cancel")').click();
  const md = m.locator('dialog[open]');
  await md.locator('textarea[name=reason]').fill('Coach unwell');
  const mc = m.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await md.locator('button[type=submit]').click();
  await mc;
  await m.waitForLoadState('networkidle');
  check('manager cancels with a reason (never late)',
    psql(`select status || '/' || is_late_cancellation from bookings where student_id='${junior}' and method='staff_created'`) === 'cancelled/false');

  // Permission: without bookings.view_all the manager loses the schedule.
  asUser('p3owner@nusa.test', "select public.set_role_permission('manager', 'bookings.view_all', false)");
  await m.goto(`${BASE}/manager/schedule`, { waitUntil: 'networkidle' });
  check('manager without the permission is blocked', await seen(m, 'text=off the fairway'));
  check('schedule link hidden from the manager', (await m.locator('a[href="/manager/schedule"]').count()) === 0);
  asUser('p3owner@nusa.test', "select public.set_role_permission('manager', 'bookings.view_all', true)");

  // Students cannot reach staff pages.
  await s.goto(`${BASE}/admin/schedule`, { waitUntil: 'networkidle' });
  check('student cannot open the admin schedule', !s.url().includes('/admin/schedule'));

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
