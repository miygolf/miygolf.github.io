// Phase 6 end-to-end test: notification preferences, the bell and the
// notifications page, daily lesson reminders delivered by email and WhatsApp
// (through local mock servers), announcements, delivery status / retry / test
// email, the scheduled-job endpoint, reports with CSV exports, "add to
// calendar", golf profiles for students and parents, and permission blocks.
// Needs: local Supabase right after `npx supabase db reset`, Playwright, and
// the app on http://localhost:3000 started with the mock delivery settings:
//   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_USER=e2e SMTP_PASS=e2e SMTP_INSECURE=true
//   WHATSAPP_TOKEN=e2e WHATSAPP_PHONE_NUMBER_ID=100200 WHATSAPP_API_BASE=http://127.0.0.1:4545
//   CRON_SECRET=e2e-cron-secret-0123456789
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/phase6.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const CRON = 'e2e-cron-secret-0123456789';
const LOC = '6e2e0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001'; // seed: Private Lesson
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
const asUser = (email, sql) => {
  let out;
  try {
    out = execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tA -v ON_ERROR_STOP=1 2>&1`, {
      input: `begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='${email}'), 'role','authenticated')::text, true);
    set local role authenticated;
    ${sql};
    commit;`,
    }).toString();
  } catch (e) {
    return `ERROR ${(e.stdout || '').toString()}`;
  }
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l && !/^(BEGIN|COMMIT|SET)$/.test(l));
  return lines[lines.length - 1] ?? '';
};

// ------------------------------------------------------------------ mock SMTP server (captures mail)
const mails = [];
const smtp = net.createServer((sock) => {
  sock.write('220 mock ESMTP\r\n');
  let buf = '';
  let inData = false;
  let cur = { to: [], data: '' };
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    for (;;) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        cur.data = buf.slice(0, end);
        buf = buf.slice(end + 5);
        inData = false;
        mails.push(cur);
        cur = { to: [], data: '' };
        sock.write('250 OK queued\r\n');
        continue;
      }
      const i = buf.indexOf('\r\n');
      if (i < 0) return;
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO') sock.write('250-mock\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n');
      else if (cmd === 'AUTH') sock.write('235 Authenticated\r\n');
      else if (cmd === 'RCPT') {
        cur.to.push((line.match(/<([^>]*)>/) || [])[1]);
        sock.write('250 OK\r\n');
      } else if (cmd === 'DATA') {
        inData = true;
        sock.write('354 Go ahead\r\n');
      } else if (cmd === 'QUIT') {
        sock.write('221 Bye\r\n');
        sock.end();
      } else sock.write('250 OK\r\n');
    }
  });
  sock.on('error', () => {});
});

// ------------------------------------------------------------------ mock WhatsApp Cloud API
const whatsapps = [];
let waFail = false;
const wa = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const rec = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') };
    whatsapps.push(rec);
    if (waFail) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 132001, message: 'Template name does not exist in the translation' } }));
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ messages: [{ id: 'wamid.e2e' }] }));
    }
  });
});

const until = async (fn, ms = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};

async function setup() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['p6owner@nusa.test', 'Aina Owner', { account_type: 'staff_invite' }],
    ['p6mgr@nusa.test', 'Maya Manager', { account_type: 'staff_invite' }],
    ['p6coach@nusa.test', 'Amir Coach', { account_type: 'staff_invite' }],
    ['p6student@nusa.test', 'Sofia Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['p6parent@nusa.test', 'Hana Parent', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p6owner@nusa.test')");
  asUser('p6owner@nusa.test', `
    select public.grant_role((select id from profiles where email='p6mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p6coach@nusa.test'), 'coach')`);
  asUser('p6parent@nusa.test', "select public.register_junior('Irfan', 'Hana', (current_date - interval '12 years')::date, 'mother', true)");
  psql(`insert into locations (id, name, slug, address_line1, city, state) values ('${LOC}', 'E2E Six Range', 'e2e-six', '6 Jalan Ujian', 'Shah Alam', 'Selangor');
        insert into coach_locations (coach_id, location_id) select id, '${LOC}' from coaches where display_name = 'Amir Coach';
        insert into programme_locations (programme_id, location_id) values ('${PRIVATE}', '${LOC}') on conflict do nothing;
        update students set home_location_id = '${LOC}' where first_name in ('Sofia', 'Irfan');
        insert into student_coaches (coach_id, student_id, is_primary)
          select c.id, s.id, true from coaches c, students s where c.display_name = 'Amir Coach' and s.first_name in ('Sofia', 'Irfan');
        update system_settings set value = 'true' where key = 'notifications.whatsapp_enabled';`);
}

/** A lesson for a student at an offset (hours from now), with the given status. */
function lesson(studentFirst, hours, status) {
  return psql(`with s as (
      insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, status)
      select c.id, '${LOC}', '${PRIVATE}', t, t + interval '1 hour', 1, '${status === 'completed' ? 'completed' : 'scheduled'}'
      from coaches c, (select date_trunc('hour', now()) + interval '${hours} hours' as t) x
      where c.display_name = 'Amir Coach' returning id, coach_id, starts_at, ends_at)
    insert into bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr)
    select s.id, st.id, s.coach_id, '${LOC}', '${PRIVATE}', s.starts_at, s.ends_at, '${status}', 'staff_created', 250
    from s, students st where st.first_name = '${studentFirst}' returning id`).split('\n')[0];
}

async function login(browser, email, opts = {}) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  const ctx = await browser.newContext({ ...(opts.mobile ? devices['Pixel 7'] : { viewport: { width: 1360, height: 900 } }), acceptDownloads: true });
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
  await page.waitForTimeout(600);
  const box = form.locator('[role=alert], [role=status]');
  return (await box.count()) ? ((await box.first().textContent()) ?? '').trim() : '';
}

const seen = (page, selector, timeout = 15000) =>
  page.locator(selector).first().waitFor({ timeout }).then(() => true, () => false);

(async () => {
  await new Promise((r) => smtp.listen(2525, '127.0.0.1', r));
  await new Promise((r) => wa.listen(4545, '127.0.0.1', r));
  await setup();
  const sofia = psql("select id from students where first_name='Sofia'");
  const irfan = psql("select id from students where first_name='Irfan'");
  const sofiaProfile = psql(`select profile_id from students where id='${sofia}'`);
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Student: notification choices
  const s = await login(browser, 'p6student@nusa.test', { mobile: true });
  await s.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  let form = s.locator('form:has(input[name=notify_email])');
  await form.locator('input[name=notify_whatsapp]').check();
  let msg = await submitAndRead(s, form, 'Save choices');
  check('WhatsApp needs a phone number first', /mobile number/i.test(msg), msg);
  form = s.locator('form:has(input[name=full_name])');
  await form.locator('input[name=phone]').fill('012-345 6789');
  msg = await submitAndRead(s, form, 'Save profile');
  form = s.locator('form:has(input[name=notify_email])');
  await form.locator('input[name=notify_whatsapp]').check();
  msg = await submitAndRead(s, form, 'Save choices');
  check('student turns on WhatsApp copies', psql(`select notify_whatsapp from profiles where id='${sofiaProfile}'`) === 't', msg);

  // ---------------------------------------------------------------- Daily reminders, delivered by email + WhatsApp
  const upcoming = lesson('Sofia', 20, 'confirmed');
  lesson('Sofia', -30, 'completed');
  lesson('Irfan', -54, 'completed');
  lesson('Irfan', -50, 'no_show');
  const m = await login(browser, 'p6mgr@nusa.test');
  await m.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
  check('manager opens Messages', await seen(m, 'h1:has-text("Messages")'));
  check('delivery set-up shows email and WhatsApp ready', (await m.locator('main').innerText()).includes('Working when the test email arrives'));
  form = m.locator('form:has([data-testid=run-daily])');
  msg = await submitAndRead(m, form, 'Run daily reminders now');
  check('daily reminders run from the Messages page', /lesson reminders/.test(msg), msg);
  check('Sofia gets a lesson reminder in the app',
    psql(`select count(*) from notifications where recipient_id='${sofiaProfile}' and type='lesson_reminder' and data->>'booking_id'='${upcoming}'`) === '1');
  const emailed = await until(() => mails.some((x) => x.to.includes('p6student@nusa.test') && /reminder/i.test(x.data)));
  check('reminder emailed to Sofia (sent after the response)', emailed, `${mails.length} mails`);
  const waSent = await until(() => whatsapps.some((x) => x.body.to === '60123456789'));
  const waMsg = whatsapps.find((x) => x.body.to === '60123456789');
  check('reminder sent by WhatsApp to the Malaysian number', waSent && waMsg.body.template?.name === 'nusa_update' && waMsg.auth === 'Bearer e2e',
    waMsg ? JSON.stringify(waMsg.body).slice(0, 120) : 'none');
  check('WhatsApp template carries title, message and link',
    waMsg && waMsg.body.template.components[0].parameters.length === 3 && /\/student\/bookings$/.test(waMsg.body.template.components[0].parameters[2].text));
  check('both deliveries recorded as sent', psql(`select count(*) from notification_outbox o join notifications n on n.id=o.notification_id
     where n.recipient_id='${sofiaProfile}' and n.type='lesson_reminder' and o.status='sent'`) === '2');
  msg = await submitAndRead(m, m.locator('form:has([data-testid=run-daily])'), 'Run daily reminders now');
  check('running again sends no second reminder', psql(`select count(*) from notifications where type='lesson_reminder' and data->>'booking_id'='${upcoming}'`) === '1', msg);

  // ---------------------------------------------------------------- Bell and notifications page (phone)
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('bell shows unread notifications', await seen(s, 'header [data-testid=bell-count]'));
  await s.locator('header [data-testid=bell]').click();
  await s.waitForURL(/\/notifications/);
  await s.waitForLoadState('networkidle');
  check('notifications page lists the reminder', await seen(s, '[data-testid=notification]:has-text("Lesson reminder")'));
  await s.screenshot({ path: path.join(SHOTS, 'p6-notifications-mobile.png'), fullPage: true });
  await s.locator('[data-testid=notification]:has-text("Lesson reminder") button:has-text("Open")').click();
  await s.waitForURL(/\/student\/bookings/);
  check('opening a notification goes to its page and marks it read',
    psql(`select read_at is not null from notifications where recipient_id='${sofiaProfile}' and type='lesson_reminder'`) === 't');

  // Add to calendar (.ics) — only for people who can see the lesson.
  check('bookings show "Add to my calendar"', await seen(s, `a[href="/api/calendar/${upcoming}"]`));
  let res = await s.request.get(`${BASE}/api/calendar/${upcoming}`);
  let body = await res.text();
  check('calendar file downloads', res.status() === 200 && body.includes('BEGIN:VCALENDAR') && /DTSTART:\d{8}T\d{6}Z/.test(body) && body.includes('E2E Six Range'), String(res.status()));
  const p = await login(browser, 'p6parent@nusa.test', { mobile: true });
  res = await p.request.get(`${BASE}/api/calendar/${upcoming}`);
  check("another family cannot download someone else's lesson", res.status() === 404);

  // Mark all as read, remove one.
  psql(`insert into notifications (recipient_id, type, title) values ('${sofiaProfile}', 'system', 'Extra one'), ('${sofiaProfile}', 'system', 'Extra two')`);
  await s.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' });
  await submitAndRead(s, s.locator('form:has([data-testid=mark-all])'), 'Mark all as read');
  check('mark all as read', psql(`select count(*) from notifications where recipient_id='${sofiaProfile}' and read_at is null`) === '0');
  await s.locator('[data-testid=notification]:has-text("Extra one") button:has-text("Remove")').click();
  await s.waitForTimeout(1500);
  check('a notification can be removed', psql(`select count(*) from notifications where recipient_id='${sofiaProfile}' and title='Extra one'`) === '0');
  check('nobody reads or changes other people\'s notifications',
    asUser('p6parent@nusa.test', `select count(*) from notifications where recipient_id='${sofiaProfile}'`) === '0');

  // ---------------------------------------------------------------- Announcements
  await m.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
  form = m.locator('form:has(textarea[name=body])');
  await form.locator('input[name=title]').fill('Bad link');
  await form.locator('textarea[name=body]').fill('x');
  await form.locator('input[name=link]').fill('https://evil.example');
  msg = await submitAndRead(m, form, 'Send announcement');
  check('announcement links must stay inside the app', /starting with \//.test(msg), msg);
  form = m.locator('form:has(textarea[name=body])');
  await form.locator('input[name=title]').fill('Junior camp in March');
  await form.locator('textarea[name=body]').fill('Holiday camp at E2E Six Range. Book from the app.');
  await form.locator('select[name=audience]').selectOption('parents');
  await form.locator('select[name=location_id]').selectOption(LOC);
  await form.locator('input[name=link]').fill('/parent/book');
  msg = await submitAndRead(m, form, 'Send announcement');
  const hana = psql("select id from profiles where email='p6parent@nusa.test'");
  check('announcement sent to parents at that range', /Sent to 1 person/.test(msg) &&
    psql(`select count(*) from notifications where title='Junior camp in March' and recipient_id='${hana}' and link='/parent/book'`) === '1', msg);
  check('students were not in that audience', psql("select count(*) from notifications where title='Junior camp in March'") === '1');
  check('announcement emailed to the parent', await until(() => mails.some((x) => x.to.includes('p6parent@nusa.test'))));
  check('announcement listed in the history', await (async () => {
    await m.reload({ waitUntil: 'networkidle' });
    return seen(m, 'td:has-text("Junior camp in March")');
  })());
  check('coaches cannot send announcements', /ERROR/.test(asUser('p6coach@nusa.test', "select public.send_announcement('x', 'y', 'everyone')")));
  const c = await login(browser, 'p6coach@nusa.test');
  await c.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
  check('coach cannot open the Messages page', !(await c.locator('h1:has-text("Messages")').count()));

  // Email opt-out is respected.
  psql(`update profiles set notify_email = false where id='${sofiaProfile}'`);
  const before = mails.length;
  form = m.locator('form:has(textarea[name=body])');
  await form.locator('input[name=title]').fill('Range closed Monday');
  await form.locator('textarea[name=body]').fill('Maintenance all day.');
  await form.locator('select[name=audience]').selectOption('students');
  msg = await submitAndRead(m, form, 'Send announcement');
  await until(() => whatsapps.filter((x) => x.body.to === '60123456789').length >= 2, 15000);
  check('no email for someone who turned email off', !mails.slice(before).some((x) => x.to.includes('p6student@nusa.test')) &&
    psql(`select count(*) from notification_outbox o join notifications n on n.id=o.notification_id where n.recipient_id='${sofiaProfile}' and n.title='Range closed Monday' and o.channel='email'`) === '0', msg);

  // ---------------------------------------------------------------- Delivery problems, retry, send now, test email
  waFail = true;
  form = m.locator('form:has(textarea[name=body])');
  await form.locator('input[name=title]').fill('Lessons resume Tuesday');
  await form.locator('textarea[name=body]').fill('See you at the range.');
  await form.locator('select[name=audience]').selectOption('students');
  await submitAndRead(m, form, 'Send announcement');
  const failedRow = await until(() => psql(`select count(*) from notification_outbox o join notifications n on n.id=o.notification_id
      where n.title='Lessons resume Tuesday' and o.channel='whatsapp' and o.last_error like 'WhatsApp refused%'`) === '1');
  check('a WhatsApp refusal is recorded with the reason', failedRow);
  psql("update notification_outbox set status='failed' where last_error like 'WhatsApp refused%'");
  await m.reload({ waitUntil: 'networkidle' });
  check('problems are listed for staff', await seen(m, 'text=Template name does not exist'));
  waFail = false;
  await submitAndRead(m, m.locator('li:has-text("Template name does not exist") form').first(), 'Retry');
  check('retry puts it back in the queue (and sends it)', await until(() =>
    psql("select status from notification_outbox o join notifications n on n.id=o.notification_id where n.title='Lessons resume Tuesday' and o.channel='whatsapp'") === 'sent'));
  msg = await submitAndRead(m, m.locator('form:has([data-testid=process-now])'), 'Send waiting messages now');
  check('"send now" runs the queue', /Nothing was waiting|Sent \d+/.test(msg), msg);
  msg = await submitAndRead(m, m.locator('form:has([data-testid=test-email])'), 'Send me a test email');
  check('test email reaches the manager', /Test email sent/.test(msg) && (await until(() => mails.some((x) => x.to.includes('p6mgr@nusa.test') && /Test email/.test(x.data)))), msg);
  await m.reload({ waitUntil: 'networkidle' });
  check('delivery counts shown', Number((await m.locator('[data-testid=delivery-email] td').nth(1).textContent()).trim()) >= 3);
  await m.screenshot({ path: path.join(SHOTS, 'p6-messages.png'), fullPage: true });

  // ---------------------------------------------------------------- Scheduled job endpoint
  res = await m.request.get(`${BASE}/api/cron/daily`);
  check('the daily job refuses callers without the secret', res.status() === 401);
  res = await m.request.get(`${BASE}/api/cron/daily`, { headers: { Authorization: `Bearer ${CRON}` } });
  body = await res.json().catch(() => ({}));
  check('the daily job runs with the secret', res.status() === 200 && body.ok === true && 'lesson_reminders' in (body.jobs || {}), JSON.stringify(body).slice(0, 160));

  // ---------------------------------------------------------------- Reports and exports
  const today = psql("select (now() at time zone 'Asia/Kuala_Lumpur')::date");
  const from = psql("select (now() at time zone 'Asia/Kuala_Lumpur')::date - 7");
  await m.goto(`${BASE}/manager/reports?from=${from}&to=${today}&location=${LOC}`, { waitUntil: 'networkidle' });
  const reportText = await m.locator('main').innerText();
  check('reports show lessons delivered at the range', /Lessons delivered\s*2/.test(reportText), reportText.slice(0, 200).replace(/\n/g, ' | '));
  check('reports show the weekly chart', await seen(m, 'figure[aria-label="Lessons delivered per week"]'));
  check('reports list coaches', await seen(m, 'td:has-text("Amir Coach")'));
  await m.screenshot({ path: path.join(SHOTS, 'p6-reports.png'), fullPage: true });
  await m.locator('figure[aria-label="Lessons delivered per week"] [role=img]').last().hover();
  check('chart shows a tooltip on hover', await seen(m, '[role=tooltip]:has-text("lessons")'));

  psql(`update students set last_name = '=HYPERLINK("http://x")' where id='${irfan}'`);
  res = await m.request.get(`${BASE}/api/export/bookings?from=${from}&to=${today}&location=${LOC}`);
  body = await res.text();
  check('lessons export downloads as CSV', res.status() === 200 && /text\/csv/.test(res.headers()['content-type']) && body.includes('"Sofia Student"') && body.split('\r\n').length >= 5,
    `${res.status()} ${body.split('\r\n').length} lines`);
  res = await m.request.get(`${BASE}/api/export/students?location=${LOC}`);
  body = await res.text();
  check('spreadsheet formulas are neutralised in exports', body.includes(`"'=HYPERLINK(""http://x"")"`), body.split('\r\n').find((l) => l.includes('HYPERLINK')));
  res = await m.request.get(`${BASE}/api/export/payments?from=${from}&to=${today}`);
  check('payments export works for finance staff', res.status() === 200);
  res = await c.request.get(`${BASE}/api/export/bookings`);
  check('coaches cannot export', res.status() === 403);
  res = await s.request.get(`${BASE}/api/export/students`);
  check('students cannot export', res.status() === 403);
  await c.goto(`${BASE}/manager/reports`, { waitUntil: 'networkidle' });
  check('coach cannot open reports', !(await c.locator('h1:has-text("Reports")').count()));
  check('report function refuses coaches', /ERROR/.test(asUser('p6coach@nusa.test', 'select public.report_overview(current_date - 7, current_date)')));

  // ---------------------------------------------------------------- Golf profiles
  await s.goto(`${BASE}/student/profile`, { waitUntil: 'networkidle' });
  form = s.locator('form:has(textarea[name=goals])');
  await form.locator('textarea[name=goals]').fill('Break 90 by June.');
  await form.locator('input[name=handicap]').fill('28.4');
  await form.locator('input[name=emergency_contact_phone]').fill('not a phone');
  msg = await submitAndRead(s, form, 'Save golf profile');
  check('invalid emergency phone refused', /valid phone/i.test(msg), msg);
  form = s.locator('form:has(textarea[name=goals])');
  await form.locator('input[name=emergency_contact_phone]').fill('+60 13-222 3333');
  msg = await submitAndRead(s, form, 'Save golf profile');
  check('student saves their golf profile', psql(`select goals || '|' || handicap from students where id='${sofia}'`) === 'Break 90 by June.|28.4', msg);
  await s.screenshot({ path: path.join(SHOTS, 'p6-golf-profile-mobile.png'), fullPage: true });

  await p.goto(`${BASE}/parent/profile`, { waitUntil: 'networkidle' });
  form = p.locator('form:has(textarea[name=goals])');
  await form.locator('textarea[name=medical_notes]').fill('Mild asthma — inhaler in bag.');
  await form.locator('input[name=last_name]').fill('Hana');
  msg = await submitAndRead(p, form, 'Save golf profile');
  check("parent updates their junior's profile", psql(`select medical_notes from students where id='${irfan}'`) === 'Mild asthma — inhaler in bag.', msg);
  check("a parent cannot change another family's student",
    asUser('p6parent@nusa.test', `update students set goals = 'hacked' where id='${sofia}'`) === 'UPDATE 0');
  check('families cannot change the NUSA stage',
    /ERROR/.test(asUser('p6parent@nusa.test', `update students set nusa_stage = 'achieve' where id='${irfan}'`)));

  // ---------------------------------------------------------------- Worker functions are server-only
  check('the browser cannot claim the delivery queue', /ERROR/.test(asUser('p6owner@nusa.test', 'select * from public.claim_outbox(5)')));
  check('the queue is not readable from the app', /ERROR/.test(asUser('p6owner@nusa.test', 'select count(*) from public.notification_outbox')));

  await browser.close();
  smtp.close();
  wa.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
