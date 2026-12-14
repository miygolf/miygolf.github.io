// Phase 7 end-to-end test, against a PRODUCTION build (the service worker only
// runs there): every page of every portal on a phone (loads, no error, no
// sideways scrolling, no blocked content, load time), the service worker
// (caches no private page, offline page, push display), Web Push delivered by
// the server through a local mock push service (encrypted payload decrypted
// here, gone devices removed, foreign hosts refused), security headers,
// resend invite, PDPA erasure with file removal, and permission blocks.
//
// 1. node tests/e2e/phase7.e2e.cjs --prepare
//      writes a test certificate and VAPID keys and prints the env file path
// 2. npm run build && (set -a; . <env file>; set +a; npm start)
// 3. SUPABASE_SECRET_KEY=… node tests/e2e/phase7.e2e.cjs   (right after `npx supabase db reset`)
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const CRON = 'e2e-cron-secret-0123456789';
const LOC = '7e2e0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001'; // seed: Private Lesson
const DIR = process.env.PUSH_E2E_DIR || path.join(os.tmpdir(), 'nusa-push-e2e');
const ENV_FILE = path.join(DIR, 'server.env');
const SHOTS = process.env.SHOTS_DIR || os.tmpdir();
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

if (process.argv.includes('--prepare')) {
  fs.mkdirSync(DIR, { recursive: true });
  execSync(
    `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "${DIR}/key.pem" -out "${DIR}/cert.pem" ` +
      `-days 30 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" 2>/dev/null`,
  );
  const vapid = crypto.createECDH('prime256v1');
  vapid.generateKeys();
  fs.writeFileSync(
    ENV_FILE,
    [
      `NEXT_PUBLIC_VAPID_PUBLIC_KEY=${b64u(vapid.getPublicKey())}`,
      `VAPID_PRIVATE_KEY=${b64u(vapid.getPrivateKey())}`,
      'VAPID_SUBJECT=mailto:e2e@nusa.test',
      `NODE_EXTRA_CA_CERTS=${DIR}/cert.pem`,
      'PUSH_EXTRA_HOSTS=127.0.0.1:4646',
      `CRON_SECRET=${CRON}`,
      '',
    ].join('\n'),
  );
  console.log(ENV_FILE);
  process.exit(0);
}

const SERVER_ENV = Object.fromEntries(
  fs.readFileSync(ENV_FILE, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
const asUser = (email, sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tA -v ON_ERROR_STOP=1`, {
    stdio: 'pipe',
    input: `begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='${email}'), 'role','authenticated')::text, true);
    set local role authenticated;
    ${sql};
    commit;`,
  }).toString();
const until = async (fn, ms = 25000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};

// ------------------------------------------------------------------ mock push service (https, test certificate)
const pushes = [];
const pushServer = https.createServer(
  { key: fs.readFileSync(path.join(DIR, 'key.pem')), cert: fs.readFileSync(path.join(DIR, 'cert.pem')) },
  (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      pushes.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      if (req.url.includes('/gone')) {
        res.writeHead(410);
        res.end('Gone');
      } else {
        res.writeHead(201);
        res.end();
      }
    });
  },
);

/** A browser-like push subscription whose messages this test can decrypt. */
function device(name) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    ecdh,
    auth,
    json: { endpoint: `https://127.0.0.1:4646/push/${name}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } },
  };
}
function decrypt(dev, body) {
  const ece = require('http_ece');
  return JSON.parse(ece.decrypt(body, { version: 'aes128gcm', privateKey: dev.ecdh, authSecret: b64u(dev.auth) }).toString('utf8'));
}

