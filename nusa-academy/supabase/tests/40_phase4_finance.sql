-- =============================================================================
-- Phase 4 test-suite: package scope, purchases, payments (submit, verify,
-- reject, receipts), refunds, credit adjustments, extensions and expiry,
-- attendance with credit deduction (and corrections), late cancellations,
-- pay-per-lesson payments, coach pay rules, earnings and statements, and who
-- may do what. Uses its own location (b000…04), programmes (c000…05/06) and
-- packages (d000…). People from suite 10: …01 admin, …02 manager, …03 Coach A,
-- …04 Coach B, …05 Sam, …06 Siti, …07 Pat (guardian of junior Jay).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

-- Yesterday at hh:00 (academy time): past lessons for the register.
create function tests.y(p_hour integer) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Asia/Kuala_Lumpur')::date - 1 + make_time(p_hour, 0, 0)) at time zone 'Asia/Kuala_Lumpur';
$$;
create function tests.ym() returns date language sql stable as $$
  select date_trunc('month', (now() at time zone 'Asia/Kuala_Lumpur')::date - 1)::date;
$$;
create function tests.sam() returns uuid language sql stable security definer as $$
  select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000005';
$$;
create function tests.siti() returns uuid language sql stable security definer as $$
  select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000006';
$$;
create function tests.sam_credits() returns integer language sql stable security definer as $$
  select coalesce(sum(cl.credits), 0)::integer from public.credit_ledger cl
  join public.package_purchases pp on pp.id = cl.package_purchase_id
  where pp.student_id = tests.sam() and pp.status = 'active' and pp.expires_at > now();
$$;
create function tests.noted(p_profile uuid, p_type public.notification_type) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.notifications where recipient_id = p_profile and type = p_type);
$$;
create function tests.bal(p_purchase uuid) returns integer language sql stable security definer as $$
  select coalesce(sum(credits), 0)::integer from public.credit_ledger where package_purchase_id = p_purchase;
$$;
-- A past (or soon) lesson created directly, bypassing booking rules.
create function tests.lesson(p_id uuid, p_coach uuid, p_student uuid, p_programme uuid, p_start timestamptz, p_package uuid, p_price numeric)
returns uuid language plpgsql security definer as $$
declare v_session uuid;
begin
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity)
  values (p_coach, 'b0000000-0000-0000-0000-000000000004', p_programme, p_start, p_start + interval '1 hour', 3)
  returning id into v_session;
  insert into public.bookings (id, session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
                               status, method, package_purchase_id, price_myr)
  values (p_id, v_session, p_student, p_coach, 'b0000000-0000-0000-0000-000000000004', p_programme, p_start,
          p_start + interval '1 hour', 'confirmed', 'staff_created', p_package, p_price);
  return v_session;
end $$;
grant execute on all functions in schema tests to authenticated, anon;

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------
insert into public.locations (id, name, slug, address_line1, city, state)
values ('b0000000-0000-0000-0000-000000000004', 'NUSA Phase Four', 'phase-four', '4 Jalan Ujian', 'Shah Alam', 'Selangor');
insert into public.coach_locations (coach_id, location_id)
select id, 'b0000000-0000-0000-0000-000000000004' from public.coaches;
insert into public.programmes (id, name, slug, category, max_participants, default_duration_minutes, base_price_myr) values
  ('c0000000-0000-0000-0000-000000000005', 'P4 Private', 'p4-private', 'private', 1, 60, 200),
  ('c0000000-0000-0000-0000-000000000006', 'P4 Group', 'p4-group', 'group', 3, 60, 80);
insert into public.programme_locations (programme_id, location_id) values
  ('c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000004'),
  ('c0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000004');
insert into public.packages (id, name, audience, price_myr, credits, validity_days, is_active) values
  ('d0000000-0000-0000-0000-000000000001', 'P4 Four Lessons', 'all', 600, 4, 60, true),
  ('d0000000-0000-0000-0000-000000000002', 'P4 Junior Pair', 'junior', 300, 2, 30, true),
  ('d0000000-0000-0000-0000-000000000003', 'P4 Free Trial', 'all', 0, 1, 14, true),
  ('d0000000-0000-0000-0000-000000000004', 'P4 Old Offer', 'all', 100, 1, 30, false);
-- The free trial is for group lessons only (so it never covers the private lessons below).
insert into public.package_programmes (package_id, programme_id) values ('d0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000006');
update public.system_settings set value = '24' where key = 'booking.cancel_window_hours';
update public.system_settings set value = 'true' where key = 'credits.deduct_on_no_show';
update public.system_settings set value = 'true' where key = 'credits.deduct_on_late_cancel';

-- -----------------------------------------------------------------------------
-- 1. Package scope
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach
set local role authenticated;
select tests.expect_fail($$select public.set_package_scope('d0000000-0000-0000-0000-000000000001', '{}', '{}')$$,
  '42501', 'a coach cannot change packages');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (packages.manage)
