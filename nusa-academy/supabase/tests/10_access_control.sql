-- =============================================================================
-- Database test-suite: sign-up, roles, permissions, RLS isolation, double
-- booking protection, payments and audit. Runs as part of run_local.sh.
-- Every failure raises SQLSTATE 'TF001' with a message that says what broke.
-- =============================================================================
\set ON_ERROR_STOP 1

create schema tests;
grant usage on schema tests to authenticated, anon, service_role;

create function tests.assert(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception using errcode = 'TF001', message = 'TEST FAILED: ' || p_msg;
  end if;
end $$;

create function tests.login(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- -----------------------------------------------------------------------------
-- 1. Sign-up trigger
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000001', 'admin@nusa.test',   '{"account_type":"staff_invite","full_name":"Ada Admin"}'),
  ('a0000000-0000-0000-0000-000000000002', 'manager@nusa.test', '{"account_type":"staff_invite","full_name":"Mia Manager"}'),
  ('a0000000-0000-0000-0000-000000000003', 'coacha@nusa.test',  '{"account_type":"staff_invite","full_name":"Coach Aiman"}'),
  ('a0000000-0000-0000-0000-000000000004', 'coachb@nusa.test',  '{"account_type":"staff_invite","full_name":"Coach Bella"}'),
  ('a0000000-0000-0000-0000-000000000005', 'stua@nusa.test',    '{"account_type":"student","full_name":"Sam Adult","is_adult":"true","pdpa_consent":"true"}'),
  ('a0000000-0000-0000-0000-000000000006', 'stub@nusa.test',    '{"account_type":"student","full_name":"Siti Other","is_adult":"true","pdpa_consent":"true"}'),
  ('a0000000-0000-0000-0000-000000000007', 'parp@nusa.test',    '{"account_type":"parent","full_name":"Pat Parent","pdpa_consent":"true","phone":"not a phone"}'),
  ('a0000000-0000-0000-0000-000000000008', 'parq@nusa.test',    '{"account_type":"parent","full_name":"Quinn Parent","pdpa_consent":"true"}'),
  ('a0000000-0000-0000-0000-000000000009', 'evil@nusa.test',    '{"account_type":"super_admin","full_name":"Eve Escalate"}');

do $$
begin
  perform tests.assert((select count(*) from public.profiles) = 9, 'a profile is created for every new auth user');
  perform tests.assert((select count(*) from public.students where profile_id in
    ('a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000006')) = 2, 'student sign-up creates a student record');
  perform tests.assert((select count(*) from public.parents) = 2, 'parent sign-up creates a parent record');
  perform tests.assert((select phone from public.profiles where id = 'a0000000-0000-0000-0000-000000000007') is null, 'an invalid phone is dropped instead of failing sign-up');
  perform tests.assert(not exists (select 1 from public.user_roles where user_id = 'a0000000-0000-0000-0000-000000000009'),
    'sign-up metadata cannot grant super_admin (privilege escalation)');
  perform tests.assert((select status from public.profiles where id = 'a0000000-0000-0000-0000-000000000009') = 'invited', 'unknown account types get no role');
  perform tests.assert((select count(*) from public.consent_records where consent_type = 'pdpa_processing') = 4, 'PDPA consent recorded at sign-up');
end $$;

do $$
begin
  begin
    insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'kid@nusa.test', '{"account_type":"student","full_name":"Kid"}');
    perform tests.assert(false, 'a student without 18+ confirmation must be refused');
  exception when sqlstate 'P0001' then null;
  end;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Bootstrap + role management
-- -----------------------------------------------------------------------------
select app_private.bootstrap_super_admin('admin@nusa.test');
do $$
begin
  begin
    perform app_private.bootstrap_super_admin('manager@nusa.test');
    perform tests.assert(false, 'bootstrap must refuse once a super admin exists');
  exception when sqlstate 'P0001' then null;
  end;
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select public.grant_role('a0000000-0000-0000-0000-000000000002', 'manager');
select public.grant_role('a0000000-0000-0000-0000-000000000003', 'coach');
select public.grant_role('a0000000-0000-0000-0000-000000000004', 'coach');
do $$
begin
  perform tests.assert((select status from public.profiles where id = 'a0000000-0000-0000-0000-000000000003') = 'active', 'granting a role activates an invited account');
  perform tests.assert((select count(*) from public.coaches) = 2, 'granting coach creates coach records');
  perform tests.assert((public.get_my_access() -> 'roles') ? 'super_admin', 'get_my_access returns super_admin');
  perform tests.assert(jsonb_array_length(public.get_my_access() -> 'permissions') = (select count(*) from public.permissions)::int,
    'super admin holds every permission');
  begin
    perform public.revoke_role('a0000000-0000-0000-0000-000000000001', 'super_admin');
    perform tests.assert(false, 'the last super admin cannot be removed');
  exception when sqlstate 'P0001' then null;
  end;
end $$;
commit;

-- Manager may not grant roles (no users.manage by default) and may not edit permissions.
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
begin
  begin
    perform public.grant_role('a0000000-0000-0000-0000-000000000009', 'manager');
    perform tests.assert(false, 'manager must not grant roles');
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_role_permission('manager', 'users.manage', true);
    perform tests.assert(false, 'manager must not change role permissions');
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.user_roles (user_id, role_id)
    select 'a0000000-0000-0000-0000-000000000002', id from public.roles where key = 'super_admin';
    perform tests.assert(false, 'direct insert into user_roles must be refused');
  exception when insufficient_privilege then null;
  end;
  perform tests.assert((public.get_my_access() -> 'permissions') ? 'students.view', 'manager has default students.view');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 3. Reference data as staff: location, programme, coach assignments
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager
set local role authenticated;
insert into public.locations (id, name, slug, address_line1, city, state, max_concurrent_sessions)
values ('b0000000-0000-0000-0000-000000000001', 'NUSA Main Range', 'main-range', '1 Jalan Golf', 'Shah Alam', 'Selangor', 2),
       ('b0000000-0000-0000-0000-000000000002', 'NUSA Hills', 'hills', '2 Jalan Bukit', 'Kuala Lumpur', 'WP Kuala Lumpur', null);
insert into public.location_facilities (id, location_id, name, facility_type, is_bookable)
values ('b1000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Simulator Bay 1', 'simulator', true);
insert into public.coach_locations (coach_id, location_id)
select id, 'b0000000-0000-0000-0000-000000000001' from public.coaches;
insert into public.student_coaches (student_id, coach_id)
select s.id, c.id from public.students s, public.coaches c
where s.profile_id = 'a0000000-0000-0000-0000-000000000005' and c.profile_id = 'a0000000-0000-0000-0000-000000000003';
commit;

-- Programmes need programmes.manage, which the manager does NOT have by default.
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
begin
  begin
    insert into public.programmes (name, slug, category) values ('Hack', 'hack', 'private');
    perform tests.assert(false, 'manager without programmes.manage cannot create programmes');
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- Super admin grants it → now allowed (configurable manager permissions).
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
select public.set_role_permission('manager', 'programmes.manage', true);
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
insert into public.programmes (id, name, slug, category, max_participants)
values ('c0000000-0000-0000-0000-000000000001', 'Test Private', 'test-private', 'private', 1),
       ('c0000000-0000-0000-0000-000000000002', 'Test Group', 'test-group', 'group', 4);
commit;

-- -----------------------------------------------------------------------------
-- 4. Parent / junior isolation
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000007');
set local role authenticated;
do $$
begin
  begin
    perform public.register_junior('Jay', 'Parent', current_date - 10 * 365, 'father', false);
    perform tests.assert(false, 'junior registration without guardian consent must fail');
  exception when sqlstate 'P0001' then null;
  end;
end $$;
select public.register_junior('Jay', 'Parent', (current_date - interval '10 years')::date, 'father', true, true);
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000008');
set local role authenticated;
select public.register_junior('Kay', 'Quinn', (current_date - interval '12 years')::date, 'mother', true);
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000007');
set local role authenticated;
do $$
declare v_other uuid;
begin
  perform tests.assert((select count(*) from public.students) = 1, 'parent P sees exactly their own child');
  perform tests.assert((select first_name from public.students) = 'Jay', 'parent P sees Jay');
  perform tests.assert((select is_junior from public.students) = true, 'child under 18 flagged junior');
  perform tests.assert((select count(*) from public.consent_records where consent_type = 'guardian_consent') = 1, 'guardian consent stored');
  perform tests.assert((select count(*) from public.profiles) = 1, 'parent sees only their own profile');
  v_other := (select id from public.parents where profile_id = 'a0000000-0000-0000-0000-000000000007');
  begin
    insert into public.parent_students (parent_id, student_id)
    values (v_other, gen_random_uuid());
    perform tests.assert(false, 'parent cannot link themselves to another student');
  exception when insufficient_privilege then null;
  end;
  begin
    update public.students set status = 'archived' where first_name = 'Jay';
    perform tests.assert(false, 'parent cannot change student status');
  exception when insufficient_privilege then null;
  end;
  update public.students set goals = 'Make the school team' where first_name = 'Jay';
  perform tests.assert((select goals from public.students where first_name = 'Jay') = 'Make the school team', 'parent can update child goals');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 5. Coach isolation
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach A
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.students) = 1, 'coach A sees only assigned student');
  perform tests.assert((select profile_id from public.students) = 'a0000000-0000-0000-0000-000000000005', 'coach A sees Sam');
  perform tests.assert((select count(*) from public.profiles) = 2, 'coach A sees own + assigned student profile');
  perform tests.assert((select count(*) from public.package_purchases) = 0, 'coach sees no package purchases');
  perform tests.assert((select count(*) from public.payments) = 0, 'coach sees no payments');
  perform tests.assert((select count(*) from public.audit_logs) = 0, 'coach cannot read audit log');
  begin
    update public.students set medical_notes = 'x' where profile_id = 'a0000000-0000-0000-0000-000000000005';
    perform tests.assert(false, 'coach cannot edit personal/medical fields');
  exception when insufficient_privilege then null;
  end;
  update public.students set handicap = 18.4 where profile_id = 'a0000000-0000-0000-0000-000000000005';
  begin
    update public.coaches set is_active = false where profile_id = 'a0000000-0000-0000-0000-000000000003';
    perform tests.assert(false, 'coach cannot deactivate self');
  exception when insufficient_privilege then null;
  end;
  update public.coaches set bio = 'PGA-qualified coach' where profile_id = 'a0000000-0000-0000-0000-000000000003';
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- coach B
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.students) = 0, 'coach B sees no students');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 6. Double-booking protection (database level)
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager has bookings.manage
set local role authenticated;
insert into public.lesson_sessions (id, coach_id, location_id, programme_id, starts_at, ends_at)
select 'd0000000-0000-0000-0000-000000000001', c.id, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
       '2027-01-05 10:00+08', '2027-01-05 11:00+08'
