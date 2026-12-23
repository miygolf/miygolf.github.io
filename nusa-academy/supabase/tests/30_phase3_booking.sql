-- =============================================================================
-- Phase 3 test-suite: coach availability and time off, get_available_slots,
-- automatic booking, booking requests and approval, group lessons, staff
-- bookings, cancellation and reschedule policy, credit reservation and
-- notifications. Uses its own location (b000…03) and programmes (c000…03/04)
-- so earlier suites do not affect the numbers here. People come from suite 10:
-- a000…02 manager, …03 Coach A, …04 Coach B, …05 Sam, …06 Siti, …07 Pat
-- (guardian of junior Jay).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
-- Owner-level statements between logins run with no signed-in user.
select set_config('request.jwt.claims', '{}', false);

-- D = a Monday 8–14 days ahead (location time), so lead-time and horizon
-- rules never interfere with the fixed times below.
create function tests.d(p_offset integer default 0) returns date language sql stable as $$
  select (date_trunc('week', now() at time zone 'Asia/Kuala_Lumpur') + interval '14 days')::date + p_offset;
$$;
create function tests.kl(p_offset integer, p_time time) returns timestamptz language sql stable as $$
  select (tests.d(p_offset) + p_time) at time zone 'Asia/Kuala_Lumpur';
$$;
create function tests.coach(p_profile uuid) returns uuid language sql stable security definer as $$
  select id from public.coaches where profile_id = p_profile;
$$;
create function tests.student(p_profile uuid) returns uuid language sql stable security definer as $$
  select id from public.students where profile_id = p_profile;
$$;
create function tests.terms() returns uuid language sql stable security definer as $$
  select id from public.terms_versions order by version desc limit 1;
$$;
create function tests.jay() returns uuid language sql stable security definer as $$
  select id from public.students where first_name = 'Jay';
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- -----------------------------------------------------------------------------
-- Fixtures (as the database owner): a location open 07:00–22:00 every day and
-- closed on Thursday D+3, both coaches there, a private and a group programme.
-- -----------------------------------------------------------------------------
insert into public.locations (id, name, slug, address_line1, city, state, max_concurrent_sessions)
values ('b0000000-0000-0000-0000-000000000003', 'NUSA Phase Three', 'phase-three', '3 Jalan Ujian', 'Petaling Jaya', 'Selangor', 2);
insert into public.location_operating_hours (location_id, weekday, opens_at, closes_at)
select 'b0000000-0000-0000-0000-000000000003', d, '07:00', '22:00' from generate_series(0, 6) d;
insert into public.location_closures (location_id, starts_on, ends_on, reason)
values ('b0000000-0000-0000-0000-000000000003', tests.d(3), tests.d(3), 'Course maintenance');
insert into public.coach_locations (coach_id, location_id)
select id, 'b0000000-0000-0000-0000-000000000003' from public.coaches;
insert into public.programmes (id, name, slug, category, max_participants, default_duration_minutes, base_price_myr)
values ('c0000000-0000-0000-0000-000000000003', 'P3 Private', 'p3-private', 'private', 1, 60, 100),
       ('c0000000-0000-0000-0000-000000000004', 'P3 Group', 'p3-group', 'group', 2, 60, 50);
insert into public.programme_locations (programme_id, location_id, price_myr)
values ('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000003', 120),
       ('c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000003', null);
-- Coach B takes requests only (manual approval).
update public.coaches set auto_booking_enabled = false where profile_id = 'a0000000-0000-0000-0000-000000000004';

-- -----------------------------------------------------------------------------
-- 1. Availability
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A edits own
set local role authenticated;
do $$ begin
  perform tests.assert(public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003',
    '[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"14:00","end":"17:00"},{"weekday":2,"start":"09:00","end":"12:00"},{"weekday":4,"start":"09:00","end":"12:00"}]') = 4,
    'coach saves own weekly availability');
end $$;
select tests.expect_fail($$select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003',
  '[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"11:00","end":"13:00"}]')$$,
  'AVAILABILITY_OVERLAP', 'overlapping windows on the same day refused');