set local role authenticated;
select public.set_package_scope('d0000000-0000-0000-0000-000000000001',
  array['c0000000-0000-0000-0000-000000000005']::uuid[], array['b0000000-0000-0000-0000-000000000004']::uuid[]);
select public.set_package_scope('d0000000-0000-0000-0000-000000000001',
  array['c0000000-0000-0000-0000-000000000005']::uuid[], '{}');
do $$ begin
  perform tests.assert((select count(*) from public.package_programmes where package_id = 'd0000000-0000-0000-0000-000000000001') = 1
    and not exists (select 1 from public.package_locations where package_id = 'd0000000-0000-0000-0000-000000000001'),
    'package scope is replaced as a whole (programme kept, locations cleared = everywhere)');
end $$;
select public.set_package_scope('d0000000-0000-0000-0000-000000000001', '{}', '{}', array[tests.coach('a0000000-0000-0000-0000-000000000003')]::uuid[]);
do $$ begin
  perform tests.assert((select count(*) from public.package_coaches where package_id = 'd0000000-0000-0000-0000-000000000001') = 1, 'a package can be limited to a coach');
end $$;
select public.set_package_scope('d0000000-0000-0000-0000-000000000001', '{}', '{}');
do $$ begin
  perform tests.assert((select count(*) from public.package_coaches where package_id = 'd0000000-0000-0000-0000-000000000001') = 1, 'leaving the coach list out keeps it');
end $$;
select public.set_package_scope('d0000000-0000-0000-0000-000000000001', '{}', '{}', '{}');
do $$ begin
  perform tests.assert(not exists (select 1 from public.package_coaches where package_id = 'd0000000-0000-0000-0000-000000000001'), 'an empty coach list means every coach');
end $$;
do $$
declare c uuid := tests.coach('a0000000-0000-0000-0000-000000000003'); base numeric;
begin
  base := (select coalesce(pl.price_myr, p.base_price_myr) from public.programmes p
           left join public.programme_locations pl on pl.programme_id = p.id and pl.location_id = 'b0000000-0000-0000-0000-000000000001'
           where p.id = 'c0000000-0000-0000-0000-000000000005');
  perform tests.assert(app_private.lesson_price(c, 'c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001') is not distinct from base,
    'without a coach price the location / base price applies');
  insert into public.coach_prices (coach_id, programme_id, price_myr) values (c, 'c0000000-0000-0000-0000-000000000005', 321);
  perform tests.assert(app_private.lesson_price(c, 'c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001') = 321,
    'a coach price overrides the location price');
  -- Package priced from the coach: 4 lessons x RM 200 less 10% = RM 720; a fixed package ignores the coach.
  update public.coach_prices set price_myr = 200 where coach_id = c and programme_id = 'c0000000-0000-0000-0000-000000000005';
  insert into public.packages (id, name, audience, price_myr, credits, validity_days, price_per_coach, discount_percent)
  values ('d0000000-0000-0000-0000-0000000000f1', 'Per coach', 'all', 999, 4, 90, true, 10);
  update public.packages set coach_price_is_total = false where id = 'd0000000-0000-0000-0000-0000000000f1';
  insert into public.package_programmes (package_id, programme_id) values ('d0000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-000000000005');
  perform tests.assert(app_private.package_price_for('d0000000-0000-0000-0000-0000000000f1', c) = 720, 'a per-coach package is priced from the coach with the discount');
  perform tests.assert(app_private.package_price_for('d0000000-0000-0000-0000-000000000001', c) = (select price_myr from public.packages where id = 'd0000000-0000-0000-0000-000000000001'), 'a fixed package keeps its price');
  update public.packages set coach_price_is_total = true where id = 'd0000000-0000-0000-0000-0000000000f1';
  perform tests.assert(app_private.package_price_for('d0000000-0000-0000-0000-0000000000f1', c) = 180, 'a coach price that is the whole package price is used as it is, less the discount');
  update public.packages set coach_price_is_total = false where id = 'd0000000-0000-0000-0000-0000000000f1';
  delete from public.coach_prices where coach_id = c and programme_id = 'c0000000-0000-0000-0000-000000000005';
  perform tests.assert(app_private.package_price_for('d0000000-0000-0000-0000-0000000000f1', c) = round(200 * 4 * 0.9, 0), 'without a coach price the programme price is used');
  delete from public.packages where id = 'd0000000-0000-0000-0000-0000000000f1';
  insert into public.coach_prices (coach_id, programme_id, price_myr) values (c, 'c0000000-0000-0000-0000-000000000006', 999);
  perform tests.assert(app_private.lesson_price(c, 'c0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000004') is distinct from 999,
    'group lessons use the academy price, not a coach price');
  delete from public.coach_prices;
end $$;
select public.set_package_scope('d0000000-0000-0000-0000-000000000001',
  array['c0000000-0000-0000-0000-000000000005']::uuid[], '{}');
commit;

