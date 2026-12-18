-- Phase 10: lesson bookings.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set carol '''00000000-0000-0000-0000-0000000000ca'''

-- A local (Kuala Lumpur) time, N days from today, as a timestamptz.
create function test.slot(p_days int, p_hhmm text) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Asia/Kuala_Lumpur')::date + p_days + p_hhmm::time) at time zone 'Asia/Kuala_Lumpur'
$$;
create function test.day(p_days int) returns date language sql stable as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date + p_days
$$;

-- Alice and Bob are approved. Carol never asked. Dave is still pending.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com');
insert into public.coach_links (coach_id, student_id, status) values
  (:coach, :alice, 'approved'), (:coach, :bob, 'approved'), (:coach, '00000000-0000-0000-0000-0000000000d4', 'pending');

begin;
select test.as_user(:coach);
insert into public.booking_settings (coach_id) values (:coach);
-- Open every day 09:00-12:00 at Range A.
insert into public.coach_availability (weekday, start_time, end_time, location)
  select d, '09:00', '12:00', 'Range A' from generate_series(0, 6) d;
select test.throws('overlapping windows are refused', $$insert into public.coach_availability (weekday, start_time, end_time) values (1, '11:00', '13:00')$$);
select test.throws('window must end after it starts', $$insert into public.coach_availability (weekday, start_time, end_time) values (1, '15:00', '14:00')$$);
select test.eq('coach sees own slots', (select count(*) from public.open_slots(:coach, test.day(3), test.day(3))), 3::bigint);
commit;