select tests.expect_fail($$select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003',
  '[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"10:00","end":"11:00"}]')$$,
  'AVAILABILITY_OVERLAP', 'overlap at the same location refused');
select tests.expect_fail($$select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000004'), 'b0000000-0000-0000-0000-000000000003',
  '[{"weekday":1,"start":"09:00","end":"12:00"}]')$$,
  '42501', 'a coach cannot change another coach''s availability');
select tests.expect_fail($$select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003',
  '[{"weekday":1,"start":"12:00","end":"09:00"}]')$$,
  '23514', 'end before start refused');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- student
set local role authenticated;
select tests.expect_fail($$select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003', '[]')$$,
  '42501', 'a student cannot change availability');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (schedules.manage)
set local role authenticated;
select public.set_coach_availability(tests.coach('a0000000-0000-0000-0000-000000000004'), 'b0000000-0000-0000-0000-000000000003',
  '[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":2,"start":"09:00","end":"12:00"}]');
commit;

-- -----------------------------------------------------------------------------
-- 2. Available slots
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
declare
  a uuid := tests.coach('a0000000-0000-0000-0000-000000000003');
begin
  -- Monday: 09:00–11:00 and 14:00–16:00 every 30 minutes = 10 starts.
  perform tests.assert((select count(*) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(0))) = 10, 'monday has 10 one-hour start times');
  perform tests.assert((select min(starts_at) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(0))) = tests.kl(0, '09:00'), 'first slot is 09:00 location time');
  perform tests.assert((select count(*) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.d(3), tests.d(3))) = 0, 'no slots on a closure day');
  perform tests.assert((select count(*) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.d(5), tests.d(6))) = 0, 'no slots without availability');
  perform tests.assert((select count(*) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000001', tests.d(0), tests.d(0))) = 0, 'no slots for a programme not offered there');
  perform tests.assert(public.booking_mode(a, 'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003') = 'automatic',
    'coach A books automatically');
  perform tests.assert(public.booking_mode(tests.coach('a0000000-0000-0000-0000-000000000004'), 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003') = 'request', 'coach B takes requests');
end $$;
select tests.expect_fail($$select * from public.get_available_slots(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003',
  'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(40))$$, '22023', 'at most 31 days per query');
rollback;

begin;
update public.locations set is_active = false where id = 'b0000000-0000-0000-0000-000000000003';
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '10:00'), p_terms_version_id => tests.terms())$$, 'LOCATION_INACTIVE', 'inactive location');
rollback;

-- Time off removes slots; academy-wide auto booking switch.
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
insert into public.coach_time_off (coach_id, starts_at, ends_at, reason)
values (tests.coach('a0000000-0000-0000-0000-000000000003'), tests.kl(0, '14:00'), tests.kl(0, '15:00'), 'Dentist');
do $$ begin
  perform tests.assert((select count(*) from public.get_available_slots(tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(0))) = 8,
    'time off 14:00–15:00 removes the 14:00 and 14:30 starts');
  perform tests.assert((select created_by from public.coach_time_off where reason = 'Dentist') = 'a0000000-0000-0000-0000-000000000003',
    'who added time off is recorded');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 3. Automatic booking and every rule it checks
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare
  r jsonb;
  a uuid := tests.coach('a0000000-0000-0000-0000-000000000003');
begin
  r := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.kl(0, '09:00'), 'First lesson', p_terms_version_id => tests.terms());
  perform tests.assert(r ->> 'status' = 'confirmed', 'automatic booking is confirmed at once');
  perform tests.assert((select session_id is not null and method = 'automatic' and price_myr = 120 and package_purchase_id is null
      and ends_at = tests.kl(0, '10:00') and student_note = 'First lesson' and requested_by = auth.uid()
    from public.bookings where id = (r ->> 'booking_id')::uuid), 'session made, price from location, length from programme');
  perform tests.assert((select count(*) from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(0))) = 6, 'booked hour no longer offered (09:00 and 09:30 gone)');
end $$;
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000004'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '09:30'), p_terms_version_id => tests.terms())$$, 'STUDENT_BUSY', 'a student cannot be in two lessons at once');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000006'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '09:00'), p_terms_version_id => tests.terms())$$, '42501', 'cannot book for another student');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '12:00'), p_terms_version_id => tests.terms())$$, 'COACH_UNAVAILABLE', 'outside the coach''s hours');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '14:30'), p_terms_version_id => tests.terms())$$, 'COACH_TIME_OFF', 'during time off');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(3, '09:00'), p_terms_version_id => tests.terms())$$, 'LOCATION_CLOSED', 'on a closure day');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', now() + interval '2 hours', p_terms_version_id => tests.terms())$$, 'TOO_SOON', 'inside the minimum notice');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(70, '09:00'), p_terms_version_id => tests.terms())$$, 'TOO_FAR', 'beyond the booking horizon');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', now() - interval '1 day', p_terms_version_id => tests.terms())$$, 'IN_PAST', 'in the past');
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', tests.kl(0, '10:00'), p_terms_version_id => tests.terms())$$, 'PROGRAMME_NOT_OFFERED', 'programme not offered at the location');
commit;