-- -----------------------------------------------------------------------------
-- 2. Purchases
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001', p_terms_version_id => tests.terms());
  perform tests.assert((select status = 'pending_payment' and price_myr = 600 and credits_total = 4 and package_name = 'P4 Four Lessons'
                        and starts_at is null from public.package_purchases where id = v), 'a purchase waits for payment with a snapshot');
  perform tests.assert(tests.bal(v) = 0, 'no credits before payment');
  -- remember it for later sections
  perform set_config('tests.p1', v::text, false);
end $$;
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000001', p_terms_version_id => tests.terms())$$,
  'PURCHASE_PENDING', 'the same package cannot wait for payment twice');
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000002', p_terms_version_id => tests.terms())$$,
  'STUDENT_AUDIENCE', 'adults cannot buy junior packages');
select tests.expect_fail($$select public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000004', p_terms_version_id => tests.terms())$$,
  'PACKAGE_UNAVAILABLE', 'a package that is off sale cannot be bought');
select tests.expect_fail($$select public.purchase_package(tests.jay(), 'd0000000-0000-0000-0000-000000000002', p_terms_version_id => tests.terms())$$,
  '42501', 'a student cannot buy for someone else');
select tests.expect_fail($$insert into public.package_purchases (student_id, package_id, package_name, price_myr, credits_total)
  values (tests.sam(), 'd0000000-0000-0000-0000-000000000001', 'x', 0, 99)$$, '42501', 'purchases cannot be written directly');
do $$
declare v uuid;
begin
  v := public.purchase_package(tests.sam(), 'd0000000-0000-0000-0000-000000000003', p_terms_version_id => tests.terms());
  perform tests.assert((select status = 'active' and expires_at > now() + interval '13 days' from public.package_purchases where id = v)
    and tests.bal(v) = 1, 'a free package starts at once');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat for Jay
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.purchase_package(tests.jay(), 'd0000000-0000-0000-0000-000000000002', p_terms_version_id => tests.terms());
  perform tests.assert((select student_id from public.package_purchases where id = v) = tests.jay(), 'a guardian buys for a junior');
  perform public.cancel_purchase(v, 'Changed my mind');
  perform tests.assert((select status from public.package_purchases where id = v) = 'cancelled', 'an unpaid purchase can be withdrawn');
  perform tests.expect_fail(format('select public.cancel_purchase(%L, null)', v), 'PURCHASE_NOT_PENDING', 'it cannot be cancelled twice');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach
set local role authenticated;
select tests.expect_fail($$select public.sell_package(tests.siti(), 'd0000000-0000-0000-0000-000000000001')$$, '42501', 'a coach cannot sell packages');
do $$ begin
  perform tests.assert(not exists (select 1 from public.package_purchases), 'a coach sees no purchases (prices)');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager sells
set local role authenticated;
select tests.expect_fail($$select public.sell_package(tests.siti(), 'd0000000-0000-0000-0000-000000000001', 500)$$,
  'REASON_REQUIRED', 'a different price needs a reason');
do $$
declare v uuid;
begin
  v := public.sell_package(tests.siti(), 'd0000000-0000-0000-0000-000000000001', 550, true, 'Loyalty discount');
  perform tests.assert((select status = 'active' and price_myr = 550 and created_by = 'a0000000-0000-0000-0000-000000000002'
                        from public.package_purchases where id = v) and tests.bal(v) = 4, 'staff can sell at another price and start it now (pay later)');
  perform tests.assert((select outstanding_myr from public.purchase_balances where package_purchase_id = v) = 550, 'the unpaid amount shows as outstanding');
  perform set_config('tests.p2', v::text, false);
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 3. Payments
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam pays
set local role authenticated;
do $$
declare
  p1 uuid := current_setting('tests.p1')::uuid;
  bank uuid := (select id from public.payment_methods where key = 'bank_transfer');
  online uuid := (select id from public.payment_methods where key = 'online');
  rcpt text := tests.sam()::text || '/' || gen_random_uuid()::text || '.jpg';
  v uuid;
