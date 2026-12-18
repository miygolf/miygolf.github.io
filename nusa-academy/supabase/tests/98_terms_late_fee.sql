-- =============================================================================
-- Terms & conditions and the late-cancellation fee.
-- People from suite 10: …01 Ada (Super Admin), …03 Coach Aiman, …05 Sam and
-- …06 Siti (adult students). Lessons use suite 40's location b000…04 and its
-- private programme c000…05 (RM200).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

-- Sam and Siti have no usable package here, so their lessons are single lessons.
update public.package_purchases set status = 'cancelled' where student_id in (tests.sam(), tests.siti()) and status <> 'cancelled';
update public.system_settings set value = '24' where key = 'booking.cancel_window_hours';
update public.system_settings set value = '50' where key = 'booking.late_cancel_fee_percent';

-- -----------------------------------------------------------------------------
-- 1. Signed-in people read the terms; version 1 comes with the migration.
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.terms_versions where version = 1 and body like '%{late_fee_percent}%') = 1,
    'version 1 is readable and names the fee');
end $$;
select tests.expect_fail($$insert into public.terms_versions (version, body) values (9, repeat('x', 60))$$, '42501', 'nobody writes terms directly');
commit;
begin;
set local role anon;
select tests.expect_fail($$select count(*) from public.terms_versions$$, '42501', 'signed-out visitors read nothing');
commit;

-- Bookings made in suite 30 recorded the tick.
do $$ begin
  perform tests.assert((select count(*) from public.terms_acceptances where context = 'booking' and booking_id is not null) > 0,
    'student bookings record the accepted terms');
end $$;

-- -----------------------------------------------------------------------------
-- 2. Buying and booking need the tick (current version only).
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001')$$,
  'TERMS_REQUIRED', 'buying without the tick is refused');
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001', gen_random_uuid())$$,
  'TERMS_CHANGED', 'an unknown or old version is refused');
select tests.expect_fail($$select public.book_lesson(tests.sam(), tests.coach('a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-000000000005', now() + interval '3 days')$$,
  'TERMS_REQUIRED', 'booking without the tick is refused');
do $$
declare v uuid;
begin
  v := public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001', tests.terms());
  perform tests.assert(exists (select 1 from public.terms_acceptances where package_purchase_id = v and context = 'package'
    and terms_version_id = tests.terms() and late_fee_percent = 50 and cancel_window_hours = 24
    and accepted_by = 'a0000000-0000-0000-0000-000000000005'), 'the purchase records who agreed, to which version and which fee');
  perform tests.assert((select count(*) from public.terms_acceptances where package_purchase_id = v) = 1, 'once');
  perform public.cancel_purchase(v);
end $$;
select tests.expect_fail($$insert into public.terms_acceptances (terms_version_id, student_id, context, package_purchase_id, late_fee_percent, cancel_window_hours)
  select tests.terms(), tests.sam(), 'package', id, 0, 0 from public.package_purchases limit 1$$, '42501', 'acceptances cannot be written directly');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.terms_acceptances where student_id = tests.sam()) = 0, 'others'' acceptances are private');
end $$;
select tests.expect_fail($$select public.publish_terms(repeat('New terms. ', 10))$$, '42501', 'students cannot change the terms');
commit;

-- -----------------------------------------------------------------------------
-- 3. Publishing a new version
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
set local role authenticated;
select tests.expect_fail($$select public.publish_terms('Too short')$$, 'TERMS_LENGTH', 'terms need some text');
select tests.expect_fail($$select public.publish_terms((select body from public.terms_versions where version = 1))$$, 'TERMS_UNCHANGED', 'the same text is not a new version');
do $$
declare v_old uuid := tests.terms();
begin
  perform tests.assert(public.publish_terms((select body from public.terms_versions where version = 1) || E'\n- One more rule.') = 2, 'version 2 is published');
  perform tests.assert(tests.terms() <> v_old, 'the newest version is the current one');
  perform set_config('tests.old_terms', v_old::text, false);
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001', current_setting('tests.old_terms')::uuid)$$,
  'TERMS_CHANGED', 'after an update the old version is no longer accepted');
commit;

