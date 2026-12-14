// Phase 1 end-to-end test. Needs: `npx supabase start` (fresh `supabase db reset`),
// the app running on http://localhost:3000 with .env.local pointing at local Supabase,
// SUPABASE_SECRET_KEY set, and Playwright installed. Run: node tests/e2e/phase1.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const BASE = 'http://localhost:3000';
const API = 'http://127.0.0.1:54321';
// Local `supabase start` secret key (printed by the CLI; local-only, not a real credential).
const SECRET = process.env.SUPABASE_SECRET_KEY;
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) => execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql}"`).toString().trim();
const results = [];
const check = (ok, name) => { results.push((ok ? 'PASS ' : 'FAIL ') + name); };

async function adminCreate(email, password, meta) {
  const r = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: meta }),
  });
  return r.json();
}
async function setPassword(email, password) {
  const id = psql(`select id from auth.users where email='${email}'`);
  await fetch(`${API}/auth/v1/admin/users/${id}`, {
    method: 'PUT', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, email_confirm: true }),
  });
}
async function login(page, email, password) {
  psql(`insert into guided_tours_seen (profile_id, tour) select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t where lower(p.email) = lower('${email}') on conflict do nothing`); // the guided tour has its own suite
  await page.goto(`${BASE}/login`);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await Promise.all([page.waitForURL(/\/(admin|manager|coach|student|parent)$/, { timeout: 20000 }), page.click('button[type=submit]')]);
  await page.waitForLoadState('networkidle');
  await page.waitForSelector('h1');
}