begin
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 400, null, %L)', p1, bank, rcpt), 'REFERENCE_REQUIRED', 'bank transfers need a reference');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 400, %L)', p1, bank, 'DN-1'), 'RECEIPT_REQUIRED', 'bank transfers need a receipt');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 400, %L, %L)', p1, bank, 'DN-1', tests.siti()::text || '/' || gen_random_uuid() || '.jpg'),
    'RECEIPT_INVALID', 'a receipt must be in the payer''s own folder');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 700, %L, %L)', p1, bank, 'DN-1', rcpt), 'PAYMENT_EXCEEDS_BALANCE', 'cannot pay more than the price');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 400, %L, %L)', p1, online, 'DN-1', rcpt), 'METHOD_UNAVAILABLE', 'online payments only come from the gateway');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 400, %L, %L, null, null, true)', p1, bank, 'DN-1', rcpt), '42501', 'a payer cannot verify');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 100, %L, %L)', current_setting('tests.p2'), bank, 'DN-1', rcpt), '42501', 'cannot pay for another student');
  perform tests.expect_fail(format('select public.submit_payment(%L, %L, %L, 100, %L, %L)', p1, gen_random_uuid(), bank, 'DN-1', rcpt), 'PAYMENT_TARGET', 'a payment is for one thing');
  v := public.submit_payment(p1, null, bank, 400, 'DN-1', rcpt, (now() at time zone 'Asia/Kuala_Lumpur')::date);
  perform tests.assert((select status = 'submitted' and receipt_number is null and submitted_by = auth.uid() from public.payments where id = v),
    'a payer''s proof is stored as submitted');
  perform tests.assert((select status from public.package_purchases where id = p1) = 'pending_payment', 'the package waits until verified');
  perform tests.expect_fail(format('select public.verify_payment(%L)', v), '42501', 'a payer cannot verify');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 250, %L, %L)', p1, bank, 'DN-2', rcpt), 'PAYMENT_EXCEEDS_BALANCE',
    'money waiting for verification counts against the balance');
  perform set_config('tests.pay1', v::text, false);
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.payments where student_id = tests.sam()), 'students see only their own payments');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager verifies
set local role authenticated;
do $$
declare r text;
begin
  r := public.verify_payment(current_setting('tests.pay1')::uuid);
  perform tests.assert(r ~ '^NUSA-[0-9]{4}-[0-9]+$', 'verification issues a receipt number');
  perform tests.assert((select status = 'verified' and verified_by = auth.uid() and receipt_number = r from public.payments
                        where id = current_setting('tests.pay1')::uuid), 'payment verified by the manager');
  perform tests.assert((select status from public.package_purchases where id = current_setting('tests.p1')::uuid) = 'pending_payment',
    'a part payment does not start the package');
  perform tests.expect_fail(format('select public.verify_payment(%L)', current_setting('tests.pay1')), 'PAYMENT_NOT_PENDING', 'cannot verify twice');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$ begin
  perform set_config('tests.pay2', public.submit_payment(current_setting('tests.p1')::uuid, null,
    (select id from public.payment_methods where key = 'bank_transfer'), 200, 'DN-2',
    tests.sam()::text || '/' || gen_random_uuid() || '.png')::text, false);
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'payment_verified'),
    'the payer is told the payment was verified');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
select tests.expect_fail(format('select public.reject_payment(%L, %L)', current_setting('tests.pay2'), ''), 'REASON_REQUIRED', 'rejecting needs a reason');
select public.reject_payment(current_setting('tests.pay2')::uuid, 'Amount not in our account');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$ begin
  perform tests.assert((select status = 'rejected' and rejection_reason = 'Amount not in our account' from public.payments
                        where id = current_setting('tests.pay2')::uuid), 'a rejected payment shows the reason');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'payment_rejected'),
    'the payer is told about the rejection');
  perform set_config('tests.pay3', public.submit_payment(current_setting('tests.p1')::uuid, null,
    (select id from public.payment_methods where key = 'bank_transfer'), 200, 'DN-3',
    tests.sam()::text || '/' || gen_random_uuid() || '.pdf')::text, false);
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
declare p1 uuid := current_setting('tests.p1')::uuid;
begin
  perform public.verify_payment(current_setting('tests.pay3')::uuid);
  perform tests.assert((select status = 'active' and starts_at is not null and expires_at > now() + interval '59 days'
                        from public.package_purchases where id = p1), 'paid in full: the package starts');
  perform tests.assert(tests.bal(p1) = 4 and (select credits_remaining from public.package_balances where package_purchase_id = p1) = 4,
    'credits are added once, through the ledger');
  perform tests.assert((select outstanding_myr from public.purchase_balances where package_purchase_id = p1) = 0, 'nothing outstanding');
  perform tests.expect_fail(format('select public.submit_payment(%L, null, %L, 10)', p1, (select id from public.payment_methods where key = 'cash')),
    'NOTHING_TO_PAY', 'a paid package takes no more payments');
  perform tests.expect_fail(format('select public.cancel_purchase(%L)', p1), 'PURCHASE_NOT_PENDING', 'a started package cannot be cancelled');
  -- Cash at the counter, verified in the same step.
  perform set_config('tests.pay4', public.submit_payment(current_setting('tests.p2')::uuid, null,
    (select id from public.payment_methods where key = 'cash'), 550, null, null, null, 'Paid at the counter', true)::text, false);
  perform tests.assert((select status = 'verified' and receipt_number is not null from public.payments where id = current_setting('tests.pay4')::uuid),
    'staff record and verify cash in one step');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$ begin
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = auth.uid() and title like 'Package ready%'),
    'the student is told the package is ready');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 4. Attendance and credits