-- -----------------------------------------------------------------------------
-- 4. Late cancellation fee for single lessons
-- -----------------------------------------------------------------------------
-- e…21: agreed at 50 %, cancelled late.  e…22: no acceptance (staff-made),
-- cancelled late at today's 30 %.  e…23: cancelled in good time.
-- e…24: academy fee turned off.
do $$ begin
  perform tests.lesson('e0000000-0000-0000-0000-000000000021', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', now() + interval '2 hours 10 minutes', null, 200);
  perform tests.lesson('e0000000-0000-0000-0000-000000000022', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', now() + interval '5 hours 10 minutes', null, 200);
  perform tests.lesson('e0000000-0000-0000-0000-000000000023', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', now() + interval '3 days 2 hours', null, 200);
  perform tests.lesson('e0000000-0000-0000-0000-000000000024', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', now() + interval '8 hours 10 minutes', null, 200);
  insert into public.terms_acceptances (terms_version_id, student_id, accepted_by, context, booking_id, late_fee_percent, cancel_window_hours)
  values (tests.terms(), tests.sam(), 'a0000000-0000-0000-0000-000000000005', 'booking', 'e0000000-0000-0000-0000-000000000021', 50, 24);
end $$;
update public.system_settings set value = '30' where key = 'booking.late_cancel_fee_percent';

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.cancel_booking('e0000000-0000-0000-0000-000000000021');
  perform tests.assert((r ->> 'late')::boolean, 'cancelling two hours before is late');
  perform tests.assert((select price_myr = 100 and late_fee_percent = 50 from public.bookings where id = 'e0000000-0000-0000-0000-000000000021'),
    'a single lesson is charged the 50 % the student agreed to (RM100 of RM200)');
  perform public.cancel_booking('e0000000-0000-0000-0000-000000000022');
  perform tests.assert((select price_myr = 60 and late_fee_percent = 30 from public.bookings where id = 'e0000000-0000-0000-0000-000000000022'),
    'without a recorded tick, the academy''s current rate applies');
  r := public.cancel_booking('e0000000-0000-0000-0000-000000000023');
  perform tests.assert(not (r ->> 'late')::boolean and (select late_fee_percent is null from public.bookings where id = 'e0000000-0000-0000-0000-000000000023'),
    'cancelling in good time costs nothing');
end $$;
-- The fee is paid like a lesson.
select tests.expect_fail($$select public.submit_payment(null, 'e0000000-0000-0000-0000-000000000021',
  (select id from public.payment_methods where key = 'cash'), 120)$$, 'PAYMENT_EXCEEDS_BALANCE', 'no more than the fee can be paid');
select tests.expect_fail($$select public.submit_payment(null, 'e0000000-0000-0000-0000-000000000023',
  (select id from public.payment_methods where key = 'cash'), 10)$$, 'PAYMENT_TARGET', 'a free cancellation has nothing to pay');
do $$ begin
  perform public.submit_payment(null, 'e0000000-0000-0000-0000-000000000021', (select id from public.payment_methods where key = 'cash'), 100);
  perform tests.assert(exists (select 1 from public.payments where booking_id = 'e0000000-0000-0000-0000-000000000021' and status = 'submitted'),
    'the student pays the fee');
end $$;
commit;

-- The person who cancelled sees the fee on screen; notices go to the others
-- on the student's side (guardians) and say how much is due.
do $$ begin
  perform tests.assert(not exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000005'
    and title = 'Late cancellation fee'), 'no notice to the person who cancelled');
end $$;

-- Fee turned off: nothing is charged.
update public.system_settings set value = '0' where key = 'booking.late_cancel_fee_percent';
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform public.cancel_booking('e0000000-0000-0000-0000-000000000024');
  perform tests.assert((select price_myr = 200 and late_fee_percent is null from public.bookings where id = 'e0000000-0000-0000-0000-000000000024'),
    'with the fee at 0 % a late cancellation costs nothing');
end $$;
select tests.expect_fail($$select public.submit_payment(null, 'e0000000-0000-0000-0000-000000000024',
  (select id from public.payment_methods where key = 'cash'), 10)$$, 'PAYMENT_TARGET', 'and there is nothing to pay');
select tests.expect_fail($$select public.waive_late_fee('e0000000-0000-0000-0000-000000000022', 'Family emergency')$$, '42501', 'students cannot waive fees');
commit;
update public.system_settings set value = '50' where key = 'booking.late_cancel_fee_percent';

-- Staff waive a fee.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
set local role authenticated;
select tests.expect_fail($$select public.waive_late_fee('e0000000-0000-0000-0000-000000000021', 'Family emergency')$$,
  'FEE_HAS_PAYMENTS', 'a fee with a payment waiting cannot be waived');
select tests.expect_fail($$select public.waive_late_fee('e0000000-0000-0000-0000-000000000022', '')$$, 'REASON_REQUIRED', 'a waiver needs a reason');
select tests.expect_fail($$select public.waive_late_fee('e0000000-0000-0000-0000-000000000023', 'Family emergency')$$,
  'PAYMENT_TARGET', 'only a lesson with a fee can be waived');
do $$ begin
  perform public.waive_late_fee('e0000000-0000-0000-0000-000000000022', 'Family emergency');
  perform tests.assert((select price_myr = 0 and late_fee_waived_reason = 'Family emergency'
    and late_fee_waived_by = 'a0000000-0000-0000-0000-000000000001' from public.bookings where id = 'e0000000-0000-0000-0000-000000000022'),
    'the waiver is recorded and nothing is due');
  perform tests.assert(tests.noted('a0000000-0000-0000-0000-000000000005', 'booking_cancelled'), 'the student hears about the waiver');
end $$;
select tests.expect_fail($$select public.waive_late_fee('e0000000-0000-0000-0000-000000000022', 'Again')$$, 'PAYMENT_TARGET', 'a fee is waived once');
select tests.expect_fail($$select public.submit_payment(null, 'e0000000-0000-0000-0000-000000000022',
  (select id from public.payment_methods where key = 'cash'), 10, null, null, null, null, true)$$, 'PAYMENT_TARGET', 'a waived fee cannot be paid');
commit;

select 'terms and late fee suite passed' as result;
