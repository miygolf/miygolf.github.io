// Lesson invitations for students and parents, end to end: on by default; a
// booking arrives in the student's calendar within seconds; a move cancels the
// old time and adds the new; a cancellation removes it; parents get their
// child's lessons; turning off stops everything, turning on sends what is
// coming. Needs: the database state left by tests/e2e/phase3.e2e.cjs and the
// app on http://localhost:3000 with the mock mail settings:
//   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_USER=e2e SMTP_PASS=e2e SMTP_INSECURE=true
//   EMAIL_FROM="NUSA Golf Academy <academy@nusa.test>"
// Run: node tests/e2e/student-invites.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const net = require('net');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const RANGE = '5eed0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001';
const STUDENT = 'p3student@nusa.test';
const PARENT = 'p3parent@nusa.test';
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
  // Start clean: lessons booked by earlier suites were queued while no mail server listened.
  psql('delete from calendar_invite_optouts; delete from coach_calendar_invites; delete from app_private.student_invite_queue; delete from app_private.student_invites_sent');
  coachId = psql("select id from coaches where display_name='Aiman Coach'");
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- on by default
  const s = await login(browser, STUDENT);
  await s.goto(`${BASE}/account#lesson-calendar`, { waitUntil: 'networkidle' });
  check('students see "Lessons in my calendar", on by default', (await s.locator('[data-testid=lesson-invites-on]').count()) === 1);
  check('students see the Spam tip with the academy address', /Spam[\s\S]*academy@nusa\.test/.test(await s.locator('[data-testid=spam-tip]').innerText()));

  // ---------------------------------------------------------------- the student books: in their calendar within seconds
  let since = Date.now();
  await bookFirstFree(s, 3);
  const bookingId = psql(`select b.id from bookings b join students st on st.id=b.student_id
    where st.first_name='Sara' and b.coach_id='${coachId}' and b.status='confirmed' order by b.created_at desc limit 1`);
  check('a booking arrives in the student\'s calendar within 15 seconds',
    await waitFor(() => invitesTo(STUDENT, since).some((x) => x.ics.includes(`UID:${bookingId}.lesson@`)), 15000),
    `${(((invitesTo(STUDENT, since)[0] || {}).at ?? Date.now()) - since) / 1000}s`);
  const req = invitesTo(STUDENT, since).find((x) => x.ics.includes(`UID:${bookingId}.lesson@`));
  check('it is a REQUEST with the lesson, coach and a reminder',
    req?.method === 'REQUEST' && /SUMMARY:Golf lesson · Private Lesson/.test(req.ics) && /DESCRIPTION:Coach: Aiman Coach/.test(req.ics) && /TRIGGER:-PT2H/.test(req.ics));
  check('the student is the attendee; SEQUENCE 0',
    new RegExp(`ATTENDEE;[^:]*:mailto:${STUDENT}`).test(req?.ics ?? '') && field(req?.ics ?? '', 'SEQUENCE') === '0');
  const others = mails.filter((m) => m.at >= since && !m.to.includes(STUDENT) && calendarPart(m.data)?.ics?.includes(`UID:${bookingId}.lesson@`));
  check('no one else gets this invitation (Sara has no parent)', others.length === 0, others.map((m) => m.to.join()).join(' '));

  // ---------------------------------------------------------------- moved: old removed, new added
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  since = Date.now();
  await s.locator(`a[href*="reschedule=${bookingId}"]`).click();
  await s.waitForURL(/reschedule=/);
  await s.waitForLoadState('networkidle');
  const later = s.locator('a[href*="at="]');
  await later.first().waitFor({ timeout: 15000 });
  await later.nth(Math.min(7, (await later.count()) - 1)).click();
  await s.waitForURL(/at=/);
  await s.waitForLoadState('networkidle');
  const moved = s.waitForURL(/booked=/, { timeout: 60000 });
  await s.check('input[name=terms_version_id]');
  await s.click('button[type=submit]:has-text("Confirm booking")');
  await moved;
  const newId = psql(`select id from bookings where rescheduled_from_id='${bookingId}'`);
  await waitFor(() => invitesTo(STUDENT, since).length >= 2, 15000);
  const afterMove = invitesTo(STUDENT, since);
  check('moving cancels the old time', afterMove.some((x) => x.method === 'CANCEL' && x.ics.includes(`UID:${bookingId}.lesson@`) && /STATUS:CANCELLED/.test(x.ics)));
  check('… and adds the new time', afterMove.some((x) => x.method === 'REQUEST' && x.ics.includes(`UID:${newId}.lesson@`)));

  // ---------------------------------------------------------------- cancelled: removed
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  since = Date.now();
  const row = s.locator('li', { hasText: 'Moved from an earlier time' });
  await row.locator('button[type=button]:has-text("Cancel")').click();
  const dlg = s.locator('dialog[open]');
  await dlg.locator('textarea[name=reason]').fill('Rain');
  await dlg.locator('button[type=submit]').click();
  check('a cancellation removes it within 15 seconds',
    await waitFor(() => invitesTo(STUDENT, since).some((x) => x.method === 'CANCEL' && x.ics.includes(`UID:${newId}.lesson@`)), 15000));
  check('the cancellation carries a higher SEQUENCE', field(invitesTo(STUDENT, since).find((x) => x.method === 'CANCEL')?.ics ?? '', 'SEQUENCE') === '1');

  // ---------------------------------------------------------------- parents get their child's lessons
  since = Date.now();
  const danish = psql("select id from students where first_name='Danish'");
  const junior = '5eed1000-0000-0000-0000-000000000003'; // a programme juniors may take, taught by Coach Aiman at the range
  psql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='p3owner@nusa.test'),'role','authenticated')::text, true);
    set local role authenticated;
    select public.staff_book('${danish}', '${coachId}', '${RANGE}', '${junior}',
      (select starts_at from public.get_available_slots('${coachId}', '${RANGE}', '${junior}', current_date + 5, current_date + 25) offset 9 limit 1));
    commit;`);
  const dBooking = psql(`select id from bookings where student_id='${danish}' and status='confirmed' order by created_at desc limit 1`);
  const kickParent = await login(browser, PARENT); // any page view with a booking action kicks the worker; the daily job does too
  await kickParent.goto(`${BASE}/account#lesson-calendar`, { waitUntil: 'networkidle' });
  await kickParent.click('button:has-text("Turn off")');
  await kickParent.locator('text=Off. Lessons will no longer').waitFor({ timeout: 30000 });
  await kickParent.click('button:has-text("Turn on lessons in my calendar")');
  await kickParent.locator('text=On. Your lessons in the next 30 days').waitFor({ timeout: 30000 });
  check('a parent gets their child\'s lesson', await waitFor(() => invitesTo(PARENT, since).some((x) => x.ics.includes(`UID:${dBooking}.lesson@`)), 15000));
  const pi = invitesTo(PARENT, since).find((x) => x.ics.includes(`UID:${dBooking}.lesson@`));
  check('… named for the child', /SUMMARY:Danish's golf lesson/.test(pi?.ics ?? ''), field(pi?.ics ?? '', 'SUMMARY'));
  check('… sent once, not twice after turning off and on', invitesTo(PARENT, since).filter((x) => x.ics.includes(`UID:${dBooking}.lesson@`)).length === 1);

  // ---------------------------------------------------------------- turned off: nothing at all
  await s.goto(`${BASE}/account#lesson-calendar`, { waitUntil: 'networkidle' });
  await s.click('button:has-text("Turn off")');
  await s.locator('text=Off. Lessons will no longer').waitFor({ timeout: 30000 });
  since = Date.now();
  await bookFirstFree(s, 5);
  await new Promise((r) => setTimeout(r, 4000));
  check('nothing is sent after turning off', invitesTo(STUDENT, since).length === 0);
  await s.goto(`${BASE}/account#lesson-calendar`, { waitUntil: 'networkidle' });
  check('the card says it is off', (await s.locator('[data-testid=lesson-invites-off]').count()) === 1);
  since = Date.now();
  await s.click('button:has-text("Turn on lessons in my calendar")');
  await s.locator('text=On. Your lessons in the next 30 days').waitFor({ timeout: 30000 });
  check('turning on again sends the coming lessons', await waitFor(() => invitesTo(STUDENT, since).some((x) => x.method === 'REQUEST'), 15000));

  // ---------------------------------------------------------------- coaches
  const c = await login(browser, 'p3coacha@nusa.test');
  await c.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  check('coaches have no student lesson card', (await c.locator('#lesson-calendar').count()) === 0);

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