-- -----------------------------------------------------------------------------
-- Owner creates past lessons: Sam with Coach A (private, using P1) at 08:00,
-- 09:00, 10:00, 11:00; Siti with Coach B (group, pay-per-lesson) at 08:00;
-- Sam at 12:00 booked before he had a package; a lesson tomorrow.
select tests.lesson('e0000000-0000-0000-0000-000000000001', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
  'c0000000-0000-0000-0000-000000000005', tests.y(8), current_setting('tests.p1')::uuid, null);
select tests.lesson('e0000000-0000-0000-0000-000000000002', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
  'c0000000-0000-0000-0000-000000000005', tests.y(9), current_setting('tests.p1')::uuid, null);
select tests.lesson('e0000000-0000-0000-0000-000000000003', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
  'c0000000-0000-0000-0000-000000000005', tests.y(10), current_setting('tests.p1')::uuid, null);
select tests.lesson('e0000000-0000-0000-0000-000000000004', tests.coach('a0000000-0000-0000-0000-000000000004'), tests.siti(),
  'c0000000-0000-0000-0000-000000000006', tests.y(8), null, 80);
select tests.lesson('e0000000-0000-0000-0000-000000000005', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
  'c0000000-0000-0000-0000-000000000005', tests.y(12), null, 200);
select tests.lesson('e0000000-0000-0000-0000-000000000006', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
  'c0000000-0000-0000-0000-000000000005', now() + interval '2 days', null, 200);

begin;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- Coach B: not her lesson
set local role authenticated;
select tests.expect_fail($$select public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'present')$$, '42501', 'a coach marks only own lessons');
rollback;
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail($$select public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'present')$$, '42501', 'students cannot take attendance');
select tests.expect_fail($$insert into public.booking_attendance (booking_id, status) values ('e0000000-0000-0000-0000-000000000001', 'present')$$,
  '42501', 'attendance cannot be written directly');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A
set local role authenticated;
select tests.expect_fail($$select public.mark_attendance('e0000000-0000-0000-0000-000000000006', 'present')$$, 'ATTENDANCE_TOO_EARLY',
  'future lessons cannot be marked');
do $$
declare r jsonb; p1 uuid := current_setting('tests.p1')::uuid;
begin
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'present', 'Good session');
  perform tests.assert((r ->> 'charged')::boolean and (r ->> 'credits_left')::int = 3, 'present: one credit used');
  perform tests.assert((select status from public.bookings where id = 'e0000000-0000-0000-0000-000000000001') = 'completed', 'booking completed');
  perform tests.assert((select s.status = 'completed' and s.completed_at is not null from public.lesson_sessions s
                        join public.bookings b on b.session_id = s.id where b.id = 'e0000000-0000-0000-0000-000000000001'), 'session completed');
  perform tests.assert((select status = 'present' and credit_deducted and checked_in_at is not null and marked_by = auth.uid()
                        from public.booking_attendance where booking_id = 'e0000000-0000-0000-0000-000000000001'), 'attendance recorded');

  r := public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'excused');
  perform tests.assert(not (r ->> 'charged')::boolean and tests.bal(p1) = 4, 'changed to excused: the credit comes back');
  perform tests.assert((select status from public.bookings where id = 'e0000000-0000-0000-0000-000000000001') = 'no_show', 'excused is not a completed lesson');
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'late');
  perform tests.assert((r ->> 'charged')::boolean and tests.bal(p1) = 3, 'changed back to late: charged again (once)');

  r := public.mark_attendance('e0000000-0000-0000-0000-000000000002', 'absent');
  perform tests.assert((r ->> 'charged')::boolean and tests.bal(p1) = 2, 'no-show uses a credit when the academy charges no-shows');
  perform tests.assert(tests.noted('a0000000-0000-0000-0000-000000000005', 'credits_low'),
    'the student is warned when credits run low');
end $$;
commit;

update public.system_settings set value = 'false' where key = 'credits.deduct_on_no_show';
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000003', 'absent');
  perform tests.assert(not (r ->> 'charged')::boolean and tests.bal(current_setting('tests.p1')::uuid) = 2,
    'no-shows are free when the setting is off');
  -- Booked as pay-per-lesson before buying: attendance uses the package now held.
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000005', 'present');
  perform tests.assert((r ->> 'charged')::boolean and tests.bal(current_setting('tests.p1')::uuid) = 1, 'a package bought later covers the lesson');
  perform tests.assert((select package_purchase_id = current_setting('tests.p1')::uuid and price_myr is null
                        from public.bookings where id = 'e0000000-0000-0000-0000-000000000005'), 'the booking now points at that package');
end $$;
commit;
update public.system_settings set value = 'true' where key = 'credits.deduct_on_no_show';

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (attendance.manage) marks Coach B's group lesson
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000004', 'present');
  perform tests.assert(not (r ->> 'charged')::boolean, 'no package: nothing to deduct');
  perform tests.assert((select price_myr from public.bookings where id = 'e0000000-0000-0000-0000-000000000004') = 80, 'the lesson price stays to pay');
end $$;
commit;