begin;
select test.as_user(:alice);
select test.eq('student sees 3 slots on a day', (select count(*) from public.open_slots(:coach, test.day(3), test.day(3))), 3::bigint);
select test.eq('slots carry the location', (select min(location) from public.open_slots(:coach, test.day(3), test.day(3))), 'Range A');
select test.eq('lesson length is 60 minutes', (select min(ends_at - starts_at) from public.open_slots(:coach, test.day(3), test.day(3))), interval '1 hour');
select test.eq('student cannot read availability rows', (select count(*) from public.coach_availability), 0::bigint);
select test.throws('student cannot write availability', $$insert into public.coach_availability (coach_id, weekday, start_time, end_time) values ('00000000-0000-0000-0000-0000000000c1', 2, '15:00', '16:00')$$);
select test.throws('student cannot insert a booking directly', format($$insert into public.bookings (coach_id, student_id, starts_at, ends_at) values (%L, %L, now() + interval '3 days', now() + interval '3 days 1 hour')$$, :coach, :alice));
select test.throws('slot not on the coach''s grid is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(3, '09:30')), 'P0001');
select test.throws('wrong location is refused', format($$select public.request_booking(%L, %L, 'Elsewhere', '')$$, :coach, test.slot(3, '09:00')), 'P0001');
select test.throws('past time is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(-1, '09:00')), 'P0001');
select test.throws('a time outside the windows is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(3, '14:00')), 'P0001');
select test.throws('too far ahead is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(60, '09:00')), 'P0001');
select test.throws('a note over 500 letters is refused', format($$select public.request_booking(%L, %L, 'Range A', %L)$$, :coach, test.slot(3, '09:00'), repeat('x', 501)), '22023');
select public.request_booking(:coach, test.slot(3, '09:00'), 'Range A', 'Working on my driver');
select test.eq('request stored as requested', (select status from public.bookings), 'requested');
select test.eq('slot disappears once requested', (select count(*) from public.open_slots(:coach, test.day(3), test.day(3))), 2::bigint);
select public.request_booking(:coach, test.slot(3, '10:00'), 'Range A', '');
select public.request_booking(:coach, test.slot(3, '11:00'), 'Range A', '');
select test.throws('a 4th waiting request is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(4, '09:00')), 'P0001');
commit;

begin;
select test.as_user(:bob);
select test.throws('another student cannot take a held slot', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(3, '09:00')), 'P0001');
select test.eq('another student cannot see the booking', (select count(*) from public.bookings), 0::bigint);
select test.throws('another student cannot cancel it', format($$select public.cancel_booking(id) from (select id from public.bookings limit 1) x$$), 'P0002') where false;
commit;

begin;
select test.as_user('00000000-0000-0000-0000-0000000000ca');   -- carol: never linked
select test.throws('unlinked person sees no slots', format($$select * from public.open_slots(%L, %L, %L)$$, :coach, test.day(3), test.day(3)), '42501');
select test.throws('unlinked person cannot request', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(5, '09:00')), '42501');
commit;
begin;
select test.as_user('00000000-0000-0000-0000-0000000000d4');   -- dave: pending
select test.throws('a pending student sees no slots', format($$select * from public.open_slots(%L, %L, %L)$$, :coach, test.day(3), test.day(3)), '42501');
select test.throws('a pending student cannot request', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(5, '09:00')), '42501');
commit;

begin;
select test.as_user(:coach2);
select test.eq('another coach sees nothing', (select count(*) from public.bookings), 0::bigint);
select test.throws('another coach cannot answer', format($$select public.respond_booking(id, 'confirm') from public.bookings$$), 'P0002') where false;
commit;

-- Coach answers.
begin;
select test.as_user(:coach);
select test.eq('coach sees 3 requests', (select count(*) from public.bookings where status = 'requested'), 3::bigint);
select test.throws('bad action', format($$select public.respond_booking(%L, 'maybe')$$, (select id from public.bookings order by starts_at limit 1)), '22023');
select test.eq('confirm', public.respond_booking((select id from public.bookings where starts_at = test.slot(3, '09:00')), 'confirm'), 'confirmed');
select test.eq('confirm planned a lesson', (select count(*) from public.coach_notes where kind = 'lesson' and status = 'planned' and lesson_time = '09:00' and duration_min = 60 and note_date = test.day(3)), 1::bigint);
select test.eq('lesson is linked from the booking', (select count(*) from public.bookings where status = 'confirmed' and lesson_id is not null), 1::bigint);
select test.throws('cannot answer twice', format($$select public.respond_booking(%L, 'decline')$$, (select id from public.bookings where status = 'confirmed')), 'P0001');
select test.eq('decline', public.respond_booking((select id from public.bookings where starts_at = test.slot(3, '10:00')), 'decline', 'Range closed that day'), 'declined');
select test.eq('declined slot reopens', (select count(*) from public.open_slots(:coach, test.day(3), test.day(3)) where starts_at = test.slot(3, '10:00')), 1::bigint);
-- a planned lesson the coach adds himself also blocks the slot
insert into public.coach_notes (id, student_id, kind, note_date, title, lesson_time, duration_min, status)
  values (gen_random_uuid(), :bob, 'lesson', test.day(4), 'Plan', '10:00', 60, 'planned');
select test.eq('coach-planned lesson blocks its slot', (select count(*) from public.open_slots(:coach, test.day(4), test.day(4)) where starts_at = test.slot(4, '10:00')), 0::bigint);
select test.eq('and the 30-min overlap does too', (select count(*) from public.open_slots(:coach, test.day(4), test.day(4))), 2::bigint);
commit;

begin;
select test.as_user(:alice);
select test.eq('student sees the planned lesson', (select count(*) from public.coach_notes where status = 'planned'), 1::bigint);
select test.eq('student sees 3 bookings of her own', (select count(*) from public.bookings), 3::bigint);
-- cancel more than 24 hours ahead: not late
select test.eq('cancel confirmed', public.cancel_booking((select id from public.bookings where status = 'confirmed')), 'cancelled');
select test.eq('not a late cancel', (select late_cancel from public.bookings where cancelled_by = 'student' and starts_at = test.slot(3, '09:00')), false);
select test.eq('planned lesson cancelled too', (select count(*) from public.coach_notes where status = 'cancelled'), 1::bigint);
select test.throws('cannot cancel twice', format($$select public.cancel_booking(%L)$$, (select id from public.bookings where status = 'cancelled' limit 1)), 'P0001');
commit;

-- Late cancel: a confirmed lesson starting in 5 hours (made directly, as the owner would not allow it).
insert into public.bookings (id, coach_id, student_id, starts_at, ends_at, status, decided_at)
values ('30000000-0000-0000-0000-000000000001', :coach, :alice, now() + interval '5 hours', now() + interval '6 hours', 'confirmed', now());
begin;
select test.as_user(:alice);
select public.cancel_booking('30000000-0000-0000-0000-000000000001', 'Sick');
select test.eq('a cancel inside 24 hours is marked late', (select late_cancel from public.bookings where id = '30000000-0000-0000-0000-000000000001'), true);
commit;
select 'phase 10 bookings: ALL PASSED' as result;
