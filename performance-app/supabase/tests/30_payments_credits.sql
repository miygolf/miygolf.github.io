-- Phase 11: package credits on bookings, and payments.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set carol '''00000000-0000-0000-0000-0000000000ca'''
create function test.slot(p_days int, p_hhmm text) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Asia/Kuala_Lumpur')::date + p_days + p_hhmm::time) at time zone 'Asia/Kuala_Lumpur'
$$;
insert into public.coach_links (coach_id, student_id, status) values (:coach, :alice, 'approved'), (:coach, :bob, 'approved');
insert into public.booking_settings (coach_id) values (:coach);
insert into public.coach_availability (coach_id, weekday, start_time, end_time, location)
  select :coach, d, '09:00', '14:00', 'Range A' from generate_series(0, 6) d;
insert into public.coaching_packages (id, coach_id, student_id, name, sessions) values
  ('40000000-0000-0000-0000-000000000001', :coach, :alice, 'Pack of 2', 2),
  ('40000000-0000-0000-0000-000000000002', :coach, :alice, 'Old pack', 5),
  ('40000000-0000-0000-0000-000000000003', :coach, :bob, 'Bob pack', 5);
update public.coaching_packages set start_date = current_date - 30, expires_on = current_date - 1 where id = '40000000-0000-0000-0000-000000000002';

-- Credits: bookings confirmed against the oldest running package with a lesson left.
begin;
select test.as_user(:alice);
select public.request_booking(:coach, test.slot(3, '09:00'), 'Range A', '');
select public.request_booking(:coach, test.slot(3, '10:00'), 'Range A', '');
select public.request_booking(:coach, test.slot(3, '11:00'), 'Range A', '');
commit;
begin;
select test.as_user(:coach);
select public.respond_booking(id, 'confirm') from public.bookings order by starts_at limit 1;
select test.eq('first confirmed lesson uses the running package', (select package_id from public.coach_notes where lesson_time = '09:00'), '40000000-0000-0000-0000-000000000001'::uuid);
select public.respond_booking(id, 'confirm') from public.bookings where status = 'requested' order by starts_at limit 1;
select test.eq('second one too', (select count(*) from public.coach_notes where package_id = '40000000-0000-0000-0000-000000000001' and status = 'planned'), 2::bigint);
select public.respond_booking(id, 'confirm') from public.bookings where status = 'requested';
select test.eq('third lesson: package is full, so no package (pay per lesson)', (select package_id is null from public.coach_notes where lesson_time = '11:00'), true);
select test.eq('expired package is never used', (select count(*) from public.coach_notes where package_id = '40000000-0000-0000-0000-000000000002'), 0::bigint);
select test.eq('another student''s package is never used', (select count(*) from public.coach_notes where package_id = '40000000-0000-0000-0000-000000000003'), 0::bigint);
commit;
-- Cancelling frees the credit for the next lesson.
begin;
select test.as_user(:alice);
select public.cancel_booking((select id from public.bookings where starts_at = test.slot(3, '09:00')));
select public.request_booking(:coach, test.slot(4, '09:00'), 'Range A', '');
commit;
begin;
select test.as_user(:coach);
select public.respond_booking((select id from public.bookings where starts_at = test.slot(4, '09:00')), 'confirm');
select test.eq('a cancelled lesson hands its credit back', (select package_id from public.coach_notes where note_date = (now() at time zone 'Asia/Kuala_Lumpur')::date + 4), '40000000-0000-0000-0000-000000000001'::uuid);
commit;

-- Payments.
begin;
select test.as_user(:coach);
insert into public.payments (student_id, package_id, amount, method, note) values (:alice, '40000000-0000-0000-0000-000000000001', 500, 'bank_transfer', 'Pack of 2');
select test.eq('coach records a payment', (select count(*) from public.payments), 1::bigint);
insert into public.payments (student_id, amount, method) values (:alice, 250, 'cash');
select test.throws('amount must be positive', format($$insert into public.payments (student_id, amount) values (%L, 0)$$, :alice));
select test.throws('amount must be reasonable', format($$insert into public.payments (student_id, amount) values (%L, 1000000)$$, :alice));
select test.throws('unknown method', format($$insert into public.payments (student_id, amount, method) values (%L, 10, 'bitcoin')$$, :alice));
select test.throws('cannot record for a student who is not theirs', format($$insert into public.payments (student_id, amount) values (%L, 10)$$, :carol));
select test.throws('package of someone else cannot be attached', format($$insert into public.payments (student_id, package_id, amount) values (%L, '40000000-0000-0000-0000-000000000003', 10)$$, :alice));
select test.throws('a payment cannot be edited', $$update public.payments set amount = 1 where amount = 500$$, 'P0001');
select test.throws('nor re-dated', $$update public.payments set paid_on = paid_on - 1$$, 'P0001');
select test.throws('nor deleted', $$delete from public.payments$$);
update public.payments set voided_at = now(), note = 'Entered twice' where amount = 250;
select test.eq('a payment can be voided', (select count(*) from public.payments where voided_at is not null), 1::bigint);
select test.throws('voiding twice is refused', $$update public.payments set voided_at = now() + interval '1 day' where amount = 250$$, 'P0001');
commit;

begin;
select test.as_user(:alice);
select test.eq('student reads own payments', (select count(*) from public.payments), 2::bigint);
select test.throws('student cannot record a payment', format($$insert into public.payments (coach_id, student_id, amount) values (%L, %L, 1)$$, :coach, :alice));
update public.payments set voided_at = now();   -- no update policy for her: changes 0 rows
select test.eq('student cannot void', (select count(*) from public.payments where voided_at is not null), 1::bigint);
commit;
begin;
select test.as_user(:bob);
select test.eq('another student sees none', (select count(*) from public.payments), 0::bigint);
commit;

-- A paused student: the coach can no longer record payments for them (but keeps what exists).
update public.coach_links set status = 'suspended' where student_id = :alice;
begin;
select test.as_user(:coach);
select test.throws('no new payment for a paused student', format($$insert into public.payments (student_id, amount) values (%L, 10)$$, :alice));
select test.eq('history is kept', (select count(*) from public.payments), 2::bigint);
commit;

select 'phase 11 credits and payments: ALL PASSED' as result;
