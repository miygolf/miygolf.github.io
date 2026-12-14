// Coach busy times end-to-end test: a coach connects their own calendar (a
// private iCal address); busy times there are not offered to students; an
// entry marked Free, a declined invitation and the academy's own lessons do not
// block; an all-day entry blocks the day; a time the coach fills in their
// calendar while a student is confirming is refused at the last moment; a
// failed read keeps the busy times; disconnecting frees them.
// Needs: the database state left by tests/e2e/phase3.e2e.cjs, Playwright, and
// the app on http://localhost:3000 started with
//   BUSY_CALENDAR_TEST_ORIGIN=http://127.0.0.1:4646
// (the mock calendar server below answers for calendar.google.com).
// Run: node tests/e2e/busy-calendar.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const http = require('http');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const RANGE = '5eed0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001';
const COACH = 'p3coacha@nusa.test';
const GOOD = 'webcal://calendar.google.com/calendar/ical/p3coacha%40nusa.test/private-0f1e2d3c4b5a/basic.ics';
const GONE = 'https://calendar.google.com/calendar/ical/p3coacha%40nusa.test/private-gone/basic.ics';
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};

// ------------------------------------------------------------------ mock calendar server
let calendar = '';
let failing = false;
const hits = [];
const server = http.createServer((req, res) => {
  hits.push(req.url);
  if (req.url.includes('private-gone')) {
    res.writeHead(404).end('Not found');
  } else if (req.url.includes('private-0f1e2d3c4b5a')) {
    if (failing) return void res.writeHead(503).end('busy');
    res.writeHead(200, { 'content-type': 'text/calendar; charset=UTF-8' }).end(calendar);
  } else res.writeHead(404).end();
});

const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Wall-clock time in Kuala Lumpur, written the way Google writes TZID times. */
const kl = (iso) => {
  const d = new Date(Date.parse(iso) + 8 * 3600_000);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, '');
};
const day = (ymd) => ymd.replace(/-/g, '');
function ics(events) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'X-WR-CALNAME:p3coacha@nusa.test', 'X-WR-TIMEZONE:Asia/Kuala_Lumpur',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Kuala_Lumpur', 'BEGIN:STANDARD', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:+08', 'DTSTART:19700101T000000', 'END:STANDARD', 'END:VTIMEZONE',
    ...events.flatMap((e, i) => ['BEGIN:VEVENT', `UID:${e.uid ?? `e${i}@google.com`}`, `DTSTAMP:${stamp(new Date().toISOString())}`, ...e.lines, 'SUMMARY:Private dentist appointment', 'END:VEVENT']),
    'END:VCALENDAR', '',
  ].join('\r\n');
}
const timed = (start, end, extra = [], uid) => ({ uid, lines: [`DTSTART;TZID=Asia/Kuala_Lumpur:${kl(start)}`, `DTEND;TZID=Asia/Kuala_Lumpur:${kl(end)}`, ...extra] });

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
let coachId;
/** Start times (ms) offered to the student in the week holding `iso`. */
async function offered(page, iso) {
  const week = psql(`select date_trunc('week', '${iso}'::timestamptz at time zone 'Asia/Kuala_Lumpur')::date`); // weeks start on Monday
  await page.goto(`${BASE}/student/book?location=${RANGE}&programme=${PRIVATE}&coach=${coachId}&week=${week}`, { waitUntil: 'networkidle' });
  const hrefs = await page.locator('a[href*="at="]').evaluateAll((as) => as.map((a) => new URL(a.href).searchParams.get('at')));
  return new Set(hrefs.map((h) => Date.parse(h)));
}
const slots = (from, to) =>
  psql(`begin; select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='p3student@nusa.test'),'role','authenticated')::text, true);
    set local role authenticated;
    select string_agg(starts_at::text || '|' || ends_at::text, ',' order by starts_at) from public.get_available_slots('${coachId}', '${RANGE}', '${PRIVATE}', current_date + ${from}, current_date + ${to});
    commit;`)
    .split('\n').find((l) => l.includes('|'))
    ?.split(',').map((x) => { const [s, e] = x.split('|'); return { s: new Date(s).toISOString(), e: new Date(e).toISOString() }; }) ?? [];

