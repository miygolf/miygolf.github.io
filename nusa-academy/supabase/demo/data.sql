-- =============================================================================
-- DEMO PROJECT ONLY. Fills the demo academy with example people and a few
-- weeks of lessons, payments and coaching, dated around today, so whoever
-- tries the demo sees a working academy. Every name is made up.
-- Run by scripts/demo-reset.sh, after reset.sql.
-- The sign-in accounts below are listed on the demo's sign-in page
-- (src/lib/demo.ts): keep the two in step.
-- =============================================================================

do $$
begin
  if to_regclass('demo_admin.instance') is null then
    raise exception 'REFUSED: this database is not marked as the NUSA demo (supabase/demo/guard.sql). Nothing was changed.';
  end if;
  if exists (select 1 from auth.users) then
    raise exception 'REFUSED: run demo/reset.sql first; this database still has sign-in accounts.';
  end if;
end;
$$;

-- The catalogue: locations, programmes, packages and the drill library.
\ir ../seed.sql

-- ---------------------------------------------------------------- helpers
-- Kuala Lumpur date N days from today; the academy is closed on Mondays, so a
-- Monday moves to Tuesday.
create function pg_temp.day(d integer) returns date language sql as $$
  select case when extract(isodow from x) = 1 then x + 1 else x end
  from (select (now() at time zone 'Asia/Kuala_Lumpur')::date + d as x) s
$$;
create function pg_temp.at(d integer, hhmm text) returns timestamptz language sql as $$
  select (pg_temp.day(d) + hhmm::time) at time zone 'Asia/Kuala_Lumpur'
$$;

-- A confirmed sign-in account, as if the person had signed up and confirmed.
create function pg_temp.person(p_email text, p_name text, p_meta jsonb default '{}') returns uuid
language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
          extensions.crypt('NusaDemo2026', extensions.gen_salt('bf')), now() - interval '60 days',
          '{"provider":"email","providers":["email"]}',
          jsonb_build_object('full_name', p_name) || p_meta,
          now() - interval '60 days', now(), now() - interval '1 day', '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
          'email', now() - interval '1 day', now() - interval '60 days', now());
  return v_id;
end;
$$;

-- Act as a signed-in person for the app's own functions (their permissions apply).
create function pg_temp.act(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from public.profiles where email = p_email), 'role', 'authenticated')::text, false)
$$;

-- A one-to-one lesson straight in the database (demo only: past lessons skip
-- the booking rules). Returns the booking.
create function pg_temp.lesson(p_student uuid, p_coach uuid, p_location uuid, p_programme uuid, p_start timestamptz,
                               p_minutes integer, p_pkg uuid, p_price numeric) returns uuid
language plpgsql as $$
declare v_session uuid; v_booking uuid;
begin
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, status)
  values (p_coach, p_location, p_programme, p_start, p_start + make_interval(mins => p_minutes), 1, 'scheduled')
  returning id into v_session;
  insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
                               status, method, package_purchase_id, price_myr, created_at)
  values (v_session, p_student, p_coach, p_location, p_programme, p_start, p_start + make_interval(mins => p_minutes),
          'confirmed', 'automatic', p_pkg, p_price, least(now(), p_start - interval '5 days'))
  returning id into v_booking;
  return v_booking;
end;
$$;

-- A group class (one session, several students). Returns the session.
create function pg_temp.class(p_coach uuid, p_location uuid, p_programme uuid, p_start timestamptz, p_minutes integer)
returns uuid language sql as $$
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, status)
  values (p_coach, p_location, p_programme, p_start, p_start + make_interval(mins => p_minutes), 6, 'scheduled')
  returning id
$$;
create function pg_temp.join_class(p_session uuid, p_student uuid, p_pkg uuid, p_price numeric) returns uuid
language sql as $$
  insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
                               status, method, package_purchase_id, price_myr, created_at)
  select id, p_student, coach_id, location_id, programme_id, starts_at, ends_at, 'confirmed', 'automatic',
         p_pkg, p_price, least(now(), starts_at - interval '5 days')
  from public.lesson_sessions where id = p_session
  returning id