from public.coaches c where c.profile_id = 'a0000000-0000-0000-0000-000000000003';
do $$
declare v_coach_a uuid := (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003');
        v_coach_b uuid := (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004');
        v_sam uuid := (select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000005');
begin
  begin
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
    values (v_coach_a, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '2027-01-05 10:30+08', '2027-01-05 11:30+08');
    perform tests.assert(false, 'overlapping session for the same coach must be refused');
  exception when exclusion_violation then null;
  end;
  -- Back-to-back is fine ([) ranges).
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
  values (v_coach_a, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '2027-01-05 11:00+08', '2027-01-05 12:00+08');
  -- Another coach, same time: allowed (location capacity 2).
  insert into public.lesson_sessions (id, coach_id, location_id, programme_id, starts_at, ends_at, facility_id)
  values ('d0000000-0000-0000-0000-000000000002', v_coach_b, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002',
          '2027-01-05 10:00+08', '2027-01-05 11:00+08', 'b1000000-0000-0000-0000-000000000001');
  update public.lesson_sessions set capacity = 2 where id = 'd0000000-0000-0000-0000-000000000002';
  -- Coach not working at a location → refused.
  begin
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
    values (v_coach_a, 'b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', '2027-02-01 10:00+08', '2027-02-01 11:00+08');
    perform tests.assert(false, 'coach must work at the location');
  exception when sqlstate 'P0001' then null;
  end;
  -- Bookings.
  insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
  values ('d0000000-0000-0000-0000-000000000001', v_sam, v_coach_a, 'b0000000-0000-0000-0000-000000000001',
          'c0000000-0000-0000-0000-000000000001', now(), now() + interval '1 hour', 'confirmed', 'staff_created');
  perform tests.assert((select starts_at from public.bookings limit 1) = '2027-01-05 10:00+08', 'booking time is copied from its session');
  begin
    insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
    values ('d0000000-0000-0000-0000-000000000002', v_sam, v_coach_b, 'b0000000-0000-0000-0000-000000000001',
            'c0000000-0000-0000-0000-000000000002', now(), now() + interval '1 hour', 'confirmed', 'staff_created');
    perform tests.assert(false, 'student cannot hold two overlapping confirmed bookings');
  exception when exclusion_violation then null;
  end;
  -- Private lesson capacity 1: a second student is refused.
  begin
    insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
    select 'd0000000-0000-0000-0000-000000000001', s.id, v_coach_a, 'b0000000-0000-0000-0000-000000000001',
           'c0000000-0000-0000-0000-000000000001', now(), now() + interval '1 hour', 'confirmed', 'staff_created'
    from public.students s where s.first_name = 'Siti';
    perform tests.assert(false, 'a full session must refuse another booking');
  exception when sqlstate 'P0001' then null;
  end;
  -- Facility (simulator bay) is exclusive.
  begin
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, facility_id)
    values (v_coach_a, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
            '2027-03-01 10:00+08', '2027-03-01 11:00+08', 'b1000000-0000-0000-0000-000000000001');
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, facility_id)
    values (v_coach_b, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
            '2027-03-01 10:30+08', '2027-03-01 11:30+08', 'b1000000-0000-0000-0000-000000000001');
    perform tests.assert(false, 'two sessions in the same bookable facility must be refused');
  exception when exclusion_violation then null;
  end;
end $$;
commit;

-- Location capacity: lower to 1, then a second concurrent session elsewhere in time is refused.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
update public.locations set max_concurrent_sessions = 1 where id = 'b0000000-0000-0000-0000-000000000001';
do $$
begin
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
  select id, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '2027-04-01 09:00+08', '2027-04-01 10:00+08'
  from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003';
  begin
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
    select id, 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '2027-04-01 09:30+08', '2027-04-01 10:30+08'
    from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004';
    perform tests.assert(false, 'location concurrency limit must be enforced');
  exception when sqlstate 'P0001' then null;
  end;
end $$;
rollback;

-- Students cannot write bookings directly (RPC only) and see only their own.
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.bookings) = 0, 'Siti sees no other student bookings');
  perform tests.assert((select count(*) from public.lesson_sessions) = 0, 'Siti sees no sessions she is not in');
  begin
    insert into public.bookings (student_id, coach_id, location_id, programme_id, starts_at, ends_at, method)
    select id, (select id from public.coaches limit 1), 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
           '2027-05-01 10:00+08', '2027-05-01 11:00+08', 'automatic'
    from public.students;
    perform tests.assert(false, 'student cannot insert bookings directly');
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.bookings) = 1, 'Sam sees his booking');
  perform tests.assert((select count(*) from public.lesson_sessions) = 1, 'Sam sees the session he is booked into');
  perform tests.assert((select count(*) from public.coaches) = 2, 'students can browse active coaches');
  perform tests.assert((select count(*) from public.profiles) = 1, 'students cannot read coach profiles (contact details)');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 7. Payments: a receipt is never a verified payment
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
declare v_sam uuid := (select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000005');
        v_bank uuid := (select id from public.payment_methods where key = 'bank_transfer');
begin
  begin
    insert into public.payments (student_id, method_id, amount_myr, status, submitted_by, verified_at, receipt_number)
    values (v_sam, v_bank, 250, 'verified', auth.uid(), now(), 'FAKE-1');
    perform tests.assert(false, 'payer cannot create a verified payment');
  exception when insufficient_privilege then null;
  end;
  -- Since Phase 4 payers (and staff) cannot write payments directly at all:
  -- proof goes through submit_payment, which always stores 'submitted'.
  begin
    insert into public.payments (student_id, method_id, amount_myr, reference, submitted_by)
    values (v_sam, v_bank, 250, 'DuitNow 123', auth.uid());
    perform tests.assert(false, 'payer cannot insert payments directly');
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.payments (student_id, method_id, amount_myr, submitted_by)
    values (gen_random_uuid(), v_bank, 10, auth.uid());
    perform tests.assert(false, 'payer cannot submit payment for another student');
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 8. Coaching records: drafts and coach-only notes stay private
-- (written through the Phase 5 functions; direct writes are refused)
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach A
set local role authenticated;
do $$
declare
  v_sam uuid := (select s.id from public.students s where s.profile_id = 'a0000000-0000-0000-0000-000000000005');
  v_note uuid;
  v_drill uuid;
begin
  v_note := public.save_coaching_note(null, v_sam, null, 'understand', (now() at time zone 'Asia/Kuala_Lumpur')::date,
    'Club path', null, null, null, null, null, 'Confidence low', false);
  perform set_config('tests.note', v_note::text, false);
  v_drill := public.save_drill(null, 'Gate drill', 'putting', 'Two tees', 'beginner', null, 10, null, null, 'strengthen', true, true);
  perform tests.assert((select not is_library from public.drills where id = v_drill), 'a coach''s own drill is not in the academy library');
  perform set_config('tests.sd', public.assign_drill(v_drill, v_sam, 'Ten in a row', 10, null)::text, false);
  begin
    perform public.save_coaching_note(null, (select id from public.students where first_name = 'Jay'), null, 'nurture',
      (now() at time zone 'Asia/Kuala_Lumpur')::date, 'x', null, null, null, null, null, null, false);
    perform tests.assert(false, 'coach cannot write notes for a student they do not teach');
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.coaching_notes (student_id, coach_id, stage) values (v_sam, app_private.my_coach_id(), 'nurture');
    perform tests.assert(false, 'coaching notes cannot be written directly');
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.coaching_notes) = 0, 'unpublished note hidden from student');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.save_coaching_note(current_setting('tests.note')::uuid,
  (select s.id from public.students s where s.profile_id = 'a0000000-0000-0000-0000-000000000005'), null, 'understand',
  (now() at time zone 'Asia/Kuala_Lumpur')::date, 'Club path', null, 'Path is out-to-in', null, null, 3, 'Confidence low', true);
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.coaching_notes) = 1, 'published note visible to student');
  perform tests.assert((select count(*) from public.coaching_private_notes) = 0, 'coach-only notes never visible to student');
  perform public.log_practice(current_setting('tests.sd')::uuid, (now() at time zone 'Asia/Kuala_Lumpur')::date, 10, null, 80,
    'Holed 8/10', true, 4);
  perform tests.assert((select status from public.student_drills) = 'completed', 'student marks drill complete');
  begin
    perform public.review_drill(current_setting('tests.sd')::uuid, 'Great');
    perform tests.assert(false, 'student cannot write the coach review');
  exception when insufficient_privilege then null;
  end;
  begin
    update public.student_drills set coach_review = 'Great';
    perform tests.assert(false, 'student cannot write to drills directly');
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
-- Later suites count notifications from a clean start.
delete from public.notifications;