(async () => {
  await new Promise((r) => server.listen(4646, '127.0.0.1', r));
  coachId = psql("select id from coaches where display_name='Aiman Coach'");
  psql(`delete from app_private.coach_busy_sources where coach_id='${coachId}'`);

  // Free times a student can book now, a few days out, on different days.
  const free = slots(3, 24);
  const byDay = new Map();
  for (const f of free) {
    const d = new Date(Date.parse(f.s) + 8 * 3600_000).toISOString().slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(f);
  }
  const days = [...byDay.keys()].filter((d) => byDay.get(d).length >= 6);
  check('the coach has free times on several days', days.length >= 3, `${days.length} days`);
  const [d1, d2, d3] = days;
  const busy = byDay.get(d1)[1]; // a timed busy entry
  const freeMarked = byDay.get(d1)[4]; // marked Free: must stay bookable
  const declined = byDay.get(d1)[byDay.get(d1).length - 1]; // the coach declined: must stay bookable
  const academy = byDay.get(d3)[2]; // the academy's own invitation: must stay bookable
  calendar = ics([
    timed(busy.s, busy.e),
    timed(freeMarked.s, freeMarked.e, ['TRANSP:TRANSPARENT']),
    timed(declined.s, declined.e, ['ATTENDEE;CN=Aiman;PARTSTAT=DECLINED:mailto:p3coacha@nusa.test', 'ORGANIZER:mailto:someone@example.com']),
    timed(academy.s, academy.e, [], 'f00d0000-0000-0000-0000-000000000001.invite@nusa-golf-academy'),
    { lines: [`DTSTART;VALUE=DATE:${day(d2)}`, `DTEND;VALUE=DATE:${day(d2)}`.replace(day(d2), day(new Date(Date.parse(d2) + 86400_000).toISOString().slice(0, 10)))] },
  ]);

  const browser = await chromium.launch();
  const c = await login(browser, COACH);
  await c.goto(`${BASE}/account#busy`, { waitUntil: 'networkidle' });
  check('coach sees "No double booking"', (await c.locator('[data-testid=busy-calendar-off]').count()) === 1);

  // ---------------------------------------------------------------- wrong addresses
  await c.fill('#busy-url', 'https://evil.example/calendar.ics');
  await c.click('button:has-text("Connect and block busy times")');
  await c.locator('text=private iCal address from Google Calendar').first().waitFor({ timeout: 20000 });
  check('another site is refused', (await c.locator('[data-testid=busy-calendar-off]').count()) === 1);
  const before = hits.length;
  await c.fill('#busy-url', GONE);
  await c.click('button:has-text("Connect and block busy times")');
  await c.locator('text=Could not read that calendar').waitFor({ timeout: 30000 });
  check('an address that does not work is read, refused and not kept',
    hits.length > before && psql(`select count(*) from app_private.coach_busy_sources where coach_id='${coachId}'`) === '0');

  await c.fill('#busy-url', 'https://calendar.google.com/calendar/ical/p3coacha%40nusa.test/public/basic.ics');
  await c.click('button:has-text("Connect and block busy times")');
  await c.locator('text=Public address').first().waitFor({ timeout: 30000 });
  check('Google\'s Public address is refused with a pointer to the Secret one',
    psql(`select count(*) from app_private.coach_busy_sources where coach_id='${coachId}'`) === '0');

  // ---------------------------------------------------------------- connect
  await c.fill('#busy-url', GOOD);
  await c.click('button:has-text("Connect and block busy times")');
  await c.locator('text=Connected.').first().waitFor({ timeout: 30000 });
  const said = await c.locator('[data-testid=busy-calendar-on]').innerText();
  check('connecting reads the calendar at once', /busy times? in the coming weeks/.test(said));
  check('it says which calendar was read and what was skipped', /p3coacha@nusa\.test/.test(said) && /5 entries in total/.test(said) && /not counted/.test(said), said.split('\n')[0]);
  await c.reload({ waitUntil: 'networkidle' });
  check('the card shows it is connected to Google Calendar', /Connected to your Google Calendar/.test(await c.locator('[data-testid=busy-calendar-on]').innerText()));
  check('the secret address is never shown again', !(await c.content()).includes('0f1e2d3c4b5a'));
  check('only start and end times are stored',
    psql(`select count(*) from information_schema.columns where table_schema='app_private' and table_name='coach_busy_blocks'`) === '3');

  // ---------------------------------------------------------------- what students see
  const s = await login(browser, 'p3student@nusa.test');
  const week1 = await offered(s, busy.s);
  check('a busy time is not offered', !week1.has(Date.parse(busy.s)));
  check('an entry marked Free is still offered', week1.has(Date.parse(freeMarked.s)));
  check('an invitation the coach declined is still offered', week1.has(Date.parse(declined.s)));
  const week2 = await offered(s, byDay.get(d2)[0].s);
  check('an all-day entry blocks the whole day', byDay.get(d2).every((f) => !week2.has(Date.parse(f.s))), d2);
  const week3 = await offered(s, academy.s);
  check('the academy\'s own lessons in the calendar do not block', week3.has(Date.parse(academy.s)));

  // ---------------------------------------------------------------- filled while the student confirms
  const target = byDay.get(d3)[4];
  await s.goto(`${BASE}/student/book?location=${RANGE}&programme=${PRIVATE}&coach=${coachId}&at=${encodeURIComponent(target.s)}`, { waitUntil: 'networkidle' });
  check('the student is about to confirm a free time', (await s.locator('button[type=submit]:has-text("Confirm booking")').count()) === 1);
  calendar = calendar.replace('END:VCALENDAR', ics([timed(target.s, target.e, [], 'late@google.com')]).split('END:VTIMEZONE\r\n')[1]);
  psql(`update app_private.coach_busy_sources set checked_at = now() - interval '2 minutes' where coach_id='${coachId}'`);
  const bookingsBefore = psql(`select count(*) from bookings where coach_id='${coachId}'`);
  await s.check('input[name=terms_version_id]');
  await s.click('button[type=submit]:has-text("Confirm booking")');
  await s.locator('text=The coach is busy at that time').waitFor({ timeout: 30000 });
  check('a time filled in the coach\'s calendar a moment ago is refused at confirm',
    psql(`select count(*) from bookings where coach_id='${coachId}'`) === bookingsBefore);

  // ---------------------------------------------------------------- staff are held to it too
  const hint = execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tA <<'SQL' 2>&1
begin;
select set_config('request.jwt.claims', json_build_object('sub',(select id from profiles where email='p3owner@nusa.test'),'role','authenticated')::text, true);
set local role authenticated;
\\set VERBOSITY verbose
select public.staff_book((select id from students where first_name='Sara'), '${coachId}', '${RANGE}', '${PRIVATE}', '${busy.s}'::timestamptz);
rollback;
SQL`).toString();
  check('staff cannot book a busy time either', /COACH_BUSY/.test(hint));

  // ---------------------------------------------------------------- a failed read keeps the busy times
  failing = true;
  await c.goto(`${BASE}/account#busy`, { waitUntil: 'networkidle' });
  await c.click('button:has-text("Check now")');
  await c.locator('text=answered 503').first().waitFor({ timeout: 30000 });
  check('the coach sees the calendar could not be read', true);
  const week1b = await offered(s, busy.s);
  check('the last busy times still block', !week1b.has(Date.parse(busy.s)));
  failing = false;

  // ---------------------------------------------------------------- disconnect
  await c.goto(`${BASE}/account#busy`, { waitUntil: 'networkidle' });
  await c.click('button:has-text("Disconnect")');
  await c.locator('dialog[open] button[type=submit]:has-text("Disconnect")').click();
  await c.locator('[data-testid=busy-calendar-off]').waitFor({ timeout: 20000 });
  const week1c = await offered(s, busy.s);
  check('disconnecting frees the busy time', week1c.has(Date.parse(busy.s)));
  check('nothing is left stored', psql(`select count(*) from app_private.coach_busy_blocks where coach_id='${coachId}'`) === '0');

  // ---------------------------------------------------------------- others
  await s.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  check('students have no busy-calendar card', (await s.locator('#busy').count()) === 0);

  await browser.close();
  server.close();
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
