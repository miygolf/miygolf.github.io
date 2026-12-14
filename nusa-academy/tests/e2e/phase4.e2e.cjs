// Phase 4 end-to-end test: package catalogue, buying a package, paying with a
// receipt upload, verification and the receipt PDF, staff sale with a counter
// payment, attendance with credit deduction, refunds, coach pay rules,
// statements (approve, paid, PDF) and permission blocks.
// Needs: local Supabase right after `npx supabase db reset` (development seed
// loaded), the app on http://localhost:3000 using local Supabase, the local
// SUPABASE_SECRET_KEY in the environment, and Playwright.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/phase4.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const LOC = '4e2e0000-0000-0000-0000-000000000001';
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
    ['p4owner@nusa.test', 'Ain Owner', { account_type: 'staff_invite' }],
    ['p4mgr@nusa.test', 'Mira Manager', { account_type: 'staff_invite' }],
    ['p4coach@nusa.test', 'Aiman Coach', { account_type: 'staff_invite' }],
    ['p4student@nusa.test', 'Sara Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['p4parent@nusa.test', 'Nurul Huda', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p4owner@nusa.test')");
  asUser('p4owner@nusa.test', `
    select public.grant_role((select id from profiles where email='p4mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p4coach@nusa.test'), 'coach')`);
  asUser('p4parent@nusa.test', "select public.register_junior('Danish', 'Huda', (current_date - interval '11 years')::date, 'mother', true)");
  // A practice bay with no opening hours, so lessons can be placed at any time for the test.
  psql(`insert into locations (id, name, slug, address_line1, city, state) values ('${LOC}', 'E2E Bay', 'e2e-bay', '1 Jalan Ujian', 'Shah Alam', 'Selangor');
        insert into coach_locations (coach_id, location_id) select id, '${LOC}' from coaches where display_name = 'Aiman Coach';
        insert into programme_locations (programme_id, location_id) values ('${PRIVATE}', '${LOC}');
        insert into student_coaches (coach_id, student_id, is_primary)
          select c.id, s.id, true from coaches c, students s where c.display_name = 'Aiman Coach' and s.first_name = 'Sara';`);
}

/** A confirmed lesson (no package reserved) yesterday at 10:00 Kuala Lumpur time. */
function pastLesson(studentFirst) {
  return psql(`with s as (
      insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity)
      select c.id, '${LOC}', '${PRIVATE}', t, t + interval '1 hour', 1
      from coaches c, (select ((now() at time zone 'Asia/Kuala_Lumpur')::date - 1 + time '10:00') at time zone 'Asia/Kuala_Lumpur' as t) x
      where c.display_name = 'Aiman Coach' returning id, coach_id, starts_at, ends_at)
    insert into bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr)
    select s.id, st.id, s.coach_id, '${LOC}', '${PRIVATE}', s.starts_at, s.ends_at, 'confirmed', 'staff_created', 250
    from s, students st where st.first_name = '${studentFirst}' returning id`).split('\n')[0];
}

async function login(browser, email, opts = {}) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  const ctx = await browser.newContext(opts.mobile ? { ...devices['Pixel 7'] } : { viewport: { width: 1360, height: 900 } });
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
  await form.locator(`button[type=submit]:has-text("${buttonText}")`).click();
  await answered;
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  const box = form.locator('[role=alert], [role=status]');
  return (await box.count()) ? ((await box.first().textContent()) ?? '').trim() : '';
}

/** Opens a ConfirmAction / ActionDialog by its trigger and presses the dialog's confirm button. */
async function confirmDialog(page, trigger, confirm, fill) {
  await page.locator(`button:has-text("${trigger}")`).first().click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor({ timeout: 10000 });
  if (fill) await fill(dialog);
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE), { timeout: 60000 });
  await dialog.locator(`button[type=submit]:has-text("${confirm}")`).click();
  await answered;
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(700);
}

const seen = (page, selector) =>
  page.locator(selector).first().waitFor({ timeout: 15000 }).then(() => true, () => false);

/** Fetches a URL inside the signed-in page and reports status, type and the first bytes. */
const fetchIn = (page, url) =>
  page.evaluate(async (u) => {
    const r = await fetch(u);
    const b = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), head: String.fromCharCode(...b.slice(0, 5)), size: b.length };
  }, url);