(async () => {
  const browser = await chromium.launch();
  const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  const mobile = { ...devices['iPhone 13'] };

  // --- Super admin bootstrap (dashboard-style user, no metadata) ---
  await adminCreate('owner@nusa.test', 'Owner-pass-123', {});
  check(psql(`select count(*) from public.user_roles ur join public.profiles p on p.id=ur.user_id where p.email='owner@nusa.test'`) === '0', 'dashboard-created user starts with no role');
  psql(`select app_private.bootstrap_super_admin('owner@nusa.test')`);
  psql(`update public.profiles set full_name='Nadia Owner' where email='owner@nusa.test'`);

  // --- Signed-out guard ---
  let ctx = await browser.newContext(desktop); let page = await ctx.newPage();
  await page.goto(`${BASE}/admin`);
  check(page.url().includes('/login?next=%2Fadmin'), 'signed-out user redirected to login');
  await page.goto(`${BASE}/`); await page.screenshot({ path: `${SHOTS}/01-landing-desktop.png` });
  await page.goto(`${BASE}/login`); await page.screenshot({ path: `${SHOTS}/02-login-desktop.png` });
  await ctx.close();

  // --- Student sign-up (mobile) ---
  ctx = await browser.newContext(mobile); page = await ctx.newPage();
  await page.goto(`${BASE}/signup`);
  await page.fill('#full_name', 'Sam Lee'); await page.fill('#email', 'sam@nusa.test'); await page.fill('#password', 'Student-pass-1');
  await page.click('button[type=submit]');
  await page.waitForTimeout(800);
  check(await page.getByText('privacy notice to create an account').isVisible() || await page.getByText('Please fix').isVisible(), 'signup without consent shows validation error');
  check(await page.inputValue('#full_name') === 'Sam Lee' && await page.inputValue('#email') === 'sam@nusa.test', 'typed values kept after a validation error');
  await page.screenshot({ path: `${SHOTS}/03-signup-errors-mobile.png`, fullPage: true });
  await page.fill('#password', 'Student-pass-1');
  await page.check('input[name=is_adult]'); await page.check('input[name=pdpa_consent]');
  await Promise.all([page.waitForURL(/\/student/, { timeout: 15000 }), page.click('button[type=submit]')]);
  await page.waitForLoadState('networkidle'); await page.waitForSelector('h1');
  check(page.url().endsWith('/student'), 'student sign-up lands in student portal');
  await page.screenshot({ path: `${SHOTS}/04-student-mobile.png`, fullPage: true });
  await page.goto(`${BASE}/admin`);
  check(page.url().endsWith('/student'), 'student cannot open /admin (bounced to own portal)');
  await page.goto(`${BASE}/account`);
  await page.fill('#phone', '+60 12-345 6789'); await page.click('text=Save profile');
  await page.waitForSelector('text=Profile saved.');
  check(psql(`select phone from public.profiles where email='sam@nusa.test'`) === '+60 12-345 6789', 'account page saves profile to database');
  await page.screenshot({ path: `${SHOTS}/05-account-mobile.png`, fullPage: true });
  await ctx.close();

  // --- Parent sign-up + junior (mobile) ---
  ctx = await browser.newContext(mobile); page = await ctx.newPage();
  await page.goto(`${BASE}/signup`);
  await page.click('text=Parent / Guardian');
  await page.fill('#full_name', 'Aisha Rahman'); await page.fill('#email', 'aisha@nusa.test'); await page.fill('#password', 'Parent-pass-1');
  await page.check('input[name=pdpa_consent]');
  await Promise.all([page.waitForURL(/\/parent$/, { timeout: 15000 }), page.click('button[type=submit]')]);
  await page.waitForLoadState('networkidle'); await page.waitForSelector('h1');
  await page.screenshot({ path: `${SHOTS}/06-parent-empty-mobile.png`, fullPage: true });
  await page.goto(`${BASE}/parent/register-junior`);
  await page.fill('#first_name', 'Danial'); await page.fill('#last_name', 'Rahman'); await page.fill('#date_of_birth', '2015-03-14');
  await page.click('button[type=submit]');
  await page.waitForSelector('text=Guardian consent is required');
  check(true, 'junior without guardian consent is refused');
  await page.check('input[name=guardian_consent]'); await page.check('input[name=video_consent]');
  await Promise.all([page.waitForURL(/\/parent\?added=1/, { timeout: 15000 }), page.click('button[type=submit]')]);
  await page.waitForSelector('text=Danial Rahman', { timeout: 10000 }).catch(() => {});
  check(await page.getByText('Danial Rahman').isVisible(), 'registered junior appears on parent dashboard');
  check(psql(`select count(*) from public.consent_records where consent_type in ('guardian_consent','video_recording')`) === '2', 'guardian + video consent recorded');
  await page.screenshot({ path: `${SHOTS}/07-parent-family-mobile.png`, fullPage: true });
  await ctx.close();

  // --- Super admin: invite coach + manager, permissions, audit (desktop) ---
  ctx = await browser.newContext(desktop); page = await ctx.newPage();
  await login(page, 'owner@nusa.test', 'Owner-pass-123');
  check(page.url().endsWith('/admin'), 'super admin lands in admin portal');
  await page.screenshot({ path: `${SHOTS}/08-admin-overview-desktop.png`, fullPage: true });
  await page.goto(`${BASE}/admin/users`);
  for (const [name, email, role] of [['Coach Hafiz', 'hafiz@nusa.test', 'coach'], ['Mei Ling Tan', 'meiling@nusa.test', 'manager']]) {
    if (!(await page.locator('#invite_email').isVisible())) await page.click('text=Invite user');
    await page.fill('#invite_name', name); await page.fill('#invite_email', email); await page.selectOption('#invite_role', role);
    await page.click('text=Send invitation');
    await page.waitForSelector(`text=Invitation sent to ${email}`, { timeout: 15000 });
  }
  check(psql(`select string_agg(r.key, ',' order by r.key) from public.user_roles ur join public.roles r on r.id=ur.role_id join public.profiles p on p.id=ur.user_id where p.email in ('hafiz@nusa.test','meiling@nusa.test')`) === 'coach,manager', 'invited coach and manager get their roles');
  await page.goto(`${BASE}/admin/users`);
  await page.locator('summary', { hasText: 'Coach Hafiz' }).click();
  await page.screenshot({ path: `${SHOTS}/09-admin-users-desktop.png`, fullPage: true });
  await page.goto(`${BASE}/admin/access`);
  const sw = page.getByRole('switch', { name: 'View financial reports for manager' });
  const before = await sw.getAttribute('aria-checked');
  await sw.click(); await page.waitForTimeout(1200);
  const granted = psql(`select count(*) from public.role_permissions rp join public.roles r on r.id=rp.role_id where r.key='manager' and rp.permission_key='finance.view'`);
  check((before === 'true' && granted === '0') || (before === 'false' && granted === '1'), 'permission switch saves to database');
  await sw.click(); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/10-admin-permissions-desktop.png` });
  await page.goto(`${BASE}/admin/audit`);
  check(await page.locator('tbody tr').count() > 3, 'audit log lists changes');
  await page.screenshot({ path: `${SHOTS}/11-admin-audit-desktop.png` });
  await ctx.close();

  // Admin on phone
  ctx = await browser.newContext(mobile); page = await ctx.newPage();
  await login(page, 'owner@nusa.test', 'Owner-pass-123');
  await page.screenshot({ path: `${SHOTS}/12-admin-overview-mobile.png`, fullPage: true });
  await ctx.close();

  // --- Coach & manager (invited → set password as they would via the email link) ---
  await setPassword('hafiz@nusa.test', 'Coach-pass-123');
  await setPassword('meiling@nusa.test', 'Manager-pass-1');
  psql(`insert into public.student_coaches (student_id, coach_id) select s.id, c.id from public.students s, public.coaches c join public.profiles p on p.id=c.profile_id where s.first_name='Sam' and p.email='hafiz@nusa.test'`);
  psql(`insert into public.coach_locations (coach_id, location_id) select c.id, l.id from public.coaches c, public.locations l where l.slug in ('shah-alam','kuala-lumpur')`);
  ctx = await browser.newContext(mobile); page = await ctx.newPage();
  await login(page, 'hafiz@nusa.test', 'Coach-pass-123');
  check(page.url().endsWith('/coach'), 'coach lands in coach portal');
  check(await page.getByText('Sam Lee').isVisible(), 'coach sees assigned student');
  check(!(await page.getByText('Danial').isVisible()), 'coach does not see unassigned junior');
  await page.screenshot({ path: `${SHOTS}/13-coach-mobile.png`, fullPage: true });
  await ctx.close();

  ctx = await browser.newContext(desktop); page = await ctx.newPage();
  await login(page, 'meiling@nusa.test', 'Manager-pass-1');
  check(page.url().endsWith('/manager'), 'manager lands in manager portal');
  await page.screenshot({ path: `${SHOTS}/14-manager-desktop.png`, fullPage: true });
  await page.goto(`${BASE}/admin/access`);
  check(!page.url().includes('/admin'), 'manager cannot open Super Admin permissions');
  await page.goto(`${BASE}/manager/users`);
  check(!(await page.getByText('Invite user').isVisible()), 'manager (view-only by default) has no invite button');
  await ctx.close();

  await browser.close();
  console.log(results.join('\n'));
  console.log(results.every((r) => r.startsWith('PASS')) ? 'E2E: ALL PASSED' : 'E2E: FAILURES');
})().catch((e) => { console.error(results.join('\n')); console.error(e); process.exit(1); });
