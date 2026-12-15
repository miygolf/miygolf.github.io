// Demo data for the user-manual screenshots. LOCAL DEVELOPMENT DATABASE ONLY.
// Builds on the state left by tests/e2e/phase3.e2e.cjs (its people, coaches,
// availability and bookings) and adds packages, payments, past lessons with
// attendance, coaching notes, an assessment, milestones, drills, practice and
// an announcement, so every page in the manual has something real to show.
// Run: [BRAND=riise] node scripts/manual/demo.cjs   (after `npx supabase db reset` and phase3)
// With BRAND=riise the seed's places, programmes and journey stages take Riise's names.
const { execSync } = require("child_process");
const { randomUUID } = require("crypto");
const { chromium } = require("playwright");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const { BRAND } = require("./brands.cjs");
// The seed's stages (Nusa's names) as this academy names them.
const ST = BRAND.stageKeys;

const psql = (sql) =>
  execSync(
    "psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -qtA",
    {
      input: sql,
      env: { ...process.env, PGPASSWORD: "postgres" },
    },
  )
    .toString()
    .trim();
// Runs SQL as a signed-in person (their RLS and permissions apply). Returns the last line.
const asUser = (email, sql) =>
  psql(`begin;
    select set_config('request.jwt.claims', json_build_object('sub', (select id from profiles where email='${email}'), 'role','authenticated')::text, true);
    set local role authenticated;
    ${sql};
    commit;`)
    .split("\n")
    .filter((l) => l && !/^(BEGIN|COMMIT|SET)$/.test(l))
    .pop();

const OWNER = "p3owner@nusa.test";
const PARENT = "p3parent@nusa.test";
const STUDENT = "p3student@nusa.test";
const AIMAN = "p3coacha@nusa.test";
const RANGE = "5eed0000-0000-0000-0000-000000000001";
const PRIVATE = "5eed1000-0000-0000-0000-000000000001";
const JUNIOR = "5eed1000-0000-0000-0000-000000000003";

/** A bank-transfer slip picture, like the one a parent photographs. */
async function receiptImage() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 560 } });
  await page.setContent(`<body style="font:15px system-ui;margin:0;background:#f4f4f5;display:grid;place-items:center;height:100vh">
    <div style="background:#fff;border-radius:14px;padding:28px;width:320px;box-shadow:0 2px 10px #0001">
      <div style="color:#16a34a;font-weight:700;font-size:18px">Transfer successful</div>
      <div style="font-size:30px;font-weight:700;margin:14px 0">RM 1,200.00</div>
      <div style="color:#555;line-height:1.9">To: ${BRAND.name} Sdn Bhd<br>Account: 5123 4567 8901<br>Reference: Maybank 7731 2290<br>Recipient reference: Danish<br>Date: yesterday, 9:41 pm</div>
    </div></body>`);
  const png = await page.screenshot();
  await browser.close();
  return png;
}