-- Pay-per-lesson payment.
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$
declare cash uuid := (select id from public.payment_methods where key = 'cash');
begin
  perform tests.expect_fail(format('select public.submit_payment(null, %L, %L, 90)', 'e0000000-0000-0000-0000-000000000004', cash),
    'PAYMENT_EXCEEDS_BALANCE', 'a lesson payment cannot exceed its price');
  perform tests.expect_fail(format('select public.submit_payment(null, %L, %L, 80)', 'e0000000-0000-0000-0000-000000000001', cash),
    '42501', 'cannot pay for someone else''s lesson');
  perform set_config('tests.pay5', public.submit_payment(null, 'e0000000-0000-0000-0000-000000000004', cash, 80, null, null, null, 'Paid coach')::text, false);
  perform tests.assert((select booking_id from public.payments where id = current_setting('tests.pay5')::uuid) = 'e0000000-0000-0000-0000-000000000004',
    'a pay-per-lesson payment is linked to the lesson');
end $$;
commit;

-- Ledger guards (even the owner cannot break them).
select tests.expect_fail($$insert into public.credit_ledger (package_purchase_id, booking_id, entry_type, credits)
  values (current_setting('tests.p1')::uuid, 'e0000000-0000-0000-0000-000000000001', 'lesson_deduction', -1)$$,
  'LEDGER_BOOKING_CONFLICT', 'a lesson is never charged twice');
select tests.expect_fail($$insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason)
  values (current_setting('tests.p1')::uuid, 'adjustment', -5, 'test')$$, 'CREDITS_NEGATIVE', 'a package never goes below zero');

-- Late cancellation by the student uses a credit.
do $$
declare v_session uuid;
begin
  v_session := tests.lesson('e0000000-0000-0000-0000-000000000007', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', now() + interval '3 hours', current_setting('tests.p1')::uuid, null);
end $$;
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.cancel_booking('e0000000-0000-0000-0000-000000000007');
  perform tests.assert((r ->> 'late')::boolean, 'cancelling 3 hours before is late');
  perform tests.assert(tests.bal(current_setting('tests.p1')::uuid) = 0
    and exists (select 1 from public.credit_ledger where booking_id = 'e0000000-0000-0000-0000-000000000007' and reason = 'Late cancellation'),
    'a late cancellation uses the credit');
  perform tests.assert((select status from public.package_purchases where id = current_setting('tests.p1')::uuid) = 'exhausted',
    'a package with no credits left is exhausted');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 5. Credit adjustments, extensions, expiry, credit counts
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager has no credits.adjust
set local role authenticated;
select tests.expect_fail(format('select public.adjust_credits(%L, 1, %L)', current_setting('tests.p1'), 'Goodwill'), '42501',
  'adjusting credits needs credits.adjust');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- admin
set local role authenticated;
do $$
declare p1 uuid := current_setting('tests.p1')::uuid;
begin
  perform tests.expect_fail(format('select public.adjust_credits(%L, 2, %L)', p1, ''), 'REASON_REQUIRED', 'an adjustment needs a reason');
  perform tests.assert(public.adjust_credits(p1, 2, 'Rain-out last week') = 2, 'adjust adds credits');
  perform tests.assert((select status from public.package_purchases where id = p1) = 'active', 'credits back: active again');
  perform tests.expect_fail(format('select public.adjust_credits(%L, -5, %L)', p1, 'Too many'), 'CREDITS_NEGATIVE', 'cannot remove more than is left');
  perform tests.expect_fail(format('select public.extend_package(%L, current_date - 1, %L)', p1, 'Holiday'), 'EXPIRY_NOT_LATER', 'an extension must be later');
  perform public.extend_package(p1, current_date + 120, 'Injury break');
  perform tests.assert((select expires_at > now() + interval '119 days' from public.package_purchases where id = p1), 'package extended');
end $$;
commit;

-- Expiry: P1 runs out of time with one lesson booked before the expiry date.
do $$ begin
  perform tests.lesson('e0000000-0000-0000-0000-000000000008', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
    'c0000000-0000-0000-0000-000000000005', tests.y(14), current_setting('tests.p1')::uuid, null);
  update public.package_purchases set starts_at = now() - interval '30 days', expires_at = now() - interval '1 minute' where id = current_setting('tests.p1')::uuid;
end $$;
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
declare p1 uuid := current_setting('tests.p1')::uuid;
begin
  perform tests.assert(public.run_package_expiry() >= 1, 'expiry runs');
  perform tests.assert((select status from public.package_purchases where id = p1) = 'expired', 'package expired');
  perform tests.assert(tests.bal(p1) = 1, 'credits expire except the one promised to a lesson before the expiry');
end $$;
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare r jsonb;
begin
  r := public.mark_attendance('e0000000-0000-0000-0000-000000000008', 'present');
  perform tests.assert((r ->> 'charged')::boolean and tests.bal(current_setting('tests.p1')::uuid) = 0,
    'a lesson before the expiry is still charged to the expired package');
end $$;
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
declare p1 uuid := current_setting('tests.p1')::uuid;
begin
  perform public.extend_package(p1, current_date + 30, 'Approved by head coach');
  perform tests.assert((select status from public.package_purchases where id = p1) = 'active' and tests.bal(p1) = 1,
    'extending an expired package brings back the expired credits');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A sees Sam's credit count, no prices
set local role authenticated;
do $$ begin
  perform tests.assert((select credits_left from public.student_credits(array[tests.sam()])) = tests.sam_credits()
    and tests.sam_credits() > 0, 'coach sees the student''s credits left');
  perform tests.assert(not exists (select 1 from public.package_purchases), 'coach still cannot read purchases');
end $$;
rollback;
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti cannot see Sam's
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.student_credits(array[tests.sam()])), 'students cannot see others'' credits');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 6. Refunds
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager has no refunds.manage
set local role authenticated;
select tests.expect_fail(format('select public.record_refund(%L, 50, %L)', current_setting('tests.pay4'), 'Moving away'), '42501', 'refunds need refunds.manage');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
do $$
declare
  pay4 uuid := current_setting('tests.pay4')::uuid;
  p2 uuid := current_setting('tests.p2')::uuid;