begin;
insert into public.programme_locations (programme_id, location_id) values ('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002');
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '10:00'), p_terms_version_id => tests.terms())$$, 'COACH_NOT_AT_LOCATION', 'coach does not work there');
rollback;

begin;
update public.programmes set audience = 'junior' where id = 'c0000000-0000-0000-0000-000000000003';
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '10:00'), p_terms_version_id => tests.terms())$$, 'STUDENT_AUDIENCE', 'adult cannot book a junior programme');
rollback;

-- Academy switch off → everything becomes a request.
begin;
update public.system_settings set value = 'false' where key = 'booking.auto_enabled';
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$ begin
  perform tests.assert(public.booking_mode(tests.coach('a0000000-0000-0000-0000-000000000003'), 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000003') = 'request', 'academy switch turns automatic booking off');
end $$;
rollback;

-- Coach A, the coach's notification
do $$ begin
  perform tests.assert(exists (select 1 from public.notifications n join public.coaches c on c.profile_id = n.recipient_id
    where c.profile_id = 'a0000000-0000-0000-0000-000000000003' and n.type = 'booking_confirmed' and n.link = '/coach/bookings'),
    'coach is told about an automatic booking');
  perform tests.assert(not exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000005'),
    'nobody is notified about their own action');
end $$;

-- Time off over a booked lesson is refused.
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$insert into public.coach_time_off (coach_id, starts_at, ends_at)
  values (tests.coach('a0000000-0000-0000-0000-000000000003'), tests.kl(0, '08:00'), tests.kl(0, '09:30'))$$,
  'TIME_OFF_HAS_LESSONS', 'time off cannot hide a booked lesson');
rollback;

-- -----------------------------------------------------------------------------
-- 4. Group lessons: join an existing session until it is full
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000004', tests.kl(0, '10:00'), p_terms_version_id => tests.terms());
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$
declare
  a uuid := tests.coach('a0000000-0000-0000-0000-000000000003');
  s record;
  r jsonb;
begin
  select * into s from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000004', tests.d(0), tests.d(0)) x where x.starts_at = tests.kl(0, '10:00');
  perform tests.assert(s.session_id is not null and s.spots_left = 1, 'group lesson with a free place is offered to join');
  perform tests.assert(not exists (select 1 from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000004', tests.d(0), tests.d(0)) x where x.starts_at = tests.kl(0, '10:30')),
    'a time that overlaps the group lesson is not offered');
  r := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000006'), a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000004', tests.kl(0, '10:00'), p_terms_version_id => tests.terms());
  perform tests.assert((select session_id from public.bookings where id = (r ->> 'booking_id')::uuid) = s.session_id, 'second student joins the same session');
  perform tests.assert(not exists (select 1 from public.get_available_slots(a, 'b0000000-0000-0000-0000-000000000003',
    'c0000000-0000-0000-0000-000000000004', tests.d(0), tests.d(0)) x where x.starts_at = tests.kl(0, '10:00')),
    'a full group lesson is no longer offered');
  perform tests.assert((select price_myr from public.bookings where id = (r ->> 'booking_id')::uuid) = 50, 'base price when the location has none');
end $$;
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat books for junior Jay
set local role authenticated;
select tests.expect_fail($$select public.book_lesson(tests.jay(), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000004', tests.kl(0, '10:00'), p_terms_version_id => tests.terms())$$, 'SLOT_TAKEN', 'a full group lesson cannot be joined');
rollback;

-- -----------------------------------------------------------------------------
-- 5. Requests and the approval queue (Coach B)
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti requests Coach B Monday 11:00
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000006'), tests.coach('a0000000-0000-0000-0000-000000000004'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '11:00'), p_terms_version_id => tests.terms());
  perform tests.assert(r ->> 'status' = 'requested', 'coach B''s bookings wait for approval');
  perform tests.assert((select session_id is null and method = 'manual_request' from public.bookings where id = (r ->> 'booking_id')::uuid),
    'a request has no session yet');
end $$;
-- Sam requests Coach B Tuesday 09:00 (to be rejected)
select tests.login('a0000000-0000-0000-0000-000000000005');
select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000004'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '09:00'), p_terms_version_id => tests.terms());
commit;

do $$ begin
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000004'
    and type = 'booking_requested'), 'coach B is told about the request');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A cannot decide Coach B's requests
set local role authenticated;
select tests.expect_fail($$select public.approve_booking((select id from public.bookings where status = 'requested' limit 1))$$,
  '42501', 'coach cannot approve another coach''s request');
select tests.login('a0000000-0000-0000-0000-000000000006');
select tests.expect_fail($$select public.approve_booking((select id from public.bookings where status = 'requested' limit 1))$$,
  '42501', 'student cannot approve');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- Coach B
set local role authenticated;
do $$
declare
  v_siti uuid := (select id from public.bookings where status = 'requested' and starts_at = tests.kl(0, '11:00'));
  v_sam uuid := (select id from public.bookings where status = 'requested' and starts_at = tests.kl(1, '09:00'));
begin
  perform tests.assert(v_siti is not null and v_sam is not null, 'coach B sees requests for their lessons');
  perform public.approve_booking(v_siti);
  perform tests.assert((select status = 'confirmed' and session_id is not null and decided_by = auth.uid()
    from public.bookings where id = v_siti), 'approved request is confirmed with a session');
  perform tests.expect_fail(format('select public.approve_booking(%L)', v_siti), 'BOOKING_NOT_PENDING', 'cannot approve twice');
  perform tests.expect_fail(format('select public.reject_booking(%L, %L)', v_sam, ' '), 'REASON_REQUIRED', 'rejecting needs a reason');
  perform public.reject_booking(v_sam, 'Fully booked that morning');
  perform tests.assert((select status = 'rejected' and rejection_reason = 'Fully booked that morning' from public.bookings where id = v_sam),
    'rejected with the reason stored');
end $$;
commit;

do $$ begin
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000006'
    and type = 'booking_confirmed' and link = '/student/bookings'), 'student told the request was approved');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000005'
    and type = 'booking_rejected' and body like '%Fully booked that morning%'), 'student told why the request was declined');