async function setup() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['p7owner@nusa.test', 'Nora Owner', { account_type: 'staff_invite' }],
    ['p7mgr@nusa.test', 'Danial Manager', { account_type: 'staff_invite' }],
    ['p7coach@nusa.test', 'Farid Coach', { account_type: 'staff_invite' }],
    ['p7student@nusa.test', 'Mira Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['p7parent@nusa.test', 'Zara Parent', { account_type: 'parent', pdpa_consent: 'true' }],
    ['p7leaver@nusa.test', 'Leila Leaver', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p7owner@nusa.test')");
  asUser('p7owner@nusa.test', `
    select public.grant_role((select id from profiles where email='p7mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p7coach@nusa.test'), 'coach')`);
  asUser('p7parent@nusa.test', "select public.register_junior('Adam', 'Zara', (current_date - interval '11 years')::date, 'mother', true)");
  psql(`insert into locations (id, name, slug, address_line1, city, state) values ('${LOC}', 'E2E Seven Range', 'e2e-seven', '7 Jalan Ujian', 'Klang', 'Selangor');
        insert into coach_locations (coach_id, location_id) select id, '${LOC}' from coaches where display_name = 'Farid Coach';
        insert into programme_locations (programme_id, location_id) values ('${PRIVATE}', '${LOC}') on conflict do nothing;
        update students set home_location_id = '${LOC}' where first_name in ('Mira', 'Adam', 'Leila');
        insert into student_coaches (coach_id, student_id, is_primary)
          select c.id, s.id, true from coaches c, students s where c.display_name = 'Farid Coach' and s.first_name in ('Mira', 'Adam', 'Leila');`);
  // Lessons so the pages have something to show.
  for (const [first, hours, status] of [['Mira', 30, 'confirmed'], ['Adam', 54, 'confirmed'], ['Mira', -50, 'completed']]) {
    psql(`with s as (
        insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, status)
        select c.id, '${LOC}', '${PRIVATE}', t, t + interval '1 hour', 1, '${status === 'completed' ? 'completed' : 'scheduled'}'
        from coaches c, (select date_trunc('hour', now()) + interval '${hours} hours' as t) x
        where c.display_name = 'Farid Coach' returning id, coach_id, starts_at, ends_at)
      insert into bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr)
      select s.id, st.id, s.coach_id, '${LOC}', '${PRIVATE}', s.starts_at, s.ends_at, '${status}', 'staff_created', 250
      from s, students st where st.first_name = '${first}'`);
  }
  // Leila has a swing video in storage (removed when her data is erased).
  const leila = psql("select id from students where first_name='Leila'");
  const file = `${leila}/e2e-leila.mp4`;
  const { error: upErr } = await admin.storage.from('swing-videos').upload(file, Buffer.from('not really a video'), { contentType: 'video/mp4' });
  if (upErr) throw upErr;
  psql(`insert into swing_videos (student_id, storage_path, mime_type, size_bytes, status) values ('${leila}', '${file}', 'video/mp4', 18, 'ready')`);
  // A coach who was invited but never set up the account.
  const { error: invErr } = await admin.auth.admin.inviteUserByEmail('p7newcoach@nusa.test', {
    data: { account_type: 'staff_invite', full_name: 'Nadia Newcoach', pdpa_consent: 'false' },
  });
  if (invErr) throw invErr;
  // As the Invite form does: the role is granted straight away, which marks
  // the profile active even though the person has never signed in.
  psql(`insert into user_roles (user_id, role_id) select p.id, r.id from profiles p, roles r
        where p.email = 'p7newcoach@nusa.test' and r.key = 'coach'`);
  psql(`update profiles set status = 'active' where email = 'p7newcoach@nusa.test'`);
  return { admin, leila, file };
}

async function login(browser, email, opts = {}) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  const ctx = await browser.newContext({ ...(opts.desktop ? { viewport: { width: 1360, height: 900 } } : devices['Pixel 7']) });
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(`error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) page.problems.push(`csp: ${m.text().slice(0, 160)}`);
  });
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

const seen = (page, selector, timeout = 15000) =>
  page.locator(selector).first().waitFor({ timeout }).then(() => true, () => false);

/** Opens every page in the menu on a phone and checks it renders cleanly. */
async function sweep(page, role, extra = []) {
  const hrefs = await page.evaluate(() =>
    [...new Set([...document.querySelectorAll('nav a[href^="/"]')].map((a) => a.getAttribute('href')))],
  );
  const pages = [...new Set([...hrefs.filter((h) => !h.startsWith('/auth')), '/account', '/notifications', ...extra])];
  const times = [];
  const bad = [];
  for (const href of pages) {
    page.problems = [];
    const t0 = Date.now();
    const res = await page.goto(`${BASE}${href}`, { waitUntil: 'networkidle' });
    times.push(Date.now() - t0);
    const shape = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      h1: Boolean(document.querySelector('h1')),
      crashed: /Application error|Something went wrong/i.test(document.body.innerText),
    }));
    const why = [];
    if (!res || res.status() >= 400) why.push(`status ${res && res.status()}`);
    if (shape.overflow > 1) why.push(`scrolls sideways by ${shape.overflow}px`);
    if (!shape.h1) why.push('no heading');
    if (shape.crashed) why.push('error screen');
    why.push(...page.problems);
    if (why.length) bad.push(`${href}: ${why.join('; ')}`);
  }
  times.sort((a, b) => a - b);
  check(`${role}: all ${pages.length} pages load on a phone without errors or sideways scrolling`, bad.length === 0, bad.join(' | '));
  return { pages, median: times[Math.floor(times.length / 2)], slowest: times[times.length - 1] };
}

(async () => {
  await new Promise((r) => pushServer.listen(4646, '127.0.0.1', r));
  const { admin, leila, file } = await setup();
  const browser = await chromium.launch();
  const perf = {};

  // ---------------------------------------------------------------- security headers
  const head = await fetch(`${BASE}/login`);
  const csp = head.headers.get('content-security-policy') || '';
  check('pages send a Content-Security-Policy', /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && csp.includes('http://127.0.0.1:54321'), csp.slice(0, 120));
  check('production CSP has no eval', !csp.includes('unsafe-eval'));
  check('HSTS, nosniff and no framing', /max-age=/.test(head.headers.get('strict-transport-security') || '')
    && head.headers.get('x-content-type-options') === 'nosniff' && head.headers.get('x-frame-options') === 'DENY');
  const swRes = await fetch(`${BASE}/sw.js`);
  check('the service worker is never cached by the browser', /no-cache/.test(swRes.headers.get('cache-control') || '') && swRes.status === 200);
  const offline = await fetch(`${BASE}/offline`);
  check('the offline page is public', offline.status === 200 && (await offline.text()).includes('You are offline'));

  // ---------------------------------------------------------------- every page, every portal, on a phone
  const s = await login(browser, 'p7student@nusa.test');
  const st = await sweep(s, 'student');
  perf.student = st;
  const p = await login(browser, 'p7parent@nusa.test');
  perf.parent = await sweep(p, 'parent');
  const c = await login(browser, 'p7coach@nusa.test');
  perf.coach = await sweep(c, 'coach');
  const m = await login(browser, 'p7mgr@nusa.test');
  perf.manager = await sweep(m, 'manager', [`/manager/students/${leila}`]);
  const a = await login(browser, 'p7owner@nusa.test');
  perf.admin = await sweep(a, 'super admin', [`/admin/students/${leila}`]);
  const medians = Object.values(perf).map((x) => x.median);
  const slowest = Math.max(...Object.values(perf).map((x) => x.slowest));
  check('pages open quickly on a phone (median under 2.5 s, none over 8 s)', Math.max(...medians) < 2500 && slowest < 8000,
    `medians ${medians.join('/')} ms, slowest ${slowest} ms`);

  // Script weight of the first page a phone downloads.
  const fresh = await browser.newContext(devices['Pixel 7']);
  const fp = await fresh.newPage();
  let jsBytes = 0;
  fp.on('response', async (r) => {
    if (r.request().resourceType() === 'script' && r.url().startsWith(BASE)) jsBytes += (await r.body().catch(() => Buffer.alloc(0))).length;
  });
  await fp.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  check('the sign-in page loads under 1.2 MB of script', jsBytes > 0 && jsBytes < 1.2 * 1024 * 1024, `${Math.round(jsBytes / 1024)} KB`);
  await fresh.close();

  // ---------------------------------------------------------------- service worker
  const ready = await s.evaluate(() =>
    Promise.race([navigator.serviceWorker.ready.then((r) => Boolean(r.active)), new Promise((r) => setTimeout(() => r(false), 15000))]),
  );
  check('the service worker is installed', ready);
  await s.goto(`${BASE}/student/bookings`, { waitUntil: 'networkidle' });
  const cached = await s.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) {
      const cache = await caches.open(k);
      for (const req of await cache.keys()) out.push(new URL(req.url).pathname);
    }
    return out;
  });
  const allowed = ['/offline', '/manifest.webmanifest'];
  const leaked = cached.filter((u) => !allowed.includes(u) && !u.startsWith('/icons/') && !u.startsWith('/_next/static/'));
  check('the offline cache holds no private page or data', cached.includes('/offline') && leaked.length === 0, leaked.slice(0, 5).join(', ') || `${cached.length} public files`);

  await s.context().setOffline(true);
  await s.goto(`${BASE}/student/progress`).catch(() => undefined);
  check('offline, pages show the offline screen', await seen(s, 'text=You are offline', 10000));
  await s.screenshot({ path: `${SHOTS}/p7-offline.png` });
  await s.context().setOffline(false);

  // The worker shows a pushed message as a phone notification. (The default
  // headless shell refuses notifications; full headless Chromium allows them.)
  const full = await chromium.launch({ channel: 'chromium' });
  const n = await login(full, 'p7student@nusa.test');
  await n.context().grantPermissions(['notifications'], { origin: BASE });
  await n.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  await n.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await n.context().newCDPSession(n);
  const regs = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations));
  await cdp.send('ServiceWorker.enable');
  await until(() => regs.some((r) => r.scopeURL.startsWith(BASE)), 10000);
  const reg = regs.find((r) => r.scopeURL.startsWith(BASE));
  if (reg) {
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin: BASE,
      registrationId: reg.registrationId,
      data: JSON.stringify({ title: 'E2E lesson reminder', body: 'Tomorrow 9:00', url: '/student/bookings', tag: 'e2e' }),
    });
  }
  const shown = await until(
    () => n.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).some((x) => x.title === 'E2E lesson reminder')),
    10000,
  );
  check('a pushed message appears as a notification', shown);
  const target = await n.evaluate(async () => {
    const list = await (await navigator.serviceWorker.ready).getNotifications();
    return list.find((x) => x.title === 'E2E lesson reminder')?.data?.url;
  });
  check('tapping it opens the page it is about', target === '/student/bookings', String(target));
  await n.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  check('Account offers to turn phone notifications on', (await seen(n, 'text=App & phone notifications')) && (await seen(n, '[data-testid=push-on]')));
  await n.locator('#app').screenshot({ path: `${SHOTS}/p7-account-app.png` });
  await full.close();

  // ---------------------------------------------------------------- Web Push through the server
  const save = (page, body, headers = {}) =>
    page.evaluate(
      async ([b, h]) => {
        const r = await fetch('/api/push/subscription', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
        return r.status;
      },
      [body, headers],
    );
  const mira = device('mira');
  check('a phone subscribes', (await save(s, mira.json)) === 200);
  check('plain-http push addresses are refused', (await save(s, { ...mira.json, endpoint: 'http://127.0.0.1:4646/x' })) === 400);
  const foreign = await s.request.post(`${BASE}/api/push/subscription`, {
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    data: mira.json,
  });
  check('other websites cannot subscribe a signed-in person', foreign.status() === 403);
  const anon = await fetch(`${BASE}/api/push/subscription`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(mira.json), redirect: 'manual' });
  check('signed-out visitors cannot subscribe', anon.status >= 300);
  const zara = device('gone');
  check('a parent subscribes', (await save(p, zara.json)) === 200);
  check('the coach registers an address on an unknown host', (await save(c, { ...device('x').json, endpoint: 'https://evil.example/collect' })) === 200);

  // The manager sends an announcement: it reaches Mira's phone, encrypted.
  await m.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
  check('Messages shows phone delivery set up', await seen(m, 'text=Phone notifications'));
  const send = async (title, audience) => {
    await m.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
    const form = m.locator('form:has(textarea[name=body])');
    await form.locator('input[name=title]').fill(title);
    await form.locator('textarea[name=body]').fill('Bring your own balls.');
    await form.locator('select[name=audience]').selectOption(audience);
    const done = m.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
    await form.locator('button[type=submit]').click();
    await done;
  };
  await send('Range closed Sunday', 'students');
  const got = await until(() => pushes.some((x) => x.url === '/push/mira'));
  const hit = pushes.find((x) => x.url === '/push/mira');
  check('the server delivers to the push service', got);
  if (hit) {
    check('signed with the academy VAPID key', (hit.headers.authorization || '').startsWith('vapid t=')
      && (hit.headers.authorization || '').includes(`k=${SERVER_ENV.NEXT_PUBLIC_VAPID_PUBLIC_KEY}`));
    check('encrypted end to end (aes128gcm) with a time limit', hit.headers['content-encoding'] === 'aes128gcm' && Number(hit.headers.ttl) > 0);
    let msg = null;
    try {
      msg = decrypt(mira, hit.body);
    } catch (e) {
      msg = { error: e.message };
    }
    check('only the phone can read it: title and link inside', msg && msg.title === 'Range closed Sunday' && msg.url.startsWith('/'), JSON.stringify(msg));
  }
  const miraProfile = psql("select id from profiles where email='p7student@nusa.test'");
  check('the push copy is marked sent',
    await until(() => psql(`select count(*) from notification_outbox o join notifications n on n.id=o.notification_id where n.recipient_id='${miraProfile}' and o.channel='push' and o.status='sent'`) === '1'));

  await send('Parents evening', 'parents');
  check('a device the push service says is gone is removed',
    await until(() => psql("select count(*) from push_subscriptions where endpoint like '%/push/gone'") === '0'));
  await send('Coaches meeting', 'coaches');
  check('addresses outside the browsers\' push services are never called, and removed',
    await until(() => psql("select count(*) from push_subscriptions where endpoint like 'https://evil.example%'") === '0')
      && !pushes.some((x) => x.url.includes('collect')));

  await m.goto(`${BASE}/manager/messages`, { waitUntil: 'networkidle' });
  const pushRow = (await m.locator('[data-testid=delivery-push]').textContent().catch(() => '')) || '';
  check('Messages counts phone deliveries', /Phone\s*1/.test(pushRow.replace(/\s+/g, ' ')), pushRow);

  // Turning it off from this phone removes the device.
  const off = await s.evaluate(async (endpoint) => {
    const r = await fetch('/api/push/subscription', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint }) });
    return r.status;
  }, mira.json.endpoint);
  check('a phone can turn notifications off', off === 200 && psql(`select count(*) from push_subscriptions where profile_id='${miraProfile}'`) === '0');

  // ---------------------------------------------------------------- resend invite
  await a.goto(`${BASE}/admin/users?q=p7newcoach`, { waitUntil: 'networkidle' });
  await a.locator('summary:has-text("p7newcoach@nusa.test")').click();
  const resend = a.locator('[data-testid=resend-invite]');
  check('an invited person can be sent a new invite', (await resend.count()) === 1);
  if (await resend.count()) {
    const done = a.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
    await resend.click();
    await done;
    check('the new invite goes out', await seen(a, 'text=A new invitation was sent'));
  }
  const mails = await until(async () => {
    const r = await (await fetch('http://127.0.0.1:54324/api/v1/search?query=to:p7newcoach@nusa.test')).json().catch(() => ({}));
    return (r.messages_count || 0) >= 2;
  }, 20000);
  check('two invitation emails were delivered', mails);
  await a.goto(`${BASE}/admin/users?q=p7mgr`, { waitUntil: 'networkidle' });
  await a.locator('summary:has-text("p7mgr@nusa.test")').click();
  check('accounts in use get no invite button', (await a.locator('[data-testid=resend-invite]').count()) === 0);
  const pwLink = a.locator('[data-testid=send-password-link]');
  check('accounts in use can be sent a password link', (await pwLink.count()) === 1);
  if (await pwLink.count()) {
    await pwLink.click();
    check('the password link goes out', await seen(a, 'text=link was sent to p7mgr@nusa.test'));
  }

  // Email links are used only when the person taps Continue: an email app
  // that opens the link first (link checking) does not use it up.
  const { data: gl, error: glErr } = await admin.auth.admin.generateLink({ type: 'recovery', email: 'p7newcoach@nusa.test' });
  if (glErr) throw glErr;
  const confirmUrl = `${BASE}/auth/confirm?token_hash=${gl.properties.hashed_token}&type=recovery`;
  const scan1 = await fetch(confirmUrl, { redirect: 'manual' });
  const scan2 = await fetch(confirmUrl, { redirect: 'manual' });
  check('opening an email link does not use it', scan1.status === 200 && scan2.status === 200
    && psql(`select last_sign_in_at is null from auth.users where email = 'p7newcoach@nusa.test'`) === 't');
  const nc = await browser.newContext(devices['Pixel 7']);
  const ncp = await nc.newPage();
  await ncp.goto(confirmUrl, { waitUntil: 'networkidle' });
  await ncp.locator('[data-testid=confirm-link]').click();
  await ncp.waitForURL(/\/reset-password/, { timeout: 30000 }).catch(() => {});
  check('tapping Continue signs in and asks for a password', /\/reset-password/.test(ncp.url()), ncp.url());
  const nc2 = await browser.newContext(devices['Pixel 7']);
  const ncp2 = await nc2.newPage();
  await ncp2.goto(confirmUrl, { waitUntil: 'networkidle' });
  await ncp2.locator('[data-testid=confirm-link]').click();
  await ncp2.waitForURL(/\/login/, { timeout: 30000 }).catch(() => {});
  check('a used link is refused', /error=link/.test(ncp2.url()) && (await seen(ncp2, 'text=Forgot password')), ncp2.url());
  await nc.close(); await nc2.close();
  await a.goto(`${BASE}/admin/users?q=p7newcoach`, { waitUntil: 'networkidle' });
  await a.locator('summary:has-text("p7newcoach@nusa.test")').click();
  check('after signing in once, a password link is offered instead', (await a.locator('[data-testid=send-password-link]').count()) === 1);

  // ---------------------------------------------------------------- PDPA erasure
  psql(`update students set status = 'archived' where id = '${leila}'`);
  await m.goto(`${BASE}/manager/students/${leila}`, { waitUntil: 'networkidle' });
  check('managers cannot erase data', (await m.locator('button:has-text("Erase data")').count()) === 0);
  await a.goto(`${BASE}/admin/students/${leila}`, { waitUntil: 'networkidle' });
  await a.click('button:has-text("Erase data")');
  const erased = a.waitForResponse((r) => r.request().method() === 'POST', { timeout: 60000 });
  await a.click('dialog[open] button:has-text("Erase for good")');
  await erased;
  await a.waitForLoadState('networkidle');
  await a.reload({ waitUntil: 'networkidle' });
  check('the student shows as erased', await seen(a, '[data-testid=erased]'));
  check('name and details are gone', psql(`select first_name || '|' || coalesce(medical_notes,'') || '|' || coalesce(profile_id::text,'') from students where id='${leila}'`) === 'Former student||');
  check('her login is deleted', psql("select count(*) from auth.users where email='p7leaver@nusa.test'") === '0');
  check('her video file is removed from storage', await until(async () => {
    const { data } = await admin.storage.from('swing-videos').list(leila);
    return Array.isArray(data) && !data.some((f) => f.name === path.basename(file));
  }));
  await a.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  check('Settings shows the data clean-up summary', await seen(a, '[data-testid=retention] >> text=Anonymised'));
  await a.screenshot({ path: `${SHOTS}/p7-settings.png` });

  // ---------------------------------------------------------------- daily job includes retention
  const cron = await fetch(`${BASE}/api/cron/daily`, { headers: { authorization: `Bearer ${CRON}` } });
  const body = await cron.json().catch(() => ({}));
  check('the daily job runs retention and file clean-up', cron.status === 200 && body.jobs && 'students_anonymised' in body.jobs && body.files && 'claimed' in body.files,
    JSON.stringify(body).slice(0, 160));

  // ---------------------------------------------------------------- permission blocks
  const sBlocked = await s.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  check('students cannot open settings', !s.url().includes('/admin/settings') || (sBlocked && sBlocked.status() >= 400));
  let refused = false;
  try {
    asUser('p7student@nusa.test', 'select public.retention_overview()');
  } catch {
    refused = true;
  }
  check('students cannot read the clean-up summary', refused);

  console.log(`\nperformance: ${JSON.stringify(Object.fromEntries(Object.entries(perf).map(([k, v]) => [k, { pages: v.pages.length, median_ms: v.median, slowest_ms: v.slowest }])))}`);
  await browser.close();
  pushServer.close();
  const failedChecks = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failedChecks.length}/${results.length} checks passed`);
  process.exit(failedChecks.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