begin
  perform tests.expect_fail(format('select public.record_refund(%L, 10, %L)', current_setting('tests.pay2'), 'x x x'), 'PAYMENT_NOT_REFUNDABLE',
    'a rejected payment cannot be refunded');
  perform tests.expect_fail(format('select public.record_refund(%L, 600, %L)', pay4, 'Too much'), 'REFUND_EXCEEDS_PAYMENT', 'refund cannot exceed the payment');
  perform tests.expect_fail(format('select public.record_refund(%L, 100, %L)', pay4, ''), 'REASON_REQUIRED', 'a refund needs a reason');
  perform public.record_refund(pay4, 150, 'One lesson not needed', 1);
  perform tests.assert((select status from public.payments where id = pay4) = 'partially_refunded', 'part refund recorded');
  perform tests.assert(tests.bal(p2) = 3, 'the refunded lesson credit is removed');
  perform public.record_refund(pay4, 400, 'Moving overseas', 3, (select id from public.payment_methods where key = 'bank_transfer'), 'IBG-77');
  perform tests.assert((select status from public.payments where id = pay4) = 'refunded', 'refunded in full');
  perform tests.assert((select status from public.package_purchases where id = p2) = 'refunded', 'package refunded when all money and credits are returned');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti sees her refunds
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.refunds) = 2, 'the student sees refunds on her payments');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = auth.uid() and title = 'Refund processed'),
    'the student is told about the refund');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 7. Coach pay
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach cannot set own pay
set local role authenticated;
select tests.expect_fail($$insert into public.coach_pay_rules (rule_type, amount_myr) values ('per_lesson_fixed', 999)$$, '42501',
  'a coach cannot write pay rules');
do $$ begin
  -- Before any rule: the attended lessons have a zero line that says so.
  perform tests.assert(exists (select 1 from public.coach_earnings where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')
                               and amount_myr = 0 and calculation like 'No pay rule%'), 'lessons without a pay rule are flagged');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- admin sets rules
set local role authenticated;
-- Rules start on the first of the lessons' month (a rule only covers lessons from its start date).
insert into public.coach_pay_rules (rule_type, amount_myr, description, effective_from) values ('per_lesson_fixed', 50, 'Academy default', tests.ym());
insert into public.coach_pay_rules (coach_id, programme_id, rule_type, percentage, effective_from)
values (tests.coach('a0000000-0000-0000-0000-000000000003'), 'c0000000-0000-0000-0000-000000000005', 'percentage', 60, tests.ym());
insert into public.coach_pay_rules (coach_id, programme_id, rule_type, amount_myr, priority, effective_from)
values (tests.coach('a0000000-0000-0000-0000-000000000004'), 'c0000000-0000-0000-0000-000000000006', 'group_per_student', 30, 50, tests.ym());
do $$
declare
  a uuid := tests.coach('a0000000-0000-0000-0000-000000000003');
  b uuid := tests.coach('a0000000-0000-0000-0000-000000000004');
  st uuid;
  e uuid;