end $$;

-- Location capacity: with one lesson at a time allowed, a busy hour has no slot.
begin;
update public.locations set max_concurrent_sessions = 1 where id = 'b0000000-0000-0000-0000-000000000003';
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.get_available_slots(tests.coach('a0000000-0000-0000-0000-000000000004'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.d(0), tests.d(0)) x
    where x.starts_at = tests.kl(0, '09:00')), 'a full location offers no slot');
end $$;
select tests.expect_fail($$select public.staff_book(tests.student('a0000000-0000-0000-0000-000000000006'), tests.coach('a0000000-0000-0000-0000-000000000004'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '09:00'))$$, 'LOCATION_FULL', 'staff cannot overfill a location');
rollback;

-- -----------------------------------------------------------------------------
-- 6. Staff bookings
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach: no bookings.manage
set local role authenticated;
select tests.expect_fail($$select public.staff_book(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '15:00'))$$, '42501', 'a coach cannot use staff booking');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager
set local role authenticated;
do $t$
declare v uuid;
begin
  -- Tuesday 15:00 is outside Coach A's published hours: staff may still book it.
  v := public.staff_book(tests.jay(), tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '15:00'), 90, 'Phone booking');
  perform tests.assert((select status = 'confirmed' and method = 'staff_created' and ends_at = tests.kl(1, '16:30')
    from public.bookings where id = v), 'staff booking confirmed with a custom length');
  perform tests.expect_fail($$select public.staff_book(tests.jay(), tests.coach('a0000000-0000-0000-0000-000000000004'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '06:00'))$$, 'OUTSIDE_HOURS', 'staff still respect opening hours');
  perform tests.expect_fail($$select public.staff_book(tests.jay(), tests.coach('a0000000-0000-0000-0000-000000000004'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '21:30'))$$, 'OUTSIDE_HOURS', 'a lesson cannot run past closing');
  perform tests.expect_fail($$select public.staff_book(tests.jay(), tests.coach('a0000000-0000-0000-0000-000000000004'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '10:00'), 5)$$, '22023', 'silly lesson length refused');