(async () => {
  // ------------------------------------------------------------------ another academy: its settings, places and journey
  if (BRAND.id !== "nusa") {
    psql(
      fs.readFileSync(
        path.join(
          __dirname,
          "..",
          "..",
          "supabase",
          "brands",
          `${BRAND.id}.sql`,
        ),
        "utf8",
      ),
    );
    const swap = (col) => `replace(${col}, 'NUSA', '${BRAND.short}')`;
    const stage = (col) =>
      `case ${col}::text ${Object.entries(ST)
        .map(([a, b]) => `when '${a}' then '${b}'`)
        .join(" ")} else ${col}::text end::nusa_stage`;
    psql(`
    update locations set name = ${swap("name")};
    update programmes set name = ${swap("name")}, description = ${swap("description")}, nusa_focus = ${stage("nusa_focus")};
    update programmes set description = replace(description, 'Nurture stage', '${BRAND.stages[0]} stage');
    update drills set nusa_stage = ${stage("nusa_stage")};
    update students set nusa_stage = ${stage("nusa_stage")};
  `);
  }

  // ------------------------------------------------------------------ friendlier names
  psql(`
  update profiles set full_name = 'Ain Zulkifli' where email = '${OWNER}';
  update profiles set full_name = 'Mira Hassan' where email = 'p3mgr@nusa.test';
  update profiles set full_name = 'Aiman Rashid' where email = '${AIMAN}';
  update profiles set full_name = 'Bella Tan' where email = 'p3coachb@nusa.test';
  update profiles set full_name = 'Sara Lim' where email = '${STUDENT}';
  update coaches set display_name = 'Aiman Rashid', title = 'Head Coach' where display_name = 'Aiman Coach';
  update coaches set display_name = 'Bella Tan', title = 'Junior Coach' where display_name = 'Bella Coach';
  update students set last_name = 'Lim', goals = 'Break 90 by June and hit more greens in regulation.', handicap = 24
    where first_name = 'Sara';
  update system_settings set value = '"${BRAND.name}"' where key = 'academy.name';
  insert into guided_tours_seen (profile_id, tour)
    select p.id, t from profiles p, unnest(array['student','parent','coach','manager','admin']) t on conflict do nothing;
`);

  const id = (sql) => psql(sql).split("\n")[0];
  const sel = (sql) => psql(sql).split("\n")[0];

  /** A lesson straight in the database (demo only): today's and past lessons skip the booking rules. */
  function lesson({
    student,
    coach,
    programme,
    start,
    minutes = 60,
    status = "confirmed",
    pkg = null,
    price = 250,
  }) {
    if (status === "requested") {
      return sel(`insert into bookings (student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr, student_note)
      values ('${student}', '${coach}', '${RANGE}', '${programme}', ${start}, ${start} + interval '${minutes} minutes', 'requested', 'manual_request', ${price}, 'Can we work on bunker shots?')
      returning id`);
    }
    const sess =
      sel(`insert into lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, status)
    values ('${coach}', '${RANGE}', '${programme}', ${start}, ${start} + interval '${minutes} minutes', 1, 'scheduled') returning id`);
    return sel(`insert into bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, package_purchase_id, price_myr)
    select id, '${student}', coach_id, location_id, programme_id, starts_at, ends_at, '${status}', 'automatic', ${pkg ? `'${pkg}'` : "null"}, ${price}
    from lesson_sessions where id = '${sess}' returning id`);
  }
  // Kuala Lumpur time of day, N days from today.
  const at = (days, hhmm) =>
    `((current_date + ${days}) + time '${hhmm}') at time zone 'Asia/Kuala_Lumpur'`;
  const sara = id(`select id from students where first_name = 'Sara'`);
  const danish = id(`select id from students where first_name = 'Danish'`);
  const aiman = id(
    `select id from coaches where display_name = 'Aiman Rashid'`,
  );
  const bella = id(`select id from coaches where display_name = 'Bella Tan'`);

  // ------------------------------------------------------------------ packages
  // The development seed's catalogue.
  const pkg5 = id(`select id from packages where name = '5-Session Package'`);
  const pkgJr = id(
    `select id from packages where name = 'Junior Development Term'`,
  );
  psql(
    `update payment_methods set instructions = 'Maybank 5123 4567 8901 · ${BRAND.name} Sdn Bhd. DuitNow: 012-345 6789. Use your name as the reference.' where name like 'Bank transfer%'`,
  );
  const bank = id(
    `select id from payment_methods where name like 'Bank transfer%'`,
  );

  // Sara bought 5 lessons three weeks ago and paid by bank transfer (verified).
  const saraPkg = asUser(
    OWNER,
    `select public.sell_package('${sara}', '${pkg5}', null, true, 'Bought at the counter')`,
  );
  asUser(
    OWNER,
    `select public.submit_payment('${saraPkg}', null, '${bank}', 1190, 'DuitNow 88120417', null, current_date - 21, null, true)`,
  );
  psql(
    `update package_purchases set created_at = now() - interval '21 days' where id = '${saraPkg}'`,
  );

  // Nurul bought the junior package for Danish and sent a transfer: waiting for the academy to check it.
  const danPkg = asUser(
    PARENT,
    `select public.purchase_package('${danish}', '${pkgJr}', (select id from public.terms_versions order by version desc limit 1))`,
  );
  const receipt = await receiptImage();
  const receiptPath = `${danish}/${randomUUID()}.png`;
  const admin = createClient(
    "http://127.0.0.1:54321",
    process.env.SUPABASE_SECRET_KEY,
    { auth: { persistSession: false } },
  );
  const up = await admin.storage
    .from("payment-receipts")
    .upload(receiptPath, receipt, { contentType: "image/png" });
  if (up.error) throw up.error;
  asUser(
    PARENT,
    `select public.submit_payment('${danPkg}', null, '${bank}', 1200, 'Maybank 7731 2290', '${receiptPath}', current_date - 1, 'For Danish', false)`,
  );

  // ------------------------------------------------------------------ coach assignment and pay
  asUser(
    OWNER,
    `select public.assign_student_coach('${sara}', '${aiman}', true)`,
  );
  asUser(
    OWNER,
    `select public.assign_student_coach('${danish}', '${aiman}', true)`,
  );
  psql(`insert into coach_pay_rules (coach_id, rule_type, amount_myr, description, priority, effective_from, approved_at, is_active)
      values ('${aiman}', 'per_lesson_fixed', 90, 'RM 90 per lesson taught', 10, current_date - 90, now(), true)`);

  // ------------------------------------------------------------------ past lessons with Aiman, attended
  const past = [];
  for (const daysAgo of [14, 7]) {
    const b = lesson({
      student: sara,
      coach: aiman,
      programme: PRIVATE,
      start: at(-daysAgo, "10:00"),
      pkg: saraPkg,
    });
    past.push(b);
    asUser(AIMAN, `select public.mark_attendance('${b}', 'present', null)`);
  }
  const danPast = lesson({
    student: danish,
    coach: aiman,
    programme: JUNIOR,
    start: at(-6, "16:00"),
    minutes: 90,
    price: 120,
  });
  asUser(AIMAN, `select public.mark_attendance('${danPast}', 'present', null)`);

  // Today: one lesson this morning still to mark, one later; and a request waiting for Aiman.
  lesson({
    student: sara,
    coach: aiman,
    programme: PRIVATE,
    start: at(0, "09:00"),
    pkg: saraPkg,
  });
  lesson({
    student: danish,
    coach: aiman,
    programme: JUNIOR,
    start: at(0, "17:30"),
    minutes: 90,
    price: 120,
  });
  lesson({
    student: sara,
    coach: aiman,
    programme: PRIVATE,
    start: at(3, "10:00"),
    pkg: saraPkg,
  });
  lesson({
    student: danish,
    coach: aiman,
    programme: JUNIOR,
    start: at(5, "09:00"),
    minutes: 90,
    price: 120,
    status: "requested",
  });

  // ------------------------------------------------------------------ coaching record
  asUser(
    AIMAN,
    `select public.set_student_stage('${sara}', '${ST.understand}')`,
  );
  asUser(
    AIMAN,
    `select public.save_coaching_note(null, '${sara}', '${past[1]}', '${ST.understand}', current_date - 7,
  'Consistent contact with mid irons.',
  'Grip has moved to neutral. Ball position drifts forward with the 7-iron.',
  'Keep the ball one ball-width inside the left heel for mid irons. Feel the hands ahead at impact.',
  'Gate putting 3x a week; 20 tempo swings with the metronome before each range session.',
  'Strike is more centred: 7 of 10 shots on the face centre, up from 4.', 4,
  'Tends to rush when tired: keep sessions short.', true, null)`,
  );
  asUser(
    AIMAN,
    `select public.save_coaching_note(null, '${sara}', '${past[0]}', '${ST.nurture}', current_date - 14,
  'Baseline: goals, grip and set-up.', 'Strong grip, open stance.', 'Neutral grip drill with the alignment stick.',
  'Grip check in the mirror daily.', 'Good first session, keen to practise.', 3, null, true, null)`,
  );
  asUser(
    AIMAN,
    `select public.save_assessment(null, '${sara}', '${past[0]}', '${ST.nurture}', 'initial', current_date - 14,
  '{"Grip": 2, "Set-up": 3, "Ball striking": 2, "Short game": 3, "Putting": 3}'::jsonb,
  'Good tempo and a keen eye for lines on the green.', 'Grip and ball position; contact is thin under pressure.',
  'Break 90 by June.', 'A solid base to build on. First focus: grip and contact.', 24, true, null)`,
  );
  const m1 = asUser(
    AIMAN,
    `select public.save_milestone(null, '${sara}', '${ST.nurture}', 'Neutral grip without reminders', 'Holds a neutral grip for a full bucket.', current_date - 3)`,
  );
  asUser(AIMAN, `select public.set_milestone_achieved('${m1}', true)`);
  asUser(
    AIMAN,
    `select public.save_milestone(null, '${sara}', '${ST.understand}', '7 of 10 mid irons on the green from 140 m', null, current_date + 45)`,
  );

  asUser(
    AIMAN,
    `select public.save_coaching_note(null, '${danish}', '${danPast}', '${ST.nurture}', current_date - 6,
  'Grip, stance and a full swing with a 7-iron.', 'Lovely rhythm. Grip slips in the left hand.',
  'Glove-logo check: see two knuckles on the left hand.', 'Ten slow swings a day holding the finish for three seconds.',
  'Great first lesson, very attentive.', 4, null, true, null)`,
  );
  asUser(
    AIMAN,
    `select public.save_milestone(null, '${danish}', '${ST.nurture}', 'Hold the finish for 3 seconds', 'Balanced finish on 8 of 10 swings.', current_date + 21)`,
  );
  const feet = id(`select id from drills where title = 'Feet-together swings'`);
  asUser(
    AIMAN,
    `select public.assign_drill('${feet}', '${danish}', 'Ten slow swings a day. Hold the finish.', 10, current_date + 10, '${danPast}', null)`,
  );

  // ------------------------------------------------------------------ drills and practice
  const gate = id(`select id from drills where title = 'Gate putting'`);
  const tempo = id(`select id from drills where title = 'Metronome tempo'`);
  const a1 = asUser(
    AIMAN,
    `select public.assign_drill('${gate}', '${sara}', 'Three times a week. Start at 1 m, move back once you make 10 in a row.', 30, current_date + 14, '${past[1]}', null)`,
  );
  asUser(
    AIMAN,
    `select public.assign_drill('${tempo}', '${sara}', '20 swings at 72 bpm before every range session.', 20, current_date + 14, '${past[1]}', null)`,
  );
  asUser(
    STUDENT,
    `select public.log_practice('${a1}', current_date - 2, 30, 20, 70, 'Made 7 of 10 from 1.5 m.', false, 4)`,
  );
  asUser(
    STUDENT,
    `select public.log_practice('${a1}', current_date - 5, 25, 15, 60, 'Harder on the fast green.', false, 3)`,
  );

  // ------------------------------------------------------------------ an announcement for everyone
  asUser(
    OWNER,
    `select public.send_announcement('Range bays closed Saturday morning',
  'Bays 1–6 are closed 8–11 am this Saturday for maintenance. Lessons move to the simulator studio.', 'everyone', null, null, false)`,
  );

  // ------------------------------------------------------------------ tidy email addresses for the pictures
  for (const [from, to] of [
    [OWNER, "ain@example.com"],
    ["p3mgr@nusa.test", "mira@example.com"],
    [AIMAN, "aiman@example.com"],
    ["p3coachb@nusa.test", "bella@example.com"],
    [STUDENT, "sara.lim@example.com"],
    [PARENT, "nurul.huda@example.com"],
  ]) {
    psql(
      `update auth.users set email = '${to}' where email = '${from}'; update profiles set email = '${to}' where email = '${from}';`,
    );
  }

  console.log("demo data ready", { sara, danish, aiman, bella });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