begin
  perform tests.assert(not exists (select 1 from public.coach_pay_rules where approved_at is null), 'rules are approved when staff save them');
  perform tests.assert(public.calculate_coach_earnings(a, tests.ym()) >= 4, 'recalculation runs over the month');
  perform tests.assert((select amount_myr = 90 and basis_myr = 150 and calculation = '60% × RM 150.00' from public.coach_earnings e
                        join public.bookings bk on bk.session_id = e.session_id
                        where bk.id = 'e0000000-0000-0000-0000-000000000001' and e.status = 'pending'),
    'percentage rule: 60% of the lesson value (package price per credit)');
  perform tests.assert(not exists (select 1 from public.coach_earnings e join public.bookings bk on bk.session_id = e.session_id
                                   where bk.id = 'e0000000-0000-0000-0000-000000000003'), 'a free no-show earns nothing');
  perform tests.assert((select count(*) from public.coach_earnings e join public.bookings bk on bk.session_id = e.session_id
                        where bk.id = 'e0000000-0000-0000-0000-000000000002') = 1, 'a charged no-show is paid');
  perform public.calculate_coach_earnings(b, tests.ym());
  perform tests.assert((select amount_myr = 30 and booking_id = 'e0000000-0000-0000-0000-000000000004' and calculation = 'RM 30.00 per student'
                        from public.coach_earnings e where e.coach_id = b and e.status = 'pending'), 'per-student rule pays per student');

  st := public.generate_coach_statement(a, tests.ym());
  perform tests.assert((select status = 'draft' and lesson_count = 4 and total_myr = 360 from public.coach_statements where id = st),
    'draft statement totals the month (4 paid lessons × RM 90)');
  e := (select e2.id from public.coach_earnings e2 join public.bookings bk on bk.session_id = e2.session_id
        where bk.id = 'e0000000-0000-0000-0000-000000000002');
  perform tests.expect_fail(format('select public.adjust_earning(%L, 100, %L)', e, ''), 'REASON_REQUIRED', 'a pay change needs a reason');
  perform public.adjust_earning(e, 45, 'No-show: half pay');
  perform tests.assert((select total_myr from public.coach_statements where id = st) = 315, 'the statement total follows the change');
  perform public.generate_coach_statement(a, tests.ym());
  perform tests.assert((select amount_myr from public.coach_earnings where id = e) = 45, 'a line changed by hand survives recalculation');
  perform set_config('tests.st', st::text, false);
  perform tests.expect_fail(format('select public.mark_statement_paid(%L)', st), 'STATEMENT_NOT_APPROVED', 'approve before paying');
  perform tests.expect_fail(format('select public.generate_coach_statement(%L, %L)', a, (tests.ym() + interval '2 months')::date), 'STATEMENT_FUTURE',
    'no statements for future months');
  perform tests.expect_fail(format('select public.approve_coach_statement(%L)',
    public.generate_coach_statement(b, (tests.ym() - interval '3 months')::date)), 'STATEMENT_EMPTY', 'an empty statement cannot be approved');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager: finance.view but not coach_pay.manage
set local role authenticated;
do $$ begin
  perform tests.assert(exists (select 1 from public.coach_statements where id = current_setting('tests.st')::uuid), 'manager can read statements');
  perform tests.expect_fail(format('select public.approve_coach_statement(%L)', current_setting('tests.st')), '42501', 'manager cannot approve pay');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- Coach B cannot see Coach A's pay
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.coach_statements where id = current_setting('tests.st')::uuid), 'coaches see only their own statements');
  perform tests.assert(not exists (select 1 from public.coach_earnings where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')),
    'coaches see only their own earnings');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
do $$
declare st uuid := current_setting('tests.st')::uuid;
begin
  perform public.approve_coach_statement(st);
  perform tests.assert((select status = 'approved' and approved_by = auth.uid() from public.coach_statements where id = st), 'statement approved');
  perform tests.assert(not exists (select 1 from public.coach_earnings where statement_id = st and status <> 'approved'), 'its lines are approved');
  perform tests.expect_fail(format('select public.generate_coach_statement(%L, %L)', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.ym()),
    'STATEMENT_LOCKED', 'an approved statement is not rebuilt');
  perform tests.expect_fail($q$select public.mark_attendance('e0000000-0000-0000-0000-000000000001', 'absent')$q$, 'ATTENDANCE_LOCKED',
    'attendance is locked once pay is approved');
  perform public.mark_statement_paid(st, 'Bank transfer 30th');
  perform tests.assert((select status = 'paid' and paid_at is not null from public.coach_statements where id = st)
    and not exists (select 1 from public.coach_earnings where statement_id = st and status <> 'paid'), 'statement and lines paid');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A sees own statement and the notice
set local role authenticated;
do $$ begin
  perform tests.assert((select status from public.coach_statements where id = current_setting('tests.st')::uuid) = 'paid', 'coach sees own statement');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = auth.uid() and title = 'Pay statement paid'), 'coach is told');
  perform tests.expect_fail($q$insert into public.coach_statements (coach_id, period_month) values (tests.coach('a0000000-0000-0000-0000-000000000003'), '2026-01-01')$q$,
    '42501', 'statements cannot be written directly');
end $$;
rollback;

-- Audit trail
do $$ begin
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'payments' and actor_id = 'a0000000-0000-0000-0000-000000000002'),
    'payment verification is audited with who did it');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'credit_ledger'), 'credit movements are audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'refunds'), 'refunds are audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'coach_statements' and actor_id = 'a0000000-0000-0000-0000-000000000001'),
    'statement approval is audited');
end $$;

select 'phase 4 suite: OK' as result;