end $t$;
commit;
do $$ begin
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000007'
    and type = 'booking_confirmed' and link = '/parent/bookings'), 'guardian told about a lesson booked for their child');
end $$;

-- -----------------------------------------------------------------------------
-- 7. Visibility
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti sees only her own
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.bookings where student_id <> tests.student('a0000000-0000-0000-0000-000000000006')),
    'a student sees only their own bookings');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- Coach B sees only own lessons
do $$ begin
  perform tests.assert(not exists (select 1 from public.bookings where coach_id <> tests.coach('a0000000-0000-0000-0000-000000000004')),
    'a coach sees only bookings for their lessons');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat sees Jay's
do $$ begin
  perform tests.assert((select count(*) from public.bookings) = 1 and (select student_id from public.bookings) = tests.jay(),
    'a guardian sees their child''s bookings');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 8. Cancellation policy
-- -----------------------------------------------------------------------------
-- Late cancellation inside the window (window widened for the test).
begin;
update public.system_settings set value = '720' where key = 'booking.cancel_window_hours';
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
declare
  v uuid := (select id from public.bookings where status = 'confirmed' and starts_at = tests.kl(0, '09:00'));
  v_session uuid := (select session_id from public.bookings where id = v);
begin
  perform tests.assert((public.cancel_booking(v, 'Sick') ->> 'late')::boolean, 'cancelling inside the window is late');
  perform tests.assert((select status = 'cancelled' and is_late_cancellation and cancellation_reason = 'Sick' and cancelled_by = auth.uid()
    from public.bookings where id = v), 'late cancellation recorded');
  perform tests.assert((select status from public.lesson_sessions where id = v_session) = 'cancelled', 'an empty session is cancelled');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti cannot cancel Sam's
set local role authenticated;
select tests.expect_fail($$select public.cancel_booking((select id from public.bookings b where b.starts_at = tests.kl(0, '09:00') and b.status = 'confirmed'))$$,
  '42501', 'cannot cancel someone else''s booking');
select tests.login('a0000000-0000-0000-0000-000000000005');
do $$
declare
  v uuid := (select id from public.bookings where status = 'confirmed' and starts_at = tests.kl(0, '09:00'));
  v_group uuid := (select id from public.bookings where status = 'confirmed' and starts_at = tests.kl(0, '10:00')
                   and student_id = tests.student('a0000000-0000-0000-0000-000000000005'));
  v_session uuid := (select session_id from public.bookings where id = v_group);
begin
  perform tests.assert(not (public.cancel_booking(v) ->> 'late')::boolean, 'cancelling early is not late');
  perform tests.expect_fail(format('select public.cancel_booking(%L)', v), 'BOOKING_CLOSED', 'cannot cancel twice');
  perform public.cancel_booking(v_group);
end $$;
commit;
do $$ begin
  perform tests.assert((select s.status from public.lesson_sessions s join public.bookings b on b.session_id = s.id
    where b.starts_at = tests.kl(0, '10:00') and b.student_id = tests.student('a0000000-0000-0000-0000-000000000006')) = 'scheduled',
    'a group lesson stays on while another student is booked');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000003'
    and type = 'booking_cancelled'), 'coach told about a cancellation');
end $$;