(async () => {
  await setup();
  const coach = psql("select id from coaches where display_name='Aiman Coach'");
  const sara = psql("select id from students where first_name='Sara'");
  const danish = psql("select id from students where first_name='Danish'");
  const receiptFile = path.join(SHOTS, 'p4-transfer.png');
  // A tiny valid PNG standing in for a bank-transfer screenshot.
  fs.writeFileSync(receiptFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Manager: package catalogue + payment method details
  const m = await login(browser, 'p4mgr@nusa.test');
  await m.goto(`${BASE}/manager/packages/new`, { waitUntil: 'networkidle' });
  let form = m.locator('form:has(input[name=price_myr])');
  await form.locator('input[name=name]').fill('E2E Starter Four');
  await form.locator('input[name=price_myr]').fill('400');
  await form.locator('input[name=credits]').fill('4');
  await form.locator('input[name=validity_days]').fill('60');
  await form.locator('input[name=sort_order]').fill('1');
  await form.locator('button[type=submit]').click();
  await m.waitForURL(/\/manager\/packages\/[0-9a-f-]{36}/, { timeout: 60000 });
  await m.waitForLoadState('networkidle');
  const pkgId = psql("select id from packages where name='E2E Starter Four'");
  check('manager creates a package', /^[0-9a-f-]{36}$/.test(pkgId) && m.url().includes(pkgId));
  check('package stored with price and credits', psql(`select price_myr::int || '/' || credits || '/' || validity_days from packages where id='${pkgId}'`) === '400/4/60');

  await m.goto(`${BASE}/manager/payments/methods`, { waitUntil: 'networkidle' });
  form = m.locator('form:has(input[name=requires_receipt])').filter({ has: m.locator('input[value="Bank transfer / DuitNow"]') });
  await form.locator('textarea[name=instructions]').fill('Maybank 5140 1234 5678 · NUSA Golf Academy Sdn Bhd');
  let msg = await submitAndRead(m, form, 'Save');
  check('manager saves bank details for payers', /saved/i.test(msg), msg);
  check('bank details stored', psql("select instructions from payment_methods where key='bank_transfer'").includes('Maybank'));

  // ---------------------------------------------------------------- Student (phone): buy + pay with receipt upload
  const s = await login(browser, 'p4student@nusa.test', { mobile: true });
  await s.goto(`${BASE}/student/packages`, { waitUntil: 'networkidle' });
  check('student sees the packages page', await seen(s, 'text=Packages & payments'));
  await s.goto(`${BASE}/student/packages/buy`, { waitUntil: 'networkidle' });
  check('package on sale is listed for the student', await seen(s, 'text=E2E Starter Four'));
  await s.locator('button:has-text("Buy E2E Starter Four")').click();
  const dlg = s.locator('dialog[open]');
  await dlg.waitFor();
  const toPay = s.waitForURL(/\/student\/packages\/pay\?purchase=/, { timeout: 60000 });
  await dlg.locator('input[name=terms_version_id]').check();
  await dlg.locator('button[type=submit]:has-text("Continue")').click();
  await toPay;
  await s.waitForLoadState('networkidle');
  const purchaseId = new URL(s.url()).searchParams.get('purchase');
  check('buying creates a purchase waiting for payment', psql(`select status from package_purchases where id='${purchaseId}'`) === 'pending_payment');
  check('pay page shows the bank details', await seen(s, 'text=Maybank 5140'));
  await s.locator('#method_id').selectOption({ label: 'Bank transfer / DuitNow' });
  // Without a receipt the bank transfer is refused.
  await s.fill('#reference', 'DN-778899');
  await s.click('button[type=submit]:has-text("Send payment for checking")');
  check('bank transfer without a receipt is refused', await seen(s, 'text=/receipt/i >> [role=alert]') || await seen(s, '[role=alert]:has-text("receipt")'));
  await s.setInputFiles('#receipt', receiptFile);
  const paid = s.waitForURL(/paid=1/, { timeout: 60000 });
  await s.click('button[type=submit]:has-text("Send payment for checking")');
  await paid;
  await s.waitForLoadState('networkidle');
  check('student sees "Payment sent"', await seen(s, 'text=Payment sent'));
  const payId = psql(`select id from payments where package_purchase_id='${purchaseId}'`);
  const stored = psql(`select status || '|' || amount_myr::int || '|' || reference || '|' || receipt_path from payments where id='${payId}'`).split('|');
  check('payment stored as submitted for RM 400', stored[0] === 'submitted' && stored[1] === '400' && stored[2] === 'DN-778899', stored.join('|'));
  check('receipt uploaded into the student folder', stored[3]?.startsWith(`${sara}/`) && psql(`select count(*) from storage.objects where bucket_id='payment-receipts' and name='${stored[3]}'`) === '1');
  await s.screenshot({ path: path.join(SHOTS, 'p4-student-packages.png') });

  // ---------------------------------------------------------------- Manager: verify
  await m.goto(`${BASE}/manager/payments`, { waitUntil: 'networkidle' });
  check('payment waits in the manager queue', await seen(m, `a[href="/manager/payments/${payId}"]`));
  await m.goto(`${BASE}/manager/payments/${payId}`, { waitUntil: 'networkidle' });
  check('manager can open the uploaded receipt', await seen(m, 'a:has-text("Open uploaded receipt")'));
  const signed = await m.locator('a:has-text("Open uploaded receipt")').getAttribute('href');
  const up = await fetchIn(m, signed);
  check('uploaded receipt opens through a short-lived signed link', up.status === 200 && /token=/.test(signed), `${up.status}`);
  check('manager has no refund button (permission off by default)', (await m.locator('button:has-text("Record refund")').count()) === 0);
  await confirmDialog(m, 'Verify — money received', 'Verify');
  const after = psql(`select p.status || '|' || coalesce(p.receipt_number,'') || '|' || pp.status || '|' || pb.credits_remaining
                      from payments p join package_purchases pp on pp.id = p.package_purchase_id
                      join package_balances pb on pb.package_purchase_id = pp.id where p.id='${payId}'`).split('|');
  check('payment verified with a receipt number', after[0] === 'verified' && /^NUSA-\d{4}-\d+$/.test(after[1]), after.join('|'));
  check('package active with 4 credits', after[2] === 'active' && after[3] === '4', after.join('|'));
  check('student notified', psql(`select count(*) from notifications where recipient_id=(select profile_id from students where id='${sara}') and type='payment_verified'`) !== '0');

  // ---------------------------------------------------------------- Receipt PDF
  await s.goto(`${BASE}/student/packages`, { waitUntil: 'networkidle' });
  check('student sees the receipt link', await seen(s, `a[href="/receipts/${payId}"]`));
  let pdf = await fetchIn(s, `/receipts/${payId}`);
  check('student downloads the receipt PDF', pdf.status === 200 && pdf.type === 'application/pdf' && pdf.head === '%PDF-', JSON.stringify(pdf));
  check('receipt PDF is never cached', /no-store/.test(pdf.cache ?? ''));
  const p = await login(browser, 'p4parent@nusa.test', { mobile: true });
  pdf = await fetchIn(p, `/receipts/${payId}`);
  check("another family cannot open Sara's receipt", pdf.status === 404, `${pdf.status}`);

  // ---------------------------------------------------------------- Manager: sell to the junior + counter payment
  await m.goto(`${BASE}/manager/students/${danish}`, { waitUntil: 'networkidle' });
  check('student profile shows the packages card', await seen(m, 'text=Packages & payments'));
  await m.goto(`${BASE}/manager/students/${danish}/packages`, { waitUntil: 'networkidle' });
  form = m.locator('form:has(select[name=package_id])');
  await form.locator('select[name=package_id]').selectOption({ value: '5eed2000-0000-0000-0000-000000000004' }); // Junior Development Term
  await form.locator('input[name=price_myr]').fill('1000');
  msg = await submitAndRead(m, form, 'Sell package');
  check('a different price needs a reason', /reason|note/i.test(msg), msg);
  await form.locator('input[name=note]').fill('Sibling discount');
  msg = await submitAndRead(m, form, 'Sell package');
  check('manager sells the junior term at RM 1000', /sold/i.test(msg), msg);
  const juniorBuy = psql(`select id from package_purchases where student_id='${danish}'`);
  check('junior purchase waits for payment at RM 1000', psql(`select status || '|' || price_myr::int from package_purchases where id='${juniorBuy}'`) === 'pending_payment|1000');
  await m.reload({ waitUntil: 'networkidle' });
  await m.locator('summary:has-text("Record a payment")').click();
  form = m.locator('form:has(input[name=purchase_id])');
  await form.locator('#method_id').selectOption({ label: 'Cash' });
  await form.locator('#amount').fill('600');
  msg = await submitAndRead(m, form, 'Record payment');
  check('manager records RM 600 cash, verified at once', /receipt|recorded/i.test(msg), msg);
  check('part payment keeps the package waiting', psql(`select status from package_purchases where id='${juniorBuy}'`) === 'pending_payment');
  await m.reload({ waitUntil: 'networkidle' });
  await m.locator('summary:has-text("Record a payment")').click();
  form = m.locator('form:has(input[name=purchase_id])');
  await form.locator('#method_id').selectOption({ label: 'Cash' });
  await form.locator('#amount').fill('500');
  msg = await submitAndRead(m, form, 'Record payment');
  check('paying more than is left is refused', /more than|left|balance/i.test(msg), msg);
  await form.locator('#amount').fill('400');
  // Once fully paid the form is gone, so read the outcome from the database.
  await submitAndRead(m, form, 'Record payment');
  check('the rest is paid (two verified cash payments)', psql(`select count(*) || '|' || sum(amount_myr)::int from payments where package_purchase_id='${juniorBuy}' and status='verified'`) === '2|1000');
  check('fully paid junior term starts with 12 credits', psql(`select pp.status || '|' || pb.credits_remaining from package_purchases pp join package_balances pb on pb.package_purchase_id = pp.id where pp.id='${juniorBuy}'`) === 'active|12');
  await p.goto(`${BASE}/parent/packages`, { waitUntil: 'networkidle' });
  check('parent sees the junior term', await seen(p, 'text=Junior Development Term'));
  check('parent sees two receipts', (await p.locator('a[href^="/receipts/"]').count()) === 2);
  await p.screenshot({ path: path.join(SHOTS, 'p4-parent-packages.png') });

  // ---------------------------------------------------------------- Owner: pay rule
  const o = await login(browser, 'p4owner@nusa.test');
  await o.goto(`${BASE}/admin/coach-pay/rules`, { waitUntil: 'networkidle' });
  form = o.locator('form:has(select[name=rule_type])').first();
  await form.locator('select[name=coach_id]').selectOption({ value: coach });
  await form.locator('select[name=rule_type]').selectOption({ value: 'per_lesson_fixed' });
  await form.locator('input[name=amount_myr]').fill('90');
  // The lesson is yesterday, which may be last month on the 1st: start the rule a month back.
  await form.locator('input[name=effective_from]').fill(psql("select (date_trunc('month', (now() at time zone 'Asia/Kuala_Lumpur')::date - 1))::date::text"));
  msg = await submitAndRead(o, form, 'Add rule');
  check('owner adds a RM 90 per lesson rule', /saved|added/i.test(msg), msg);
  check('pay rule stored and approved', psql(`select count(*) from coach_pay_rules where coach_id='${coach}' and amount_myr=90 and approved_by is not null`) === '1');

  // ---------------------------------------------------------------- Coach (phone): attendance
  const lesson = pastLesson('Sara');
  const c = await login(browser, 'p4coach@nusa.test', { mobile: true });
  await c.goto(`${BASE}/coach/attendance`, { waitUntil: 'networkidle' });
  const row = c.locator(`form:has(input[name=booking_id][value="${lesson}"])`);
  check('coach sees yesterday\'s lesson to mark', await seen(c, `form:has(input[name=booking_id][value="${lesson}"])`));
  await c.screenshot({ path: path.join(SHOTS, 'p4-coach-attendance.png') });
  const marked = c.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await row.locator('button[value=present]').click();
  await marked;
  await c.waitForLoadState('networkidle');
  await c.waitForTimeout(700);
  check('attendance stored as present', psql(`select status from booking_attendance where booking_id='${lesson}'`) === 'present');
  check('booking completed', psql(`select status from bookings where id='${lesson}'`) === 'completed');
  check('one credit used (3 left)', psql(`select credits_remaining from package_balances where package_purchase_id='${purchaseId}'`) === '3');
  check('earning line RM 90 for the coach', psql(`select amount_myr::int from coach_earnings where booking_id='${lesson}' or session_id=(select session_id from bookings where id='${lesson}') limit 1`) === '90');
  // Changing the mark to excused gives the credit back.
  const remarked = c.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await c.locator(`form:has(input[name=booking_id][value="${lesson}"]) button[value=excused]`).click();
  await remarked;
  await c.waitForLoadState('networkidle');
  await c.waitForTimeout(700);
  check('excused gives the credit back', psql(`select credits_remaining from package_balances where package_purchase_id='${purchaseId}'`) === '4');
  const again = c.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await c.locator(`form:has(input[name=booking_id][value="${lesson}"]) button[value=present]`).click();
  await again;
  await c.waitForLoadState('networkidle');
  await c.waitForTimeout(700);
  check('marked present again: 3 left', psql(`select credits_remaining from package_balances where package_purchase_id='${purchaseId}'`) === '3');

  // ---------------------------------------------------------------- Owner: refund
  await o.goto(`${BASE}/admin/payments/${payId}`, { waitUntil: 'networkidle' });
  await confirmDialog(o, 'Record refund', 'Record refund', async (d) => {
    await d.locator('input[name=amount]').fill('100');
    await d.locator('input[name=credits]').fill('1');
    await d.locator('[name=reason]').fill('One lesson not needed');
  });
  check('refund recorded', psql(`select count(*) from refunds where payment_id='${payId}' and amount_myr=100 and credits_reversed=1 and status='processed'`) === '1');
  check('payment part refunded', psql(`select status from payments where id='${payId}'`) === 'partially_refunded');
  check('refund removes one credit (2 left)', psql(`select credits_remaining from package_balances where package_purchase_id='${purchaseId}'`) === '2');
  pdf = await fetchIn(s, `/receipts/${payId}`);
  check('receipt still downloads after a part refund', pdf.status === 200 && pdf.head === '%PDF-');

  // ---------------------------------------------------------------- Owner: statement
  const ym = psql("select to_char((now() at time zone 'Asia/Kuala_Lumpur')::date - 1, 'YYYY-MM')");
  await o.goto(`${BASE}/admin/coach-pay?month=${ym}`, { waitUntil: 'networkidle' });
  const built = o.waitForURL(/\/admin\/coach-pay\/statements\/[0-9a-f-]{36}/, { timeout: 60000 });
  await o.locator('li:has-text("Aiman Coach") button:has-text("Build statement")').click();
  await built;
  await o.waitForLoadState('networkidle');
  const stId = o.url().split('/').pop();
  check('statement built for RM 90 / 1 lesson', psql(`select status || '|' || total_myr::int || '|' || lesson_count from coach_statements where id='${stId}'`) === 'draft|90|1');
  await confirmDialog(o, 'Approve', 'Approve');
  check('statement approved', psql(`select status from coach_statements where id='${stId}'`) === 'approved');
  await confirmDialog(o, 'Mark as paid', 'Mark paid');
  check('statement paid', psql(`select status from coach_statements where id='${stId}'`) === 'paid');
  await o.screenshot({ path: path.join(SHOTS, 'p4-statement.png') });

  await c.goto(`${BASE}/coach/earnings?month=${ym}`, { waitUntil: 'networkidle' });
  check('coach sees the paid statement', await seen(c, `a[href="/coach/earnings/${stId}"]`));
  pdf = await fetchIn(c, `/statements/${stId}`);
  check('coach downloads the statement PDF', pdf.status === 200 && pdf.type === 'application/pdf' && pdf.head === '%PDF-', JSON.stringify(pdf));
  pdf = await fetchIn(s, `/statements/${stId}`);
  check('a student cannot open a pay statement', pdf.status === 404, `${pdf.status}`);

  // ---------------------------------------------------------------- Permission blocks
  await m.goto(`${BASE}/manager/coach-pay/rules`, { waitUntil: 'networkidle' });
  check('manager sees pay rules read-only', (await m.locator('button:has-text("Add rule")').count()) === 0);
  await s.goto(`${BASE}/manager/payments`, { waitUntil: 'networkidle' });
  check('student cannot open staff payments', !s.url().includes('/manager/payments'));
  await c.goto(`${BASE}/admin/coach-pay`, { waitUntil: 'networkidle' });
  check('coach cannot open admin coach pay', !c.url().includes('/admin/coach-pay'));
  const denied = asUser('p4student@nusa.test', `select count(*) from payments where student_id <> '${sara}'`);
  const others = denied.split('\n').filter((l) => /^\d+$/.test(l)).pop();
  check('student sees only own payments (RLS)', others === '0', others);
  let blocked = '';
  try {
    asUser('p4student@nusa.test', `select public.verify_payment('${payId}')`);
  } catch (e) {
    blocked = String(e.stderr || e.message);
  }
  check('student cannot verify payments', /permission|42501|not allowed|denied/i.test(blocked), blocked.split('\n')[0]);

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
