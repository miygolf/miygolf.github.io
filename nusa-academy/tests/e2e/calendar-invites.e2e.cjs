// Coach calendar invitations end-to-end test: a coach turns on email
// invitations; lessons already booked arrive as iCalendar REQUESTs; a lesson a
// student books arrives within seconds; a reschedule sends CANCEL + REQUEST; a
// cancellation sends CANCEL with a higher SEQUENCE; turning off stops them.
// Needs: the database state left by tests/e2e/phase3.e2e.cjs, Playwright, and
// the app on http://localhost:3000 started with the mock mail settings:
//   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_USER=e2e SMTP_PASS=e2e SMTP_INSECURE=true
//   EMAIL_FROM="NUSA Golf Academy <academy@nusa.test>"
// Run: node tests/e2e/calendar-invites.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const net = require('net');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const RANGE = '5eed0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001';
const COACH = 'p3coacha@nusa.test';
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};

// ------------------------------------------------------------------ mock SMTP server (captures mail)
const mails = [];
const smtp = net.createServer((sock) => {
  sock.write('220 mock ESMTP\r\n');
  let buf = '';
  let inData = false;
  let cur = { to: [], data: '', at: 0 };
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    for (;;) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        cur.data = buf.slice(0, end);
        cur.at = Date.now();
        buf = buf.slice(end + 5);
        inData = false;
        mails.push(cur);
        cur = { to: [], data: '', at: 0 };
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

/** The text/calendar part of a captured mail, decoded. */
function calendarPart(raw) {
  const m = raw.match(/Content-Type: text\/calendar;[^\r\n]*(?:\r\n[ \t][^\r\n]*)*\r\n((?:[^\r\n]+\r\n)*)\r\n([\s\S]*?)(?:\r\n--|$)/i);
  if (!m) return null;
  const headers = m[0];
  let body = m[2];
  if (/Content-Transfer-Encoding: base64/i.test(headers)) body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  else if (/Content-Transfer-Encoding: quoted-printable/i.test(headers))
    body = Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  return { method: (headers.match(/method=("?)([A-Z]+)\1/i) || [])[2], ics: body.replace(/\r\n[ \t]/g, '') };
}
const invitesTo = (email, since = 0) => mails.filter((m) => m.to.includes(email) && m.at >= since).map((m) => ({ ...calendarPart(m.data), at: m.at })).filter((x) => x.ics);
const field = (ics, name) => (ics.match(new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, 'm')) || [])[1];
async function waitFor(fn, ms = 20000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function login(browser, email) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 }), page.click('button[type=submit]')]);
  return page;
}
async function bookFirstFree(page, skip = 0) {
  // Three weeks ahead: outside the 24-hour change window whatever today is, and clear of earlier suites' lessons.
  const week = psql("select (now() at time zone 'Asia/Kuala_Lumpur')::date + 21");
  await page.goto(`${BASE}/student/book?location=${RANGE}&programme=${PRIVATE}&coach=${coachId}&week=${week}`, { waitUntil: 'networkidle' });
  const slots = page.locator('a[href*="at="]');
  await slots.first().waitFor({ timeout: 15000 });
  await slots.nth(Math.min(skip, (await slots.count()) - 1)).click();
  await page.waitForURL(/at=/);
  await page.waitForLoadState('networkidle');
  const done = page.waitForURL(/booked=/, { timeout: 60000 });
  await page.check('input[name=terms_version_id]');
  await page.click('button[type=submit]:has-text("Confirm booking")');
  await done;
}
let coachId;

(async () => {
  await new Promise((r) => smtp.listen(2525, '127.0.0.1', r));
  psql('delete from coach_calendar_invites');
  coachId = psql("select id from coaches where display_name='Aiman Coach'");
  // A lesson already booked before invitations are turned on.
  psql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='p3owner@nusa.test'),'role','authenticated')::text, true);
    set local role authenticated;
    select public.staff_book((select id from students where first_name='Sara'), '${coachId}', '${RANGE}', '${PRIVATE}',
      (select starts_at from public.get_available_slots('${coachId}', '${RANGE}', '${PRIVATE}', current_date + 4, current_date + 20) offset 5 limit 1));
    commit;`);
  const upcoming = +psql(`select count(*) from lesson_sessions s where s.coach_id='${coachId}' and s.status<>'cancelled'
    and s.starts_at > now() and s.starts_at < now() + interval '30 days'
    and exists (select 1 from bookings b where b.session_id=s.id and b.status in ('confirmed','completed','no_show'))`);
  check('the coach has lessons booked already', upcoming >= 1, String(upcoming));

  const browser = await chromium.launch();
  // ---------------------------------------------------------------- turn on
  const c = await login(browser, COACH);
  await c.goto(`${BASE}/account#calendar`, { waitUntil: 'networkidle' });
  check('coach sees the email invitations option', await c.locator('button:has-text("Turn on email invitations")').count() === 1);
  await c.click('button:has-text("Turn on email invitations")');
  await c.locator('text=On. Your lessons in the next 30 days').waitFor({ timeout: 30000 });
  check('lessons already booked arrive as invitations', await waitFor(() => invitesTo(COACH).length === upcoming), `${invitesTo(COACH).length}/${upcoming}`);
  const first = invitesTo(COACH)[0];
  check('it is an iCalendar REQUEST', first?.method === 'REQUEST' && /METHOD:REQUEST/.test(first.ics));
  check('organiser is the academy, attendee the coach',
    /ORGANIZER;CN=NUSA Golf Academy:mailto:academy@nusa.test/.test(first?.ics) && new RegExp(`ATTENDEE;[^:]*:mailto:${COACH}`).test(first?.ics));
  check('students appear as first name and initial', /SUMMARY:Private Lesson · Sara S\./.test(first?.ics), field(first?.ics ?? '', 'SUMMARY'));
  await c.reload({ waitUntil: 'networkidle' });
  check('the card says invitations are on', await c.locator('[data-testid=calendar-invites-on]').count() === 1);
  check('coaches see the Spam tip with the academy address', /Spam[\s\S]*academy@nusa\.test/.test(await c.locator('[data-testid=spam-tip]').innerText()));

  // ---------------------------------------------------------------- a student books: arrives within seconds
  const s = await login(browser, 'p3student@nusa.test');
  let since = Date.now();
  await bookFirstFree(s, 2);
  const newId = psql(`select b.session_id from bookings b join students st on st.id=b.student_id
    where st.first_name='Sara' and b.coach_id='${coachId}' and b.status='confirmed' order by b.created_at desc limit 1`);
  check('a new booking arrives within 15 seconds', await waitFor(() => invitesTo(COACH, since).some((x) => x.ics.includes(`UID:${newId}.invite@`)), 15000),
    `${((invitesTo(COACH, since)[0]?.at ?? Date.now()) - since) / 1000}s`);
  const req = invitesTo(COACH, since).find((x) => x.ics.includes(`UID:${newId}.invite@`));
  check('new lesson: SEQUENCE 0', field(req?.ics ?? '', 'SEQUENCE') === '0');

  // ---------------------------------------------------------------- reschedule: old cancelled, new invited
  const bookingId = psql(`select id from bookings where session_id='${newId}' and status='confirmed'`);
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  since = Date.now();
  await s.locator(`a[href*="reschedule=${bookingId}"]`).click();
  await s.waitForURL(/reschedule=/);
  await s.waitForLoadState('networkidle');
  const later = s.locator('a[href*="at="]');
  await later.first().waitFor({ timeout: 15000 });
  await later.nth(Math.min(6, (await later.count()) - 1)).click();
  await s.waitForURL(/at=/);
  await s.waitForLoadState('networkidle');
  const moved = s.waitForURL(/booked=/, { timeout: 60000 });
  await s.check('input[name=terms_version_id]');
  await s.click('button[type=submit]:has-text("Confirm booking")');
  await moved;
  const movedSession = psql(`select session_id from bookings where rescheduled_from_id='${bookingId}'`);
  await waitFor(() => invitesTo(COACH, since).length >= 2, 15000);
  const afterMove = invitesTo(COACH, since);
  const cancelOld = afterMove.find((x) => x.method === 'CANCEL' && x.ics.includes(`UID:${newId}.invite@`));
  const reqNew = afterMove.find((x) => x.method === 'REQUEST' && x.ics.includes(`UID:${movedSession}.invite@`));
  check('reschedule cancels the old time', cancelOld && /STATUS:CANCELLED/.test(cancelOld.ics) && field(cancelOld.ics, 'SEQUENCE') === '1');
  check('… and invites the new time', Boolean(reqNew));

  // ---------------------------------------------------------------- cancel
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  since = Date.now();
  const row = s.locator('li', { hasText: 'Moved from an earlier time' });
  await row.locator('button[type=button]:has-text("Cancel")').click();
  const dlg = s.locator('dialog[open]');
  await dlg.locator('textarea[name=reason]').fill('Rain');
  await dlg.locator('button[type=submit]').click();
  check('a cancellation removes the event within 15 seconds',
    await waitFor(() => invitesTo(COACH, since).some((x) => x.method === 'CANCEL' && x.ics.includes(`UID:${movedSession}.invite@`)), 15000));
  const cancelMoved = invitesTo(COACH, since).find((x) => x.method === 'CANCEL');
  check('cancellation carries a higher SEQUENCE', field(cancelMoved?.ics ?? '', 'SEQUENCE') === '1');

  // ---------------------------------------------------------------- nothing twice
  const total = mails.length;
  await c.goto(`${BASE}/coach/bookings`, { waitUntil: 'networkidle' });
  psql(`update lesson_sessions set notes = 'no visible change' where id='${psql(`select session_id from bookings where status='confirmed' and coach_id='${coachId}' limit 1`)}'`);
  await new Promise((r) => setTimeout(r, 1500));
  check('a change that does not show is not sent', mails.length === total);

  // ---------------------------------------------------------------- turn off
  await c.goto(`${BASE}/account#calendar`, { waitUntil: 'networkidle' });
  await c.click('button:has-text("Turn off email invitations")');
  await c.locator('text=Off. No more invitations').waitFor({ timeout: 30000 });
  since = Date.now();
  await bookFirstFree(s, 4);
  await new Promise((r) => setTimeout(r, 4000));
  check('no invitations after turning off', invitesTo(COACH, since).length === 0);

  // ---------------------------------------------------------------- others
  const st = await login(browser, 'p3student@nusa.test');
  await st.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  check('students have no calendar card', (await st.locator('#calendar').count()) === 0);

  await browser.close();
  smtp.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED:', failed.map(([n]) => n).join('; '));
    process.exit(1);
  }
  console.log('ALL PASSED');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