-- Coach cancels: needs a reason; the student side is told.
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$select public.cancel_booking((select id from public.bookings where status = 'confirmed' and student_id = tests.jay()))$$,
  'REASON_REQUIRED', 'staff must give a reason');
select public.cancel_booking((select id from public.bookings where status = 'confirmed' and student_id = tests.jay()), 'Coach unwell');
commit;
do $$ begin
  perform tests.assert((select status from public.bookings where student_id = tests.jay() order by created_at desc limit 1) = 'cancelled'
    and not (select is_late_cancellation from public.bookings where student_id = tests.jay() order by created_at desc limit 1),
    'academy cancellations are never late');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000007'
    and type = 'booking_cancelled' and body like '%Coach unwell%'), 'guardian told why the lesson was cancelled');
end $$;

-- -----------------------------------------------------------------------------
-- 9. Reschedule
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '15:00'), p_terms_version_id => tests.terms());
do $$
declare
  v uuid := (select id from public.bookings where status = 'confirmed' and starts_at = tests.kl(0, '15:00')
             and student_id = tests.student('a0000000-0000-0000-0000-000000000005'));
  r jsonb;
begin
  perform tests.expect_fail(format('select public.reschedule_booking(%L, %L)', v, tests.kl(0, '12:00')),
    'COACH_UNAVAILABLE', 'cannot move to an unavailable time');
  perform tests.assert((select status from public.bookings where id = v) = 'confirmed', 'a failed move leaves the booking as it was');
  -- Moving by 30 minutes overlaps the old time: the old lesson is released first.
  r := public.reschedule_booking(v, tests.kl(0, '15:00') + interval '30 minutes');
  perform tests.assert(r ->> 'status' = 'confirmed', 'automatic reschedule is confirmed');
  perform tests.assert((select status from public.bookings where id = v) = 'cancelled', 'old booking cancelled');
  perform tests.assert((select rescheduled_from_id from public.bookings where id = (r ->> 'booking_id')::uuid) = v, 'new booking links to the old one');
end $$;
commit;

begin;
update public.system_settings set value = '720' where key = 'booking.reschedule_window_hours';
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.reschedule_booking((select id from public.bookings where status = 'confirmed'
  and student_id = tests.student('a0000000-0000-0000-0000-000000000005') order by starts_at limit 1), tests.kl(1, '10:00'))$$,
  'RESCHEDULE_TOO_LATE', 'too late to reschedule inside the window');
rollback;

-- Request-mode coach: the old lesson stays until the new time is approved.
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');
set local role authenticated;
do $$
declare
  v uuid := (select id from public.bookings where status = 'confirmed' and starts_at = tests.kl(0, '11:00')
             and student_id = tests.student('a0000000-0000-0000-0000-000000000006'));
  r jsonb;
begin
  r := public.reschedule_booking(v, tests.kl(1, '10:00'));
  perform tests.assert(r ->> 'status' = 'requested', 'move with coach B becomes a request');
  perform tests.assert((select status from public.bookings where id = v) = 'confirmed', 'old lesson kept until approval');
  perform tests.expect_fail(format('select public.reschedule_booking(%L, %L)', v, tests.kl(1, '11:00')),
    'RESCHEDULE_PENDING', 'only one pending move at a time');
end $$;
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000004');
set local role authenticated;
select public.approve_booking((select id from public.bookings where status = 'requested' and starts_at = tests.kl(1, '10:00')));
commit;
do $$ begin
  perform tests.assert((select status from public.bookings where starts_at = tests.kl(0, '11:00')
    and student_id = tests.student('a0000000-0000-0000-0000-000000000006')) = 'cancelled', 'approving the move cancels the old lesson');
  perform tests.assert((select status from public.bookings where starts_at = tests.kl(1, '10:00')
    and student_id = tests.student('a0000000-0000-0000-0000-000000000006')) = 'confirmed', 'new time confirmed');
end $$;