$$;

-- ---------------------------------------------------------------- the academy
do $$
declare
  -- catalogue (demo/seed.sql)
  range_  uuid := '5eed0000-0000-0000-0000-000000000001';
  hills   uuid := '5eed0000-0000-0000-0000-000000000002';
  studio  uuid := '5eed0000-0000-0000-0000-000000000003';
  private uuid := '5eed1000-0000-0000-0000-000000000001';
  junior  uuid := '5eed1000-0000-0000-0000-000000000003';
  adult   uuid := '5eed1000-0000-0000-0000-000000000004';
  perf    uuid := '5eed1000-0000-0000-0000-000000000005';
  p_single uuid := '5eed2000-0000-0000-0000-000000000001';
  p_five   uuid := '5eed2000-0000-0000-0000-000000000002';
  p_ten    uuid := '5eed2000-0000-0000-0000-000000000003';
  p_jr     uuid := '5eed2000-0000-0000-0000-000000000004';
  p_adult  uuid := '5eed2000-0000-0000-0000-000000000005';
  p_perf   uuid := '5eed2000-0000-0000-0000-000000000006';
  bank uuid; cash uuid;
  -- people
  u_admin uuid; u_mgr uuid; u_aiman uuid; u_bella uuid; u_hafiz uuid; u_sara uuid; u_nurul uuid;
  aiman uuid; bella uuid; hafiz uuid;
  sara uuid; danish uuid; aisyah uuid; kenji uuid; farah uuid; ravi uuid; aina uuid; marcus uuid;
  siti uuid; daniel uuid; hana uuid;
  -- packages bought
  k_sara uuid; k_kenji uuid; k_farah uuid; k_ravi uuid; k_aina uuid; k_marcus uuid; k_siti uuid;
  k_daniel uuid; k_hana uuid; k_aisyah uuid; k_danish uuid;
  b uuid; s uuid; d integer; v uuid; v2 uuid; i integer;
  sara_past uuid[] := '{}'; kenji_past uuid[] := '{}'; danish_past uuid;
  sale record;
