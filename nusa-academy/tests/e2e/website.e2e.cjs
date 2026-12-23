// The public website end to end: every page signed out (phone and desktop, no
// sideways scroll, no browser errors), a free time carried through sign-up,
// email confirmation and sign-in to the booking page, and the staff Website
// page (switches, coach photo, contact details) with who may use it.
// Needs: the local database with the demo data (supabase/demo/reset.sql, then
// data.sql) and the app on http://localhost:3000.
// Run: node tests/e2e/website.e2e.cjs (BASE_URL=… for another port)
const { chromium } = require('playwright');
const { execSync } = require('child_process');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const API = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const PASS = 'NusaDemo2026';
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -qtA`, { input: sql }).toString().trim();
const env = require('fs').existsSync('.env.local') ? require('fs').readFileSync('.env.local', 'utf8') : '';
const SERVICE = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || (env.match(/^SUPABASE_(?:SECRET|SERVICE_ROLE)_KEY=(.+)$/m) || [])[1];
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`);
};
const stamp = Date.now();

(async () => {
  // Start: every coach on the website; contact details empty.
  psql(`set session_replication_role = replica;
    update coaches set show_on_website = true, photo_path = null;
    update programmes set show_on_website = true; update packages set show_on_website = true; update locations set show_on_website = true;
    delete from website_content;
    update system_settings set value = '""' where key in ('website.whatsapp','website.email','website.instagram','website.tiktok','website.facebook');
    update system_settings set value = 'true' where key in ('website.published','website.show_prices');`);
  const browser = await chromium.launch();
  const errors = [];
  const open = async (options = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
    return p;
  };
  const signIn = async (p, email, password = PASS) => {
    await p.goto(`${BASE}/login`);
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', password);
    await p.click('button[type=submit]');
    await p.waitForURL((u) => u.pathname !== '/login');
  };

  // ---------------------------------------------------------------- staff page
  const admin = await open();
  await signIn(admin, 'admin@demo.nusagolf.com');
  await admin.goto(`${BASE}/admin/website`);
  const sw = (name) => admin.getByRole('switch', { name: `Show ${name} on the website` });
  const flip = async (name, to) => {
    await sw(name).click();
    await admin.waitForFunction(([n, t]) => document.querySelector(`[aria-label="Show ${n} on the website"]:not([disabled])`)?.getAttribute('aria-checked') === t, [name, String(to)]);
    await admin.reload();
  };
  await flip('Hafiz Omar', false);
  check('staff: a coach switched off stays off', (await sw('Hafiz Omar').getAttribute('aria-checked')) === 'false');
  const visitor = await open();
  await visitor.goto(`${BASE}/coaches`);
  check('website: a coach who is off is not listed', !(await visitor.innerText('main')).includes('Hafiz Omar') && (await visitor.innerText('main')).includes('Aiman Rashid'));
  check('website: and has no page', (await visitor.goto(`${BASE}/coaches/hafiz-omar`)).status() === 404);
  await flip('Hafiz Omar', true);
  await visitor.goto(`${BASE}/coaches`);
  check('website: switched on, the coach shows at once', (await visitor.innerText('main')).includes('Hafiz Omar'));

  // A real JPEG made in the browser, wider than tall.
  const jpeg = await admin.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1600; c.height = 900;
    const x = c.getContext('2d');
    x.fillStyle = '#557'; x.fillRect(0, 0, 1600, 900);
    return c.toDataURL('image/jpeg').split(',')[1];
  });
  const hafiz = psql(`select id from coaches where display_name = 'Hafiz Omar'`);
  await admin.getByTestId(`photo-${hafiz}`).setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await admin.getByRole('button', { name: 'Remove the photo of Hafiz Omar' }).waitFor();
  await visitor.goto(`${BASE}/coaches/hafiz-omar`);
  const size = await visitor.locator('img[alt="Coach Hafiz Omar"]').evaluate(async (i) => { await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; });
  check('website: the photo shows, cut to 800x1000', size === '800x1000', size);
  await flip('Hafiz Omar', false);
  const photo = await (await fetch(`${BASE}/coach-photo/${hafiz}?x=${stamp}`)).status;
  check('website: photo of a coach who is off is not given out', photo === 404, photo);
  await admin.getByRole('button', { name: 'Remove the photo of Hafiz Omar' }).click();
  await admin.getByRole('button', { name: 'Add a photo of Hafiz Omar' }).waitFor();
  check('staff: photo removed, file deleted', psql(`select count(*) from storage.objects where bucket_id = 'coach-photos' and name like '${hafiz}/%'`) === '0');

  const save = () => admin.locator('[data-testid=web-settings] button[type=submit]').click();
  await admin.fill('[name="v_website.instagram"]', 'https://elsewhere.example/nusa');
  await save();
  await admin.getByText('Instagram: enter your Instagram name').first().waitFor();
  check('staff: another site is refused as Instagram link, text kept', (await admin.inputValue('[name="v_website.instagram"]')).includes('elsewhere'));
  await admin.fill('[name="v_website.instagram"]', '@nusagolf');
  await admin.fill('[name="v_website.whatsapp"]', '012-345 6789');
  await admin.fill('[name="v_website.email"]', 'hello@nusa.test');
  await save();
  await admin.getByText(/^Saved 3 settings/).waitFor();
  await visitor.goto(BASE);
  const links = await visitor.locator('footer a').evaluateAll((a) => a.map((x) => x.href));
  check('website: contact links', links.includes('https://www.instagram.com/nusagolf') && links.some((l) => l.startsWith('https://wa.me/60123456789')), links.filter((l) => !l.includes('localhost')).join(' '));
  await visitor.goto(`${BASE}/privacy`);
  check('privacy notice names a contact', (await visitor.innerText('article')).includes('hello@nusa.test'));

  // Own answers and the home picture.
  const answers = admin.locator('[data-testid=web-answers]');
  await answers.getByLabel('Do I need my own clubs?').fill('No. <b>Borrow</b> ours.');
  await answers.getByLabel('Answer', { exact: true }).first().fill('An answer without its question');
  await answers.getByRole('button', { name: 'Save answers' }).click();
  await answers.getByText('One answer has no question').waitFor();
  check('staff: an answer without a question is refused, text kept', (await answers.getByLabel('Do I need my own clubs?').inputValue()).startsWith('No.'));
  await answers.getByLabel('Your own question').first().fill('Is there parking?');
  await answers.getByRole('button', { name: 'Save answers' }).click();
  await answers.getByText('Saved. 2 answers on the website.').waitFor();
  await admin.getByTestId('home-photo').setInputFiles({ name: 'range.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await admin.locator('[data-testid=web-photo]').getByRole('button', { name: 'Remove the photo' }).waitFor();
  await visitor.goto(BASE);
  const asked = await visitor.locator('details summary').allInnerTexts();
  check('website: own answers come first, as plain text; empty ones do not show', asked.some((t) => /own clubs/.test(t)) && asked.some((t) => /parking/.test(t)) && !asked.some((t) => /wear/.test(t))
    && asked.findIndex((t) => /own clubs/.test(t)) < asked.findIndex((t) => /How do I book/.test(t)) && (await visitor.content()).includes('&lt;b&gt;Borrow'));
  const home = visitor.locator('img[src*="site-photo"]');
  check('website: home photo shows, cut to 1600x1200 or smaller', await home.evaluate(async (i) => { await i.decode(); return Math.abs(i.naturalWidth / i.naturalHeight - 4 / 3) < 0.01; }));
  const file = psql(`select value #>> '{}' from website_content where key = 'home_photo'`).replace('home/', '');
  check('website: only the photo in use is given out', (await fetch(`${BASE}/site-photo/${file}`)).status === 200 && (await fetch(`${BASE}/site-photo/00000000-0000-0000-0000-000000000000.jpg`)).status === 404);
  await admin.locator('[data-testid=web-photo]').getByRole('button', { name: 'Remove the photo' }).click();
  await admin.locator('[data-testid=web-photo]').getByRole('button', { name: 'Add a photo' }).waitFor();
  await visitor.goto(BASE);
  check('website: photo removed, file deleted, the drawing is back', (await home.count()) === 0 && psql(`select count(*) from storage.objects where bucket_id = 'website'`) === '0' && (await visitor.locator('svg .flight-line').count()) > 0);

  const student = await open();
  await signIn(student, 'student@demo.nusagolf.com');
  await student.goto(`${BASE}/admin/website`);
  check('a student cannot open the staff page', !student.url().endsWith('/admin/website') || (await student.getByRole('switch').count()) === 0);

  // ---------------------------------------------------------------- every page, two sizes
  const paths = ['/', '/lessons', '/coaches', '/coaches/aiman-rashid', '/locations', '/locations/shah-alam', '/times', '/times?lesson=junior-development', '/privacy'];
  await Promise.all([[390, 844], [360, 740], [320, 640], [1440, 900]].map(async ([width, height]) => {
    const p = await open({ viewport: { width, height } });
    const bad = [];
    for (const path of paths) {
      const r = await p.goto(BASE + path);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const h1 = await p.locator('h1').count();
      // The page clips what sticks out, so the header's own edge is measured too.
      const out = await p.evaluate(() => [...document.querySelectorAll('header a, header summary')].filter((e) => e.offsetWidth && e.getBoundingClientRect().right > innerWidth - 16).length);
      if (r.status() !== 200 || wide > 0 || out > 0 || h1 !== 1) bad.push(`${path} ${r.status()} +${wide}px out:${out} h1:${h1}`);
    }
    check(`all pages at ${width}px: open, one heading, no sideways scroll`, bad.length === 0, bad.join('; '));
    await p.context().close();
  }));
  await visitor.goto(BASE);
  const html = await visitor.content();
  const private_ = psql(`select email from profiles where email is not null union select phone from profiles where phone is not null`).split('\n').filter(Boolean);
  check('home page holds no person\'s email or phone', !private_.some((x) => html.includes(x)));
  check('listed by search engines', (await visitor.locator('meta[name=robots]').getAttribute('content')).startsWith('index'));
  const map = await (await fetch(`${BASE}/sitemap.xml`)).text();
  check('sitemap: shown coaches only', map.includes('/coaches/aiman-rashid') && !map.includes('hafiz-omar'));
  check('link preview image exists', (await fetch(new URL(new URL(await visitor.locator('meta[property="og:image"]').getAttribute('content')).pathname, BASE))).ok);

  // ---------------------------------------------------------------- phone menu
  await visitor.locator('header').getByText('Menu').click();
  await visitor.locator('header').getByRole('link', { name: 'Coaches' }).last().click();
  await visitor.waitForURL('**/coaches');
  check('phone menu opens a page', true);

  // ---------------------------------------------------------------- book: sign up
  await visitor.goto(`${BASE}/times?lesson=private-lesson&coach=aiman-rashid`);
  await visitor.locator('a[href^="/book?"]').first().click();
  await visitor.waitForURL('**/book?**');
  const at = new URL(visitor.url()).searchParams.get('at');
  if (await visitor.getByRole('heading', { name: 'Which place suits you?' }).count()) await visitor.locator('main li a').first().click();
  await visitor.getByRole('heading', { name: 'Nearly there' }).waitFor();
  check('book: shows the lesson chosen', /Private Lesson/.test(await visitor.innerText('dl')) && /Aiman Rashid/.test(await visitor.innerText('dl')));
  await visitor.getByRole('link', { name: 'Create an account' }).click();
  await visitor.fill('#full_name', 'Web Visitor');
  await visitor.fill('#email', `web-${stamp}@nusa.test`);
  await visitor.fill('#password', PASS);
  await visitor.locator('[name=is_adult]').check();
  await visitor.locator('[name=pdpa_consent]').check();
  await visitor.getByRole('button', { name: 'Create account' }).click();
  await visitor.waitForURL('**/student/book?**');
  check('sign-up carries on with that time', new URL(visitor.url()).searchParams.get('at') === at, visitor.url());
  await visitor.getByRole('button', { name: 'Confirm booking' }).waitFor();
  const confirm = await visitor.innerText('main');
  check('booking page shows it ready to confirm', /Private Lesson/.test(confirm) && /Aiman Rashid/.test(confirm));
  await visitor.screenshot({ path: '/tmp/website-book.png', fullPage: true });

  // The same, for sign-ups that first confirm their email, on another device.
  const next = `/book?${new URL(visitor.url()).searchParams}`;
  const made = await (await fetch(`${API}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'signup', email: `web2-${stamp}@nusa.test`, password: PASS, data: { full_name: 'Web Two', account_type: 'student', is_adult: 'true', pdpa_consent: 'true', signup_next: next } }),
  })).json();
  const other = await open();
  await other.goto(`${BASE}/auth/confirm?token_hash=${made.hashed_token}&type=signup`);
  await other.getByRole('button').first().click();
  await other.waitForURL('**/student/book?**').catch(() => {});
  check('confirming the email carries on with that time', other.url().includes('/student/book') && new URL(other.url()).searchParams.get('at') === at, other.url());

  // Signed in already: straight to the booking page; a made-up "next" never leaves the app.
  await student.goto(BASE + next);
  check('signed-in student goes straight to booking', student.url().includes('/student/book'), student.url());
  const parent = await open();
  await parent.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await parent.fill('input[name=email]', 'parent@demo.nusagolf.com');
  await parent.fill('input[name=password]', PASS);
  await parent.click('button[type=submit]');
  await parent.waitForURL('**/parent/book?**');
  check('sign-in carries a parent on to their booking', new URL(parent.url()).searchParams.get('at') === at);

  // A new parent has no child yet: adding one comes back to the lesson they chose.
  const mum = await open();
  await mum.goto(`${BASE}/signup?as=parent&next=${encodeURIComponent(next)}`);
  await mum.fill('#full_name', 'Web Parent');
  await mum.fill('#email', `web3-${stamp}@nusa.test`);
  await mum.fill('#password', PASS);
  if (await mum.locator('[name=is_adult]').count()) await mum.locator('[name=is_adult]').check();
  await mum.locator('[name=pdpa_consent]').check();
  await mum.getByRole('button', { name: 'Create account' }).click();
  await mum.waitForURL('**/parent/book?**');
  await mum.getByRole('link', { name: 'Add your child' }).click();
  await mum.waitForURL('**/parent/register-junior?**');
  await mum.fill('[name=first_name]', 'Web Kid');
  await mum.fill('[name=date_of_birth]', '2016-05-04');
  await mum.locator('[name=guardian_consent]').check();
  await mum.getByRole('button', { name: 'Save and carry on booking' }).click();
  await mum.waitForURL((u) => u.pathname === '/parent/book' && u.searchParams.has('student'));
  await mum.getByRole('button', { name: 'Confirm booking' }).waitFor();
  check('a parent who adds a child comes back to the lesson they chose', new URL(mum.url()).searchParams.get('at') === at && /Private Lesson/.test(await mum.innerText('main')), mum.url());
  await mum.goto(`${BASE}/parent/register-junior?next=${encodeURIComponent('//elsewhere.example/book')}`);
  check('adding a child ignores a "next" outside the app', (await mum.locator('input[name=next]').count()) === 0);
  const evil = await open();
  await evil.goto(`${BASE}/signup?next=${encodeURIComponent('https://elsewhere.example/')}`);
  check('sign-up ignores a "next" outside the app', (await evil.locator('input[name=next]').count()) === 0);

  // ---------------------------------------------------------------- free times, day by day
  await evil.goto(`${BASE}/times`);
  const days = evil.getByRole('navigation', { name: 'Days' });
  const freeDay = days.locator('a:not([aria-current]):not([aria-label*="nothing free"])').first();
  const label = (await freeDay.getAttribute('aria-label'));
  await freeDay.click();
  await evil.getByRole('heading', { name: label }).waitFor();
  check('times: one day at a time, in am and pm', (await days.locator('a').count()) === 7 && (await evil.locator('main a[href^="/book?"]').allInnerTexts()).every((t) => /^\d{1,2}(:\d\d)? (am|pm)/.test(t)));
  await evil.getByLabel('Place').selectOption({ index: 1 });
  await evil.waitForURL('**location=**');
  check('times: choosing a place answers at once, same day', (await evil.getByRole('heading', { name: label }).count()) === 1);

  // ---------------------------------------------------------------- nobody to book yet: nothing pretends otherwise
  const hours = psql(`select coalesce(json_agg(h), '[]') from location_operating_hours h join locations l on l.id = h.location_id where l.slug = 'putrajaya'`);
  psql(`set session_replication_role = replica; delete from location_operating_hours where location_id = (select id from locations where slug = 'putrajaya')`);
  for (const n of ['Aiman Rashid', 'Bella Tan']) await flip(n, false);
  await evil.goto(BASE);
  const bare = await evil.innerText('body');
  const desc = await evil.locator('meta[name=description]').getAttribute('content');
  check('no coach: no promise of free times or coaches', !/free time|coaches/i.test(bare.replace(/a coach and a free time/g, '')) && !/free lesson times|coaches/.test(desc), desc);
  check('no coach: the free times and coaches pages are gone', (await fetch(`${BASE}/times`)).status === 404 && (await fetch(`${BASE}/coaches`)).status === 404);
  await evil.goto(`${BASE}/book`);
  check('no coach: "Book a lesson" starts at the lessons', evil.url().endsWith('/lessons'));
  await evil.goto(`${BASE}/locations/putrajaya`);
  const closed = await evil.innerText('main');
  check('a place without lesson hours does not offer booking', /not open for online booking yet/.test(closed) && (await evil.locator('main a[href^="/book"], main a[href^="/times"]').count()) === 0 && !/Closed/.test(closed));
  check('and asks on WhatsApp instead, naming the place', /Putrajaya/.test(decodeURIComponent(await evil.locator('main a[href^="https://wa.me/"]').first().getAttribute('href'))));
  psql(`set session_replication_role = replica; insert into location_operating_hours select * from json_populate_recordset(null::location_operating_hours, '${hours}')`);
  for (const n of ['Aiman Rashid', 'Bella Tan']) await flip(n, true);

  // ---------------------------------------------------------------- off
  await admin.locator('[name="v_website.show_prices"]').uncheck();
  await save();
  await admin.getByText(/^Saved 1 setting/).waitFor();
  await evil.goto(`${BASE}/lessons`);
  check('prices off: no price on the page', !/RM\s?\d/.test(await evil.innerText('body')));
  await admin.locator('[name="v_website.show_prices"]').check();
  await admin.locator('[name="v_website.published"]').uncheck();
  await save();
  await admin.getByText(/^Saved 2 settings/).waitFor();
  const off = await evil.goto(`${BASE}/lessons`);
  await evil.goto(BASE);
  check('website off: pages are gone, home is the sign-in page, not listed', off.status() === 404 && (await evil.getByRole('link', { name: 'Sign in' }).count()) > 0 && (await evil.locator('meta[name=robots]').first().getAttribute('content')).includes('noindex'));
  await admin.locator('[name="v_website.published"]').check();
  await save();
  await admin.getByText(/^Saved 1 setting/).waitFor();

  check('no browser errors', errors.length === 0, [...new Set(errors)].slice(0, 3).join(' | '));
  await browser.close();
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
