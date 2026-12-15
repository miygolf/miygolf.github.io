// Phase 5 end-to-end test: coaching records (NUSA stage, lesson notes with
// coach-only notes, assessments, milestones), the drill library, assigning
// drills, practice logs and reviews, video consent, resumable swing-video
// upload with signed playback, coach feedback, and permission blocks.
// Needs: local Supabase right after `npx supabase db reset` (development seed
// loaded), the app on http://localhost:3000 using local Supabase, the local
// SUPABASE_SECRET_KEY in the environment, Playwright and ffmpeg.
// Run: SUPABASE_SECRET_KEY=… node tests/e2e/phase5.e2e.cjs
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const BASE = 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const LOC = '5e2e0000-0000-0000-0000-000000000001';
const PRIVATE = '5eed1000-0000-0000-0000-000000000001'; // seed: Private Lesson
const SHOTS = process.env.SHOTS_DIR || require('os').tmpdir();
const psql = (sql) =>
  execSync(`PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, !!ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
/** Runs SQL as a signed-in user; returns the last line that is a plain value. */
const asUser = (email, sql) => {
  let out;
  try {
    out = execSync(
      `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -tA -v ON_ERROR_STOP=1 2>&1`,
      {
        input: `begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='${email}'), 'role','authenticated')::text, true);
    set local role authenticated;
    ${sql};
    commit;`,
      },
    ).toString();
  } catch (e) {
    return `ERROR ${(e.stdout || '').toString()}`;
  }
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l && !/^(BEGIN|COMMIT|SET)$/.test(l));
  return lines[lines.length - 1] ?? '';
};

async function setup() {
  const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const users = [
    ['p5owner@nusa.test', 'Ain Owner', { account_type: 'staff_invite' }],
    ['p5mgr@nusa.test', 'Mira Manager', { account_type: 'staff_invite' }],
    ['p5coach@nusa.test', 'Aiman Coach', { account_type: 'staff_invite' }],
    ['p5coach2@nusa.test', 'Badrul Coach', { account_type: 'staff_invite' }],
    ['p5student@nusa.test', 'Sara Student', { account_type: 'student', is_adult: 'true', pdpa_consent: 'true' }],
    ['p5parent@nusa.test', 'Nurul Huda', { account_type: 'parent', pdpa_consent: 'true' }],
  ];
  for (const [email, full_name, meta] of users) {
    const { error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name, ...meta } });
    if (error) throw error;
  }
  psql("select app_private.bootstrap_super_admin('p5owner@nusa.test')");
  asUser('p5owner@nusa.test', `
    select public.grant_role((select id from profiles where email='p5mgr@nusa.test'), 'manager');
    select public.grant_role((select id from profiles where email='p5coach@nusa.test'), 'coach');
    select public.grant_role((select id from profiles where email='p5coach2@nusa.test'), 'coach')`);
  asUser('p5parent@nusa.test', "select public.register_junior('Danish', 'Huda', (current_date - interval '11 years')::date, 'mother', true)");
  psql(`insert into locations (id, name, slug, address_line1, city, state) values ('${LOC}', 'E2E Range', 'e2e-range', '1 Jalan Ujian', 'Shah Alam', 'Selangor');
        insert into coach_locations (coach_id, location_id) select id, '${LOC}' from coaches where display_name = 'Aiman Coach';
        insert into programme_locations (programme_id, location_id) values ('${PRIVATE}', '${LOC}');
        insert into student_coaches (coach_id, student_id, is_primary)
          select c.id, s.id, true from coaches c, students s where c.display_name = 'Aiman Coach' and s.first_name in ('Sara', 'Danish');`);
}

/** A confirmed lesson yesterday at 10:00 Kuala Lumpur time. */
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
  await page.waitForTimeout(600);
  const box = form.locator('[role=alert], [role=status]');
  return (await box.count()) ? ((await box.first().textContent()) ?? '').trim() : '';
}

async function confirmDialog(page, scope, trigger, confirm) {
  await scope.locator(`button:has-text("${trigger}")`).first().click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor({ timeout: 10000 });
  const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE), { timeout: 60000 }).catch(() => null);
  await dialog.locator(`button[type=submit]:has-text("${confirm}")`).click();
  await answered;
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
}

const seen = (page, selector, timeout = 15000, state = 'visible') =>
  page.locator(selector).first().waitFor({ timeout, state }).then(() => true, () => false);
const openSection = async (page, text) => {
  const d = page.locator(`details:has(> summary:has-text("${text}"))`).first();
  if ((await d.getAttribute('open')) === null) await d.locator('> summary').click();
  return d;
};

(async () => {
  await setup();
  const coachId = psql("select id from coaches where display_name='Aiman Coach'");
  const sara = psql("select id from students where first_name='Sara'");
  const danish = psql("select id from students where first_name='Danish'");
  const saraProfile = psql(`select profile_id from students where id='${sara}'`);
  const lesson = pastLesson('Sara');
  // A small (but multi-chunk: > 6 MB) WEBM swing clip for the resumable upload.
  const clip = path.join(SHOTS, 'p5-swing.webm');
  execSync(`ffmpeg -y -loglevel error -f lavfi -i testsrc=size=1280x720:rate=30 -t 4 -vf noise=alls=80:allf=t -c:v libvpx -b:v 20M -minrate 20M -maxrate 20M -bufsize 20M ${clip}`);
  const clipBytes = require('fs').statSync(clip).size;
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- Coach: students, stage, lesson notes
  const c = await login(browser, 'p5coach@nusa.test');
  await c.goto(`${BASE}/coach/students`, { waitUntil: 'networkidle' });
  check('coach sees their students', (await seen(c, 'a:has-text("Sara Student")')) && (await seen(c, 'a:has-text("Danish Huda")')));
  await c.goto(`${BASE}/coach/students/${sara}`, { waitUntil: 'networkidle' });
  let form = c.locator('form:has(button:has-text("Set"))');
  await form.locator('select[name=stage]').selectOption('understand');
  let msg = await submitAndRead(c, form, 'Set');
  check('coach moves Sara to Understand', psql(`select nusa_stage from students where id='${sara}'`) === 'understand', msg);
  check('student notified about the new stage', psql(`select count(*) from notifications where recipient_id='${saraProfile}' and title like 'New stage%'`) === '1');

  // From the attendance register's "Lesson notes" link: the lesson is pre-selected.
  await c.goto(`${BASE}/coach/students/${sara}?tab=notes&booking=${lesson}`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(textarea[name=technical_feedback])').first();
  check('note form opens with the lesson selected', (await form.locator('select[name=booking_id]').inputValue()) === lesson);
  await form.locator('textarea[name=objectives]').fill('Set-up and alignment');
  await form.locator('textarea[name=technical_feedback]').fill('Grip is now neutral; keep the trail elbow tucked.');
  await form.locator('textarea[name=practice]').fill('20 slow swings with the alignment stick daily.');
  await form.locator('textarea[name=private_notes]').fill('Tends to rush when tired — keep sessions short.');
  await form.locator('select[name=progress_rating]').selectOption('4');
  await form.locator('input[name=publish]').check();
  msg = await submitAndRead(c, form, 'Save lesson notes');
  const note = psql(`select id || '|' || coalesce(booking_id::text,'') || '|' || (published_at is not null) || '|' || coalesce(progress_rating,0) from coaching_notes where student_id='${sara}'`).split('|');
  check('lesson notes saved and shared, linked to the lesson', note[1] === lesson && note[2] === 'true' && note[3] === '4', msg);
  check('coach-only note stored separately', psql(`select coach_notes from coaching_private_notes where coaching_note_id='${note[0]}'`).startsWith('Tends to rush'));
  check('student notified about lesson notes', psql(`select count(*) from notifications where recipient_id='${saraProfile}' and title like 'Lesson notes%'`) === '1');

  // A draft (not shared) — the family never sees it.
  await c.goto(`${BASE}/coach/students/${sara}?tab=notes`, { waitUntil: 'networkidle' });
  await openSection(c, 'Write lesson notes');
  form = c.locator('form:has(textarea[name=technical_feedback])').first();
  await form.locator('textarea[name=observations]').fill('Draft: working on tempo next time.');
  msg = await submitAndRead(c, form, 'Save lesson notes');
  check('draft note saved', /draft/i.test(msg) && psql(`select count(*) from coaching_notes where student_id='${sara}' and published_at is null`) === '1', msg);
  // Sharing an empty note is refused (database rule shown in the form).
  await openSection(c, 'Write lesson notes');
  form = c.locator('form:has(textarea[name=technical_feedback])').first();
  await form.locator('textarea[name=objectives]').fill('Only objectives');
  await form.locator('input[name=publish]').check();
  msg = await submitAndRead(c, form, 'Save lesson notes');
  check('sharing a note without feedback is refused', /feedback/i.test(msg), msg);

  // ---------------------------------------------------------------- Assessment
  await c.goto(`${BASE}/coach/students/${sara}?tab=assessments`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(select[name=score_value])').first();
  await form.locator('select[name=type]').selectOption('full_swing');
  const values = form.locator('select[name=score_value]');
  await values.nth(0).selectOption('7');
  await values.nth(1).selectOption('5');
  await form.locator('input[name=handicap]').fill('24.5');
  await form.locator('textarea[name=summary]').fill('Solid base; work on transition.');
  await form.locator('input[name=share]').check();
  msg = await submitAndRead(c, form, 'Save assessment');
  const scores = psql(`select scores::text || '|' || assessment_type || '|' || (shared_at is not null) from assessments where student_id='${sara}'`);
  check('assessment saved with scores and shared', scores.includes('"Grip": 7') && scores.includes('"Set-up": 5') && scores.includes('full_swing|t'), scores);
  check("student's handicap updated from the shared assessment", psql(`select handicap from students where id='${sara}'`) === '24.5');

  // ---------------------------------------------------------------- Milestones
  await c.goto(`${BASE}/coach/students/${sara}?tab=milestones`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(input[name=title])').first();
  await form.locator('input[name=title]').fill('Hit 7 of 10 greens from 100 m');
  msg = await submitAndRead(c, form, 'Add milestone');
  check('milestone added', psql(`select count(*) from student_milestones where student_id='${sara}'`) === '1', msg);
  await c.locator('button:has-text("Mark reached")').first().click();
  await c.waitForLoadState('networkidle');
  await c.waitForTimeout(1200);
  check('milestone marked reached', psql(`select (achieved_at is not null) from student_milestones where student_id='${sara}'`) === 't');
  await c.screenshot({ path: path.join(SHOTS, 'p5-coach-milestones.png'), fullPage: true });

  // ---------------------------------------------------------------- Drill library: coach's own drill, manager's library drill
  await c.goto(`${BASE}/coach/drills/new`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(input[name=title])');
  await form.locator('input[name=title]').fill('Coach gate putt');
  await form.locator('select[name=category]').selectOption('putting');
  await form.locator('textarea[name=description]').fill('Two tees a ball-width apart; roll 10 putts through.');
  await form.locator('input[name=video_url]').fill('http://not-secure.example');
  msg = await submitAndRead(c, form, 'Add drill');
  check('drill link must be https', /https/i.test(msg), msg);
  await form.locator('input[name=video_url]').fill('https://example.com/gate');
  await form.locator('button[type=submit]').click();
  await c.waitForURL(/\/coach\/drills\?created=1/, { timeout: 60000 });
  check("coach's own drill is not in the library", psql("select is_library from drills where title='Coach gate putt'") === 'f');

  const m = await login(browser, 'p5mgr@nusa.test');
  await m.goto(`${BASE}/manager/drills/new`, { waitUntil: 'networkidle' });
  form = m.locator('form:has(input[name=title])');
  await form.locator('input[name=title]').fill('Tempo 3-to-1');
  await form.locator('select[name=category]').selectOption('tempo');
  await form.locator('textarea[name=description]').fill('Count 1-2-3 back, 1 through.');
  await form.locator('input[name=repetitions]').fill('30');
  await form.locator('button[type=submit]').click();
  await m.waitForURL(/\/manager\/drills\?created=1/, { timeout: 60000 });
  const tempo = psql("select id || '|' || is_library from drills where title='Tempo 3-to-1'").split('|');
  check('manager adds a library drill', tempo[1] === 'true');

  // ---------------------------------------------------------------- Assign + practise + review
  await c.goto(`${BASE}/coach/students/${sara}?tab=drills`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(select[name=drill_id])');
  await form.locator('select[name=drill_id]').selectOption(tempo[0]);
  await form.locator('textarea[name=instructions]').fill('Before every range session.');
  await form.locator('input[name=target_repetitions]').fill('60');
  msg = await submitAndRead(c, form, 'Assign drill');
  const sd = psql(`select id || '|' || status from student_drills where student_id='${sara}'`).split('|');
  check('drill assigned', sd[1] === 'assigned', msg);
  check('student notified about the drill', psql(`select count(*) from notifications where recipient_id='${saraProfile}' and type='drill_assigned'`) === '1');
  await openSection(c, 'Assign a drill');
  form = c.locator('form:has(select[name=drill_id])');
  await form.locator('select[name=drill_id]').selectOption(tempo[0]);
  msg = await submitAndRead(c, form, 'Assign drill');
  check('the same open drill cannot be assigned twice', /already assigned/i.test(msg), msg);

  const s = await login(browser, 'p5student@nusa.test', { mobile: true });
  await s.goto(`${BASE}/student/practice`, { waitUntil: 'networkidle' });
  check('student sees the drill to practise', await seen(s, 'text=Tempo 3-to-1'));
  form = s.locator('form:has(input[name=practised_on])').first();
  await form.locator('input[name=repetitions]').fill('30');
  await form.locator('input[name=duration_minutes]').fill('15');
  await form.locator('input[name=success_rate]').fill('70');
  msg = await submitAndRead(s, form, 'Log practice');
  check('practice logged, drill in progress', psql(`select status from student_drills where id='${sd[0]}'`) === 'in_progress' && psql(`select count(*) from practice_logs where student_drill_id='${sd[0]}'`) === '1', msg);
  await openSection(s, 'Log practice');
  form = s.locator('form:has(input[name=practised_on])').first();
  await form.locator('input[name=repetitions]').fill('30');
  await form.locator('input[name=mark_complete]').check();
  await form.locator('select[name=rating]').selectOption('5');
  await form.locator('textarea[name=feedback]').fill('Felt smoother by the end.');
  msg = await submitAndRead(s, form, 'Log practice');
  check('student marks the drill done', psql(`select status || '|' || student_rating from student_drills where id='${sd[0]}'`) === 'completed|5', msg);
  check('coach notified the drill is done', psql(`select count(*) from notifications where recipient_id=(select profile_id from coaches where id='${coachId}') and title like 'Drill done%'`) === '1');
  await s.screenshot({ path: path.join(SHOTS, 'p5-student-practice.png'), fullPage: true });

  await c.goto(`${BASE}/coach/students/${sara}?tab=drills`, { waitUntil: 'networkidle' });
  form = c.locator('form:has(textarea[name=review])');
  await form.locator('textarea[name=review]').fill('Great work — tempo is much steadier.');
  msg = await submitAndRead(c, form, 'Send review');
  check('coach reviews the drill', psql(`select status from student_drills where id='${sd[0]}'`) === 'reviewed', msg);

  // ---------------------------------------------------------------- Student: progress (shared only)
  await s.goto(`${BASE}/student/progress?tab=notes`, { waitUntil: 'networkidle' });
  const body = await s.locator('main').innerText();
  check('student reads the shared lesson notes', body.includes('Grip is now neutral'));
  check('student never sees coach-only notes or drafts', !body.includes('Tends to rush') && !body.includes('Draft: working on tempo'));
  check('database hides drafts and private notes from the student',
    asUser('p5student@nusa.test', `select count(*) from coaching_notes where student_id='${sara}'`) === '1' &&
    asUser('p5student@nusa.test', 'select count(*) from coaching_private_notes') === '0');
  await s.goto(`${BASE}/student/progress?tab=assessments`, { waitUntil: 'networkidle' });
  check('student sees the shared assessment', await seen(s, 'text=Solid base; work on transition.'));
  await s.goto(`${BASE}/student/progress`, { waitUntil: 'networkidle' });
  check('journey shows the milestone reached', await seen(s, 'text=1 of 1 reached'));
  await s.goto(`${BASE}/student`, { waitUntil: 'networkidle' });
  check('student home journey uses the stage the coach set', (await s.locator('ol li').nth(1).locator('div').first().getAttribute('class')).includes('bg-accent'));

  // ---------------------------------------------------------------- Video consent + resumable upload + signed playback
  await c.goto(`${BASE}/coach/students/${sara}?tab=videos`, { waitUntil: 'networkidle' });
  check('coach sees that video consent is missing', await seen(c, 'text=Video consent needed'));
  check('coach cannot start an upload without consent',
    /VIDEO_CONSENT_REQUIRED|consent/i.test(asUser('p5coach@nusa.test', `select public.start_video_upload('${sara}', 'video/webm', 1000, null, null, null, null)`)));

  await s.goto(`${BASE}/student/progress?tab=videos`, { waitUntil: 'networkidle' });
  form = s.locator('form:has(input[name=agree])');
  await form.locator('input[name=agree]').check();
  msg = await submitAndRead(s, form, 'Give consent');
  check('student gives video consent in the app', psql(`select count(*) from consent_records where student_id='${sara}' and consent_type='video_recording'`) === '1', msg);

  await s.goto(`${BASE}/student/progress?tab=videos`, { waitUntil: 'networkidle' });
  await s.setInputFiles('input[type=file]', clip);
  await s.locator('input[name=title]').waitFor({ timeout: 15000 });
  await s.locator('input[name=title]').fill('Driver face on');
  await s.locator('select[name=camera_angle]').selectOption('face_on');
  await s.locator('input[name=club]').fill('Driver');
  const tusCalls = [];
  s.on('request', (r) => r.url().includes('/storage/v1/upload/resumable') && tusCalls.push(r.method()));
  await s.locator('button:has-text("Upload video")').click();
  check('upload finishes', await seen(s, 'text=Video uploaded.', 120000));
  const vid = psql(`select id || '|' || status || '|' || storage_path || '|' || coalesce(duration_seconds::text,'') || '|' || size_bytes || '|' || is_shared from swing_videos where student_id='${sara}'`).split('|');
  check('video record ready, shared, with duration and size', vid[1] === 'ready' && vid[5] === 'true' && Number(vid[3]) > 3 && Number(vid[4]) === clipBytes, vid.join('|'));
  check('file stored in the private bucket under the student', vid[2].startsWith(`${sara}/`) && psql(`select count(*) from storage.objects where bucket_id='swing-videos' and name='${vid[2]}'`) === '1');
  check('upload used the resumable protocol in chunks', tusCalls.includes('POST') && tusCalls.filter((x) => x === 'PATCH').length >= 1, tusCalls.join(','));
  check('coach notified about the new video', psql(`select count(*) from notifications where recipient_id=(select profile_id from coaches where id='${coachId}') and data->>'video_id'='${vid[0]}'`) === '1');

  await s.reload({ waitUntil: 'networkidle' });
  await s.locator('button[aria-label="Play video"]').first().click();
  check('player gets a short-lived signed link', await seen(s, 'video source[src*="token="]', 15000, 'attached'));
  const src = await s.locator('video source').first().getAttribute('src');
  const signedStatus = await s.evaluate(async (u) => (await fetch(u, { headers: { Range: 'bytes=0-99' } })).status, src);
  check('signed link plays the video', signedStatus === 200 || signedStatus === 206, String(signedStatus));
  const rawStatus = await s.evaluate(
    async (p) => (await fetch(`http://127.0.0.1:54321/storage/v1/object/public/swing-videos/${p}`)).status,
    vid[2],
  );
  check('video is not reachable without a signed link', rawStatus >= 400, String(rawStatus));
  await s.screenshot({ path: path.join(SHOTS, 'p5-student-videos.png'), fullPage: true });

  // Coach: feedback on the family's video, then a coach-only video
  await c.goto(`${BASE}/coach/students/${sara}?tab=videos`, { waitUntil: 'networkidle' });
  await openSection(c, 'Give feedback');
  form = c.locator('form:has(textarea[name=feedback])').first();
  await form.locator('textarea[name=feedback]').fill('Nice width at the top; hold the finish.');
  msg = await submitAndRead(c, form, 'Save feedback');
  check('coach saves video feedback', psql(`select coach_feedback from swing_videos where id='${vid[0]}'`).startsWith('Nice width'), msg);
  check('family notified about video feedback', psql(`select count(*) from notifications where recipient_id='${saraProfile}' and title like 'Coach feedback%'`) === '1');

  await openSection(c, 'Upload a swing video');
  const up = c.locator('form:has(input[type=file])');
  await up.locator('input[type=file]').setInputFiles(clip);
  await up.locator('input[name=shared]').waitFor({ timeout: 15000 });
  await up.locator('input[name=title]').fill('Coach analysis clip');
  await up.locator('input[name=shared]').uncheck();
  await up.locator('button:has-text("Upload video")').click();
  check('coach upload finishes', await seen(c, 'text=Video uploaded.', 120000));
  check('coach-only video hidden from the student',
    psql(`select count(*) from swing_videos where student_id='${sara}' and status='ready'`) === '2' &&
    asUser('p5student@nusa.test', `select count(*) from swing_videos where student_id='${sara}'`) === '1');
  const coachClip = psql(`select storage_path from swing_videos where title='Coach analysis clip'`);
  const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || psql("select 'none'");
  const studentApi = createClient('http://127.0.0.1:54321', PUB, { auth: { persistSession: false } });
  await studentApi.auth.signInWithPassword({ email: 'p5student@nusa.test', password: PASS });
  const sign = await studentApi.storage.from('swing-videos').createSignedUrl(coachClip, 60);
  check('storage refuses to sign a coach-only video for the student', !!sign.error || !sign.data?.signedUrl, sign.error?.message);
  const sneak = await studentApi.storage.from('swing-videos').upload(`${sara}/sneaky.webm`, Buffer.from('x'), { contentType: 'video/webm' });
  check('storage refuses an upload without an upload ticket', !!sneak.error, sneak.error?.message);
  await c.screenshot({ path: path.join(SHOTS, 'p5-coach-videos.png'), fullPage: true });

  // ---------------------------------------------------------------- Permission blocks
  const c2 = await login(browser, 'p5coach2@nusa.test');
  const other = await c2.goto(`${BASE}/coach/students/${sara}`, { waitUntil: 'networkidle' });
  check("another coach cannot open Sara's record", other.status() === 404 || (await seen(c2, 'text=off the fairway', 5000)));
  check('another coach cannot write notes for Sara',
    /ERROR/.test(asUser('p5coach2@nusa.test', `select public.save_coaching_note(null, '${sara}', null, 'nurture', current_date, null, null, 'x', null, null, null, null, false)`)));

  await m.goto(`${BASE}/manager/students/${sara}/coaching`, { waitUntil: 'networkidle' });
  check('manager can view the coaching record', await seen(m, 'text=Grip is now neutral'));
  check('manager sees no edit forms (view only by default)', (await m.locator('form:has(textarea[name=technical_feedback])').count()) === 0 && (await seen(m, 'text=You can view this record')));
  check('manager cannot see coach-only notes', !(await m.locator('main').innerText()).includes('Tends to rush'));
  check('manager cannot write coaching records',
    /ERROR/.test(asUser('p5mgr@nusa.test', `select public.save_coaching_note(null, '${sara}', null, 'nurture', current_date, null, null, 'x', null, null, null, null, false, '${coachId}')`)));
  check('direct table writes are refused',
    /permission denied/i.test(asUser('p5coach@nusa.test', `insert into coaching_notes (student_id, coach_id, stage) values ('${sara}', '${coachId}', 'nurture')`)));

  const p = await login(browser, 'p5parent@nusa.test', { mobile: true });
  await p.goto(`${BASE}/parent/progress?student=${sara}&tab=notes`, { waitUntil: 'networkidle' });
  check("a parent never sees another family's records", !(await p.locator('main').innerText()).includes('Grip is now neutral'));
  await p.goto(`${BASE}/parent/progress?tab=videos`, { waitUntil: 'networkidle' });
  form = p.locator('form:has(input[name=agree])');
  await form.locator('input[name=agree]').check();
  msg = await submitAndRead(p, form, 'Give consent');
  check("parent gives video consent for their junior", psql(`select count(*) from consent_records where student_id='${danish}' and consent_type='video_recording'`) === '1', msg);
  const st = await login(browser, 'p5student@nusa.test');
  await st.goto(`${BASE}/coach/students`, { waitUntil: 'networkidle' });
  check('student cannot open the coach portal', !st.url().includes('/coach/students'));

  // ---------------------------------------------------------------- Student deletes their own video (file first, then the record)
  await s.goto(`${BASE}/student/progress?tab=videos`, { waitUntil: 'networkidle' });
  await confirmDialog(s, s.locator('main'), 'Delete', 'Delete video');
  await s.waitForTimeout(1500);
  check('student deletes their video (file and record)',
    psql(`select count(*) from swing_videos where id='${vid[0]}'`) === '0' && psql(`select count(*) from storage.objects where name='${vid[2]}'`) === '0');
  check('audit log records coaching changes', Number(psql("select count(*) from audit_logs where table_name in ('coaching_notes','assessments','student_drills','swing_videos')")) >= 4);

  await browser.close();
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