begin
  -- ------------------------------------------------------------ accounts
  u_admin := pg_temp.person('admin@demo.nusagolf.com', 'Ain Zulkifli');
  u_mgr   := pg_temp.person('manager@demo.nusagolf.com', 'Mira Hassan');
  u_aiman := pg_temp.person('coach@demo.nusagolf.com', 'Aiman Rashid');
  u_bella := pg_temp.person('bella@demo.nusagolf.com', 'Bella Tan');
  u_hafiz := pg_temp.person('hafiz@demo.nusagolf.com', 'Hafiz Omar');
  u_sara  := pg_temp.person('student@demo.nusagolf.com', 'Sara Lim',
             '{"account_type":"student","is_adult":"true","pdpa_consent":"true","phone":"+60 12-555 0101"}');
  u_nurul := pg_temp.person('parent@demo.nusagolf.com', 'Nurul Huda',
             '{"account_type":"parent","pdpa_consent":"true","phone":"+60 13-555 0202"}');
  perform app_private.bootstrap_super_admin('admin@demo.nusagolf.com');

  perform pg_temp.act('admin@demo.nusagolf.com');
  set role authenticated;
  perform public.grant_role(u_mgr, 'manager');
  perform public.grant_role(u_aiman, 'coach');
  perform public.grant_role(u_bella, 'coach');
  perform public.grant_role(u_hafiz, 'coach');
  reset role;

  update public.profiles set status = 'active', last_seen_at = now() - interval '1 day',
         phone = coalesce(phone, '+60 12-555 0' || (100 + floor(random() * 800))::int)
   where id in (u_admin, u_mgr, u_aiman, u_bella, u_hafiz, u_sara, u_nurul);
  update public.system_settings set value = to_jsonb('NUSA Golf'::text) where key = 'academy.name';
  update public.payment_methods
     set instructions = 'Maybank 5123 4567 8901 · NUSA Golf Sdn Bhd. DuitNow: 012-345 6789. Use the golfer''s name as the reference.'
   where key = 'bank_transfer';
  select id into bank from public.payment_methods where key = 'bank_transfer';
  select id into cash from public.payment_methods where key = 'cash';

  -- ------------------------------------------------------------ coaches
  select id into aiman from public.coaches where profile_id = u_aiman;
  select id into bella from public.coaches where profile_id = u_bella;
  select id into hafiz from public.coaches where profile_id = u_hafiz;
  update public.coaches set title = 'Head Coach', default_lesson_minutes = 60, auto_booking_enabled = true,
         bio = 'PGA-qualified. Fifteen years coaching juniors to club champions.', specialties = array['Full swing', 'Course management']
   where id = aiman;
  -- Bella approves every booking request herself.
  update public.coaches set title = 'Junior Coach', default_lesson_minutes = 60, auto_booking_enabled = false,
         bio = 'Junior and beginner specialist. Makes the first lessons fun.', specialties = array['Juniors', 'Short game']
   where id = bella;
  update public.coaches set title = 'Coach', default_lesson_minutes = 60, auto_booking_enabled = true,
         bio = 'Simulator and data coach: launch monitor, ball flight and gapping.', specialties = array['Simulator', 'Putting']
   where id = hafiz;
  insert into public.coach_locations (coach_id, location_id, is_primary) values
    (aiman, range_, true), (aiman, hills, false), (bella, range_, true), (hafiz, studio, true);
  -- weekday 0 = Sunday; Monday closed
  insert into public.coach_availability (coach_id, location_id, weekday, start_time, end_time)
  select aiman, range_, w, time '08:00', time '18:00' from unnest(array[0, 2, 3, 4, 6]) w
  union all select aiman, hills, 5, '09:00', '17:00'
  union all select bella, range_, w, '14:00', '20:00' from unnest(array[2, 3, 4]) w
  union all select bella, range_, w, '09:00', '13:00' from unnest(array[0, 6]) w
  union all select hafiz, studio, w, '09:00', '17:00' from unnest(array[2, 3, 4, 5, 6]) w;
  insert into public.coach_pay_rules (coach_id, rule_type, amount_myr, percentage, description, priority, effective_from, approved_by, approved_at, is_active) values
    (aiman, 'per_lesson_fixed', 90, null, 'RM 90 per lesson taught', 10, current_date - 120, u_admin, now(), true),
    (bella, 'per_lesson_fixed', 70, null, 'RM 70 per lesson or class', 10, current_date - 120, u_admin, now(), true),
    (hafiz, 'percentage', null, 40, '40% of the lesson price', 10, current_date - 120, u_admin, now(), true);

  -- ------------------------------------------------------------ students
  select id into sara from public.students where profile_id = u_sara;
  update public.students set goals = 'Break 90 by June and hit more greens in regulation.', handicap = 24,
         experience_level = 'beginner', home_location_id = range_, date_of_birth = current_date - interval '31 years'
   where id = sara;

  perform pg_temp.act('parent@demo.nusagolf.com');
  set role authenticated;
  danish := public.register_junior('Danish', 'Hakimi', (current_date - interval '12 years')::date, 'mother', true, true, 'male');
  aisyah := public.register_junior('Aisyah', 'Hakimi', (current_date - interval '9 years')::date, 'mother', true, true, 'female');
  reset role;

  perform pg_temp.act('manager@demo.nusagolf.com');
  set role authenticated;
  kenji  := public.staff_create_student('Kenji', 'Wong', (current_date - interval '44 years')::date, 'male', 'intermediate', range_, 'kenji.wong@example.com', '+60 12-555 0303', 'May Wong', '+60 12-555 0304', 'paper_form', 'Kenji Wong', false);
  farah  := public.staff_create_student('Farah', 'Aziz', (current_date - interval '27 years')::date, 'female', 'beginner', studio, 'farah.aziz@example.com', '+60 12-555 0305', 'Aziz Rahman', '+60 12-555 0306', 'paper_form', 'Farah Aziz', false);
  ravi   := public.staff_create_student('Ravi', 'Kumar', (current_date - interval '19 years')::date, 'male', 'competitive', range_, 'ravi.kumar@example.com', '+60 12-555 0307', 'Kumar Pillai', '+60 12-555 0308', 'paper_form', 'Ravi Kumar', true);
  aina   := public.staff_create_student('Aina', 'Sofea', (current_date - interval '35 years')::date, 'female', 'new_to_golf', range_, 'aina.sofea@example.com', '+60 12-555 0309', 'Sofea Ali', '+60 12-555 0310', 'email', 'Aina Sofea', false);
  marcus := public.staff_create_student('Marcus', 'Lee', (current_date - interval '52 years')::date, 'male', 'intermediate', range_, 'marcus.lee@example.com', '+60 12-555 0311', 'Grace Lee', '+60 12-555 0312', 'verbal', 'Marcus Lee', false);
  siti   := public.staff_create_student('Siti', 'Hajar', (current_date - interval '29 years')::date, 'female', 'beginner', studio, 'siti.hajar@example.com', '+60 12-555 0313', 'Hajar Musa', '+60 12-555 0314', 'paper_form', 'Siti Hajar', false);
  daniel := public.staff_create_student('Daniel', 'Ong', (current_date - interval '38 years')::date, 'male', 'advanced', studio, 'daniel.ong@example.com', '+60 12-555 0315', 'Mei Ong', '+60 12-555 0316', 'email', 'Daniel Ong', false);
  hana   := public.staff_create_student('Hana', 'Yusof', (current_date - interval '41 years')::date, 'female', 'new_to_golf', range_, 'hana.yusof@example.com', '+60 12-555 0317', 'Yusof Kassim', '+60 12-555 0318', 'paper_form', 'Hana Yusof', false);
  perform public.assign_student_coach(sara, aiman, true);
  perform public.assign_student_coach(kenji, aiman, true);
  perform public.assign_student_coach(ravi, aiman, true);
  perform public.assign_student_coach(farah, hafiz, true);
  perform public.assign_student_coach(siti, hafiz, true);
  perform public.assign_student_coach(daniel, hafiz, true);
  perform public.assign_student_coach(marcus, bella, true);
  perform public.assign_student_coach(aina, bella, true);
  perform public.assign_student_coach(hana, bella, true);
  perform public.assign_student_coach(danish, bella, true);
  perform public.assign_student_coach(aisyah, bella, true);
  reset role;
  update public.students set created_at = now() - make_interval(days => 20 + floor(random() * 40)::int)
   where id in (kenji, farah, ravi, aina, marcus, siti, daniel, hana, danish, aisyah, sara);

  -- ------------------------------------------------------------ packages and payments
  -- Paid at the counter or by transfer, checked by the academy (dated back).
  perform pg_temp.act('admin@demo.nusagolf.com');
  for sale in
    select * from (values
      ('sara',   sara,   p_five,  1190::numeric, 21), ('kenji',  kenji,  p_ten,   2200, 50),
      ('farah',  farah,  p_five,  1190, 33),         ('ravi',   ravi,   p_perf,  4500, 45),
      ('aina',   aina,   p_adult, 720, 30),          ('marcus', marcus, p_single, 250, 10),
      ('siti',   siti,   p_five,  1190, 14),         ('daniel', daniel, p_ten,   2200, 3),
      ('hana',   hana,   p_adult, 720, 8),           ('aisyah', aisyah, p_jr,    1200, 30)
    ) t(who, student, pkg, amount, days_ago)
  loop
    set role authenticated;
    v := public.sell_package(sale.student, sale.pkg, null, true, null);
    v2 := public.submit_payment(v, null, case when sale.who in ('marcus', 'hana') then cash else bank end, sale.amount,
            case when sale.who in ('marcus', 'hana') then null else 'DuitNow ' || (8800000 + floor(random() * 99999))::int end,
            null, current_date - sale.days_ago, null, true);
    reset role;
    update public.package_purchases set created_at = now() - make_interval(days => sale.days_ago),
           starts_at = now() - make_interval(days => sale.days_ago),
           expires_at = now() - make_interval(days => sale.days_ago) + make_interval(days => (select validity_days from public.packages where id = sale.pkg))
     where id = v;
    update public.payments set created_at = now() - make_interval(days => sale.days_ago),
           verified_at = now() - make_interval(days => greatest(sale.days_ago - 1, 0))
     where id = v2;
    case sale.who
      when 'sara' then k_sara := v; when 'kenji' then k_kenji := v; when 'farah' then k_farah := v;
      when 'ravi' then k_ravi := v; when 'aina' then k_aina := v; when 'marcus' then k_marcus := v;
      when 'siti' then k_siti := v; when 'daniel' then k_daniel := v; when 'hana' then k_hana := v;
      else k_aisyah := v;
    end case;
  end loop;

  -- Nurul bought Danish's junior term in the app; Mira noted the transfer for checking.
  perform pg_temp.act('parent@demo.nusagolf.com');
  set role authenticated;
  k_danish := public.purchase_package(danish, p_jr, p_terms_version_id => (select id from public.terms_versions order by version desc limit 1));
  reset role;
  perform pg_temp.act('manager@demo.nusagolf.com');
  set role authenticated;
  perform public.submit_payment(k_danish, null, bank, 1200, 'Maybank 7731 2290', null, current_date - 1,
            'Nurul sent the transfer slip by WhatsApp. Check against the bank statement.', false);
  reset role;

  -- ------------------------------------------------------------ lessons
  -- Sara with Aiman: two attended, one this morning, one next week.
  sara_past := array[pg_temp.lesson(sara, aiman, range_, private, pg_temp.at(-14, '10:00'), 60, k_sara, 250),
                     pg_temp.lesson(sara, aiman, range_, private, pg_temp.at(-7, '10:00'), 60, k_sara, 250)];
  perform pg_temp.lesson(sara, aiman, range_, private, pg_temp.at(0, '09:00'), 60, k_sara, 250);
  perform pg_temp.lesson(sara, aiman, range_, private, pg_temp.at(4, '10:00'), 60, k_sara, 250);
  -- Kenji: weekly with Aiman for six weeks.
  foreach d in array array[-42, -35, -28, -21, -14, -7] loop
    kenji_past := kenji_past || pg_temp.lesson(kenji, aiman, range_, private, pg_temp.at(d, '08:00'), 60, k_kenji, 220);
  end loop;
  perform pg_temp.lesson(kenji, aiman, range_, private, pg_temp.at(7, '08:00'), 60, k_kenji, 220);
  -- Ravi: performance sessions.
  foreach d in array array[-37, -30, -23, -16, -9, -2, 5] loop
    perform pg_temp.lesson(ravi, aiman, range_, perf, pg_temp.at(d, '14:00'), 120, k_ravi, 375);
  end loop;
  -- Hafiz at the studio.
  foreach d in array array[-26, -19, -12, -5, 2] loop
    perform pg_temp.lesson(farah, hafiz, studio, private, pg_temp.at(d, '10:00'), 60, k_farah, 238);
  end loop;
  foreach d in array array[-11, -4, 3] loop
    perform pg_temp.lesson(siti, hafiz, studio, private, pg_temp.at(d, '15:00'), 60, k_siti, 238);
  end loop;
  perform pg_temp.lesson(daniel, hafiz, studio, private, pg_temp.at(-1, '11:30'), 60, k_daniel, 220);
  perform pg_temp.lesson(daniel, hafiz, studio, private, pg_temp.at(6, '11:30'), 60, k_daniel, 220);
  -- Bella: Marcus's single lesson, today's lesson, and two classes.
  perform pg_temp.lesson(marcus, bella, range_, private, pg_temp.at(-8, '16:00'), 60, k_marcus, 250);
  perform pg_temp.lesson(marcus, bella, range_, private, pg_temp.at(0, '16:00'), 60, null, 250);
  foreach d in array array[-27, -20, -13, -6, 1] loop
    s := pg_temp.class(bella, range_, adult, pg_temp.at(d, '18:00'), 90);
    perform pg_temp.join_class(s, aina, k_aina, 90);
    if d >= -6 then perform pg_temp.join_class(s, hana, k_hana, 90); end if;
  end loop;
  foreach d in array array[-27, -20, -13, -6, 1, 8] loop
    s := pg_temp.class(bella, range_, junior, pg_temp.at(d, '09:00'), 90);
    perform pg_temp.join_class(s, aisyah, k_aisyah, 100);
    if d >= -6 then
      b := pg_temp.join_class(s, danish, null, 120);
      if d = -6 then danish_past := b; end if;
    end if;
  end loop;

  -- Mark every lesson that has started as attended (Kenji missed one).
  perform pg_temp.act('admin@demo.nusagolf.com');
  for b in select id from public.bookings where status = 'confirmed' and ends_at < now() order by starts_at loop
    set role authenticated;
    perform public.mark_attendance(b, case when b = kenji_past[3] then 'absent'::public.attendance_status else 'present' end, null);
    reset role;
  end loop;
  -- Farah cancelled her next lesson in good time.
  select id into b from public.bookings where student_id = farah and starts_at > now() order by starts_at limit 1;
  set role authenticated;
  perform public.cancel_booking(b, 'Travelling for work that week.');
  reset role;

  -- Requests waiting for Bella (she approves each one).
  perform pg_temp.act('parent@demo.nusagolf.com');
  set role authenticated;
  -- Bella teaches Tuesday to Thursday afternoons: the first of those a week or more away.
  select x into d from generate_series(7, 13) x where extract(isodow from pg_temp.day(x)) in (2, 3, 4) order by x limit 1;
  perform public.book_lesson(danish, bella, range_, private, pg_temp.at(d, '15:00'), 'Can we work on bunker shots?', p_terms_version_id => (select id from public.terms_versions order by version desc limit 1));
  reset role;
  insert into public.bookings (student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method, price_myr, student_note, requested_by)
  values (marcus, bella, range_, private, pg_temp.at(3, '17:00'), pg_temp.at(3, '17:00') + interval '60 minutes',
          'requested', 'manual_request', 250, 'Putting lesson before the club medal, please.', u_mgr);

  -- ------------------------------------------------------------ coach pay: last month's statement, paid
  perform pg_temp.act('admin@demo.nusagolf.com');
  set role authenticated;
  for v in select unnest(array[aiman, bella, hafiz]) loop
    v2 := public.generate_coach_statement(v, (date_trunc('month', current_date) - interval '1 month')::date);
    if v = aiman then
      perform public.approve_coach_statement(v2);
      perform public.mark_statement_paid(v2, 'Paid by bank transfer.');
    end if;
  end loop;
  reset role;

  -- ------------------------------------------------------------ coaching records
  perform pg_temp.act('coach@demo.nusagolf.com');
  set role authenticated;
  perform public.set_student_stage(sara, 'understand');
  perform public.set_student_stage(kenji, 'strengthen');
  perform public.set_student_stage(ravi, 'achieve');
  perform public.save_coaching_note(null, sara, sara_past[2], 'understand', pg_temp.day(-7),
    'Consistent contact with mid irons.',
    'Grip has moved to neutral. Ball position drifts forward with the 7-iron.',
    'Keep the ball one ball-width inside the left heel for mid irons. Feel the hands ahead at impact.',
    'Gate putting 3x a week; 20 tempo swings with the metronome before each range session.',
    'Strike is more centred: 7 of 10 shots on the face centre, up from 4.', 4,
    'Tends to rush when tired: keep sessions short.', true, null);
  perform public.save_coaching_note(null, sara, sara_past[1], 'nurture', pg_temp.day(-14),
    'Baseline: goals, grip and set-up.', 'Strong grip, open stance.', 'Neutral grip drill with the alignment stick.',
    'Grip check in the mirror daily.', 'Good first session, keen to practise.', 3, null, true, null);
  perform public.save_assessment(null, sara, sara_past[1], 'nurture', 'initial', pg_temp.day(-14),
    '{"Grip": 2, "Set-up": 3, "Ball striking": 2, "Short game": 3, "Putting": 3}'::jsonb,
    'Good tempo and a keen eye for lines on the green.', 'Grip and ball position; contact is thin under pressure.',
    'Break 90 by June.', 'A solid base to build on. First focus: grip and contact.', 24, true, null);
  v := public.save_milestone(null, sara, 'nurture', 'Neutral grip without reminders', 'Holds a neutral grip for a full bucket.', pg_temp.day(-3));
  perform public.set_milestone_achieved(v, true);
  perform public.save_milestone(null, sara, 'understand', '7 of 10 mid irons on the green from 140 m', null, pg_temp.day(45));
  perform public.save_coaching_note(null, kenji, kenji_past[6], 'strengthen', pg_temp.day(-7),
    'Driver: start line and a repeatable fade.', 'Path 4° out-to-in, face open to path. Good speed.',
    'Tee lower, ball off the left heel, feel the trail elbow stay in front.', 'Alignment stick gate, 30 balls each range visit.',
    'Fairways hit in practice up from 5/14 to 9/14.', 4, null, true, null);
  perform public.save_assessment(null, kenji, kenji_past[1], 'strengthen', 'progress', pg_temp.day(-42),
    '{"Driving": 3, "Irons": 4, "Short game": 3, "Putting": 2, "Course management": 4}'::jsonb,
    'Solid iron play and smart course management.', 'Putting from 2–4 m; driver dispersion.',
    'Single figures this season.', 'Putting practice will save the most shots.', 12.4, true, null);
  v := (select id from public.drills where title = 'Gate putting' limit 1);
  v2 := public.assign_drill(v, sara, 'Three times a week. Start at 1 m, move back once you make 10 in a row.', 30, pg_temp.day(14), sara_past[2], null);
  perform public.assign_drill((select id from public.drills where title = 'Metronome tempo' limit 1), sara,
    '20 swings at 72 bpm before every range session.', 20, pg_temp.day(14), sara_past[2], null);
  perform public.assign_drill((select id from public.drills where title = 'Alignment stick gate' limit 1), kenji,
    '30 balls through the gate with the driver each range visit.', 30, pg_temp.day(10), kenji_past[6], null);
  reset role;

  perform pg_temp.act('student@demo.nusagolf.com');
  set role authenticated;
  perform public.log_practice(v2, pg_temp.day(-2), 30, 20, 70, 'Made 7 of 10 from 1.5 m.', false, 4);
  perform public.log_practice(v2, pg_temp.day(-5), 25, 15, 60, 'Harder on the fast green.', false, 3);
  reset role;

  perform pg_temp.act('bella@demo.nusagolf.com');
  set role authenticated;
  perform public.set_student_stage(danish, 'nurture');
  perform public.set_student_stage(aisyah, 'understand');
  perform public.save_coaching_note(null, danish, danish_past, 'nurture', pg_temp.day(-6),
    'Grip, stance and a full swing with a 7-iron.', 'Lovely rhythm. Grip slips in the left hand.',
    'Glove-logo check: see two knuckles on the left hand.', 'Ten slow swings a day holding the finish for three seconds.',
    'Great first class, very attentive.', 4, null, true, null);
  perform public.save_milestone(null, danish, 'nurture', 'Hold the finish for 3 seconds', 'Balanced finish on 8 of 10 swings.', pg_temp.day(21));
  perform public.assign_drill((select id from public.drills where title = 'Feet-together swings' limit 1), danish,
    'Ten slow swings a day. Hold the finish.', 10, pg_temp.day(10), danish_past, null);
  reset role;

  -- ------------------------------------------------------------ news for everyone
  perform pg_temp.act('admin@demo.nusagolf.com');
  set role authenticated;
  perform public.send_announcement('Range bays closed Saturday morning',
    'Bays 1–6 are closed 8–11 am this Saturday for maintenance. Lessons move to the simulator studio.', 'everyone', null, null, false);
  reset role;

  -- Nothing waits to be emailed: the demo sends no email or WhatsApp.
  delete from public.notification_outbox;
  delete from app_private.calendar_invite_queue;
  delete from app_private.student_invite_queue;
end;
$$;

select 'demo ready: ' || (select count(*) from public.profiles) || ' accounts, '
  || (select count(*) from public.students) || ' students, '
  || (select count(*) from public.bookings) || ' bookings, '
  || (select count(*) from public.payments) || ' payments' as result;