-- -----------------------------------------------------------------------------
-- 10. Package credits are reserved, never over-committed
-- -----------------------------------------------------------------------------
insert into public.packages (id, name, price_myr, credits, validity_days)
values ('c1000000-0000-0000-0000-000000000001', 'P3 One Lesson', 100, 1, 30);
insert into public.package_programmes (package_id, programme_id)
values ('c1000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003');
insert into public.package_purchases (id, student_id, package_id, package_name, price_myr, credits_total, starts_at, expires_at, status)
values ('c2000000-0000-0000-0000-000000000001', tests.student('a0000000-0000-0000-0000-000000000005'),
        'c1000000-0000-0000-0000-000000000001', 'P3 One Lesson', 100, 1, now(), now() + interval '60 days', 'active');
insert into public.credit_ledger (package_purchase_id, entry_type, credits)
values ('c2000000-0000-0000-0000-000000000001', 'purchase', 1);

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
declare r1 jsonb; r2 jsonb;
begin
  r1 := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '09:00'), p_terms_version_id => tests.terms());
  perform tests.assert((select package_purchase_id = 'c2000000-0000-0000-0000-000000000001' and price_myr is null
    from public.bookings where id = (r1 ->> 'booking_id')::uuid), 'a lesson uses the student''s package');
  r2 := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(1, '11:00'), p_terms_version_id => tests.terms());
  perform tests.assert((select package_purchase_id is null and price_myr = 120
    from public.bookings where id = (r2 ->> 'booking_id')::uuid), 'when credits are all reserved the lesson is pay-per-lesson');
  perform tests.assert((select credits_remaining from public.package_balances where package_purchase_id = 'c2000000-0000-0000-0000-000000000001') = 1,
    'booking does not deduct credits (deducted at attendance)');
end $$;
commit;

-- Audit trail
do $$ begin
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'coach_availability'), 'availability changes are audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'bookings' and actor_id = 'a0000000-0000-0000-0000-000000000004'),
    'approvals are audited with who did it');
end $$;

-- One single lesson a month without a package (Sam already has single lessons this month).
update public.system_settings set value = '1' where key = 'booking.single_lessons_per_month';
update public.system_settings set value = 'false' where key = 'booking.single_over_limit_request';
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail($$select public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '11:00'), 'second single lesson', p_terms_version_id => tests.terms())$$,
  'SINGLE_LESSON_LIMIT', 'a second single lesson in the month needs a package');
commit;
-- With the academy switch on, the same booking becomes a request for the coach.
update public.system_settings set value = 'true' where key = 'booking.single_over_limit_request';
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.book_lesson(tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
    'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000003', tests.kl(0, '11:00'), 'second single lesson', p_terms_version_id => tests.terms());
  perform tests.assert(r ->> 'status' = 'requested', 'over the monthly limit the lesson goes to the coach as a request');
  perform tests.assert((select status = 'requested' and method = 'manual_request' from public.bookings where id = (r ->> 'booking_id')::uuid), 'the booking waits for approval');
end $$;
commit;
update public.system_settings set value = 'false' where key = 'booking.single_over_limit_request';
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';

-- Unpaid single lessons are released after booking.pay_within_minutes.
do $$
declare n integer; before_count integer;
begin
  select count(*) into before_count from public.bookings
   where status = 'confirmed' and package_purchase_id is null and coalesce(price_myr, 0) > 0 and starts_at > now() and method <> 'staff_created'
     and not exists (select 1 from public.payments p where p.booking_id = bookings.id);
  perform tests.assert(before_count > 0, 'there is an unpaid single lesson to release');
  perform tests.assert(app_private.release_unpaid_bookings() = 0, 'a fresh unpaid lesson is kept');
  update public.bookings set created_at = now() - interval '3 hours', decided_at = now() - interval '3 hours'
   where status = 'confirmed' and package_purchase_id is null and coalesce(price_myr, 0) > 0 and starts_at > now() and method <> 'staff_created';
  n := app_private.release_unpaid_bookings();
  perform tests.assert(n = before_count, 'unpaid single lessons older than the limit are released');
  perform tests.assert(app_private.release_unpaid_bookings() = 0, 'nothing is released twice');
end $$;

-- Restore the switch this suite changed.
update public.coaches set auto_booking_enabled = true where profile_id = 'a0000000-0000-0000-0000-000000000004';

select 'phase 3 suite: OK' as result;