-- -----------------------------------------------------------------------------
-- 9. Configurable manager permissions + suspension take effect immediately
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
select public.set_role_permission('manager', 'students.view', false);
select public.set_role_permission('manager', 'students.manage', false);
select public.set_profile_status('a0000000-0000-0000-0000-000000000004', 'suspended');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
begin
  perform tests.assert((select count(*) from public.students) = 0, 'manager loses student access when permission removed');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000004');
set local role authenticated;
do $$
begin
  perform tests.assert(jsonb_array_length(public.get_my_access() -> 'roles') = 0, 'suspended user has no effective roles');
  perform tests.assert((select count(*) from public.coach_time_off) = 0, 'suspended coach sees nothing private');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 10. Audit trail and anonymous access
-- -----------------------------------------------------------------------------
do $$
begin
  perform tests.assert((select count(*) from public.audit_logs where table_name = 'user_roles') >= 3, 'role grants are audited');
  perform tests.assert((select count(*) from public.audit_logs where table_name = 'role_permissions' and action = 'delete') = 2, 'permission changes are audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'bookings' and actor_id = 'a0000000-0000-0000-0000-000000000002'), 'bookings audited with actor');
end $$;

begin;
set local role authenticated;
select tests.login('a0000000-0000-0000-0000-000000000001');
do $$
begin
  perform tests.assert((select count(*) from public.audit_logs) > 0, 'super admin can read audit log');
  begin
    delete from public.audit_logs;
    perform tests.assert(false, 'audit log is append-only');
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

begin;
set local role anon;
do $$
begin
  begin
    perform 1 from public.students;
    perform tests.assert(false, 'anon must not read students');
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

select 'access-control suite: OK' as result;
