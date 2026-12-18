-- Package credits: reserve / release / consume, idempotency, no negative balances, ledger integrity.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  locA uuid := '00000000-0000-0000-0000-000000000001';
  locB uuid := '00000000-0000-0000-0000-000000000002';
  lt uuid := '00000000-0000-0000-0000-0000000000a1';
  pk uuid := '00000000-0000-0000-0000-0000000000b1';
  cp public.client_packages; cp2 public.client_packages; b public.bookings; b2 public.bookings; n int;
  r record;
begin
  -- ---------- assign
  perform test.as_user(alice);
  perform test.throws('client cannot assign themselves a package', format('select public.assign_package(%L,%L)', alice, pk), '42501');
  perform test.reset();
  perform test.as_user(coach);
  perform test.throws('cannot assign to a pending/unknown client', format('select public.assign_package(%L,%L)', '00000000-0000-0000-0000-0000000000ca', pk), '22023');
  cp := public.assign_package(alice, pk);
  perform test.eq('package snapshot name', cp.name, '5-lesson package');
  perform test.eq('credits granted', cp.total_credits, 5);
  perform test.eq('expiry = purchase + validity', cp.expires_at::date, (cp.purchased_at + interval '180 days')::date);
  perform test.eq('grant written to the ledger', (select count(*)::int from public.credit_transactions where client_package_id = cp.id and type = 'grant'), 1);
  perform test.reset();

  -- ---------- instant package booking reserves a credit
  perform test.as_user(alice);
  b := public.create_booking(null, lt, locA, test.slot(5, '08:00'), 'package');
  perform test.eq('booking linked to the package', b.client_package_id, cp.id);
  perform test.eq('1 credit reserved', (select reserved_credits from public.client_packages where id = cp.id), 1);
  perform test.eq('available = 4', (select total_credits - reserved_credits - used_credits from public.client_packages where id = cp.id), 4);
  perform test.reset();

  -- idempotency: calling the reservation again changes nothing
  perform app_private.reserve_for_booking(b.id);
  perform app_private.reserve_for_booking(b.id);
  perform test.eq('re-reserving never double-deducts', (select reserved_credits from public.client_packages where id = cp.id), 1);
  perform test.eq('one reserve line in the ledger', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'reserve'), 1);
  perform test.throws('DB refuses a duplicate reserve line', format($f$insert into public.credit_transactions (client_package_id,client_id,booking_id,type,delta_reserved,available_after) values (%L,%L,%L,'reserve',1,3)$f$, cp.id, alice, b.id), '23505');

  -- ---------- cancel releases the credit (once)
  perform test.as_user(coach);
  perform public.cancel_booking(b.id, 'Coach unwell');
  perform public.cancel_booking(b.id);
  perform test.eq('credit released on cancel', (select reserved_credits from public.client_packages where id = cp.id), 0);
  perform test.eq('nothing consumed', (select used_credits from public.client_packages where id = cp.id), 0);
  perform test.eq('exactly one release line', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'release'), 1);
  perform test.reset();
  perform app_private.settle_reservation(b.id, 'release', 'retry');
  perform app_private.settle_reservation(b.id, 'consume', 'cannot consume after release');
  perform test.eq('a released booking can never be consumed', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'consume'), 0);
  perform test.eq('still exactly one release', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'release'), 1);

  -- ---------- consume on completion (once), also for no-show
  perform test.as_user(coach);
  b := public.create_booking(alice, lt, locA, now() - interval '3 days', 'package');
  b2 := public.create_booking(alice, lt, locA, now() - interval '2 days', 'package');
  perform test.eq('2 reserved before completion', (select reserved_credits from public.client_packages where id = cp.id), 2);
  perform public.complete_booking(b.id);
  perform public.complete_booking(b.id);
  perform test.eq('completion consumes one credit', (select used_credits from public.client_packages where id = cp.id), 1);
  perform test.eq('reservation turned into usage', (select reserved_credits from public.client_packages where id = cp.id), 1);
  perform test.eq('double completion does not deduct twice', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'consume'), 1);
  perform public.complete_booking(b2.id, 'no_show');
  perform test.eq('no-show also consumes the credit', (select used_credits from public.client_packages where id = cp.id), 2);
  perform test.eq('no reservation left', (select reserved_credits from public.client_packages where id = cp.id), 0);
  perform test.reset();

  -- ---------- late cancellation: coach may forfeit the credit
  perform test.as_user(coach);
  b := public.create_booking(alice, lt, locA, test.slot(5, '08:00'), 'package');
  perform public.cancel_booking(b.id, 'Late cancellation', true);
  perform test.eq('forfeited credit counts as used', (select used_credits from public.client_packages where id = cp.id), 3);
  perform test.eq('forfeit recorded as consume', (select count(*)::int from public.credit_transactions where booking_id = b.id and type = 'consume'), 1);
  perform test.reset();

  -- ---------- approval-mode package booking reserves at confirmation
  perform test.as_user(alice);
  b := public.create_booking(null, lt, locB, test.slot(6, '08:00'), 'package');
  perform test.eq('pending package booking reserves nothing yet', (select reserved_credits from public.client_packages where id = cp.id), 0);
  perform test.reset();
  perform test.as_user(coach);
  b := public.confirm_booking(b.id);
  perform test.eq('credit reserved at confirmation', (select reserved_credits from public.client_packages where id = cp.id), 1);
  perform test.eq('booking now linked to the package', b.client_package_id, cp.id);
  perform public.confirm_booking(b.id);
  perform test.eq('confirming twice does not double-reserve', (select reserved_credits from public.client_packages where id = cp.id), 1);

  -- ---------- running out of credit
  perform public.adjust_credits(cp.id, -1, 'Correction');   -- total 4: used 3 + reserved 1 => available 0
  perform test.eq('available can reach zero', (select total_credits - reserved_credits - used_credits from public.client_packages where id = cp.id), 0);
  perform test.throws('cannot adjust below used+reserved (never negative)', format('select public.adjust_credits(%L,-1,%L)', cp.id, 'Oops'), '23514');
  perform test.throws('adjustment needs a reason', format('select public.adjust_credits(%L,1,%L)', cp.id, '  '), '22023');
  perform test.throws('zero adjustment refused', format('select public.adjust_credits(%L,0,%L)', cp.id, 'x'), '22023');
  perform test.throws('cannot cancel a package that has reservations', format('select public.cancel_client_package(%L)', cp.id), 'P0001');
  perform test.reset();

  perform test.as_user(alice);
  n := (select count(*)::int from public.bookings);
  perform test.throws('no credit: package booking refused', format('select public.create_booking(null,%L,%L,%L,%L)', lt, locA, test.slot(7, '08:00'), 'package'), 'P0001');
  perform test.eq('failed booking leaves nothing behind (atomic)', (select count(*)::int from public.bookings), n);
  perform test.reset();
  perform test.as_user(coach);
  b2 := public.create_booking(alice, lt, locB, test.slot(8, '08:00'), 'pay_per_lesson');
  perform test.eq('pay-per-lesson needs no credit', b2.client_package_id is null, true);
  perform test.reset();
  perform test.as_user(alice);
  b2 := public.create_booking(null, lt, locB, test.slot(9, '08:00'), 'package');   -- pending: allowed, nothing reserved
  perform test.reset();
  perform test.as_user(coach);
  perform test.throws('confirming a package booking without credit fails', format('select public.confirm_booking(%L)', b2.id), 'P0001');
  perform test.eq('...and the booking stays pending', (select status::text from public.bookings where id = b2.id), 'pending');
  b2 := public.confirm_booking(b2.id, 'pay_per_lesson');
  perform test.eq('coach can confirm it as pay-per-lesson instead', b2.status::text || ':' || b2.payment_mode::text, 'confirmed:pay_per_lesson');
  perform test.reset();

  -- ---------- an expired package is never charged
  perform test.as_user(coach);
  cp2 := public.assign_package(bob, pk, now() - interval '200 days');   -- expired 20 days ago
  perform test.reset();
  perform test.as_user(bob);
  perform test.throws('expired package cannot be used', format('select public.create_booking(null,%L,%L,%L,%L)', lt, locA, test.slot(7, '08:00'), 'package'), 'P0001');
  perform test.reset();

  -- ---------- cancelled packages cannot be used
  perform test.as_user(coach);
  cp2 := public.assign_package(bob, pk);
  cp2 := public.cancel_client_package(cp2.id, 'Refunded');
  perform public.cancel_client_package(cp2.id);
  perform test.eq('package cancelled', cp2.status::text, 'cancelled');
  perform test.reset();
  perform test.as_user(bob);
  perform test.throws('cancelled package cannot be used', format('select public.create_booking(null,%L,%L,%L,%L)', lt, locA, test.slot(7, '08:00'), 'package'), 'P0001');
  perform test.reset();

  -- ---------- nobody can touch the counters or the ledger directly
  perform test.as_user(coach);
  perform test.throws('coach cannot edit credit counters directly', format($f$update public.client_packages set total_credits = 99 where id = %L$f$, cp.id), '42501');
  perform test.throws('coach cannot write the ledger directly', format($f$insert into public.credit_transactions (client_package_id,client_id,type,available_after) values (%L,%L,'grant',1)$f$, cp.id, alice), '42501');
  perform test.reset();
  perform test.as_user(alice);
  perform test.throws('client cannot edit credit counters', format($f$update public.client_packages set total_credits = 99 where id = %L$f$, cp.id), '42501');
  perform test.throws('client cannot create packages', format($f$insert into public.client_packages (client_id,name,price_sen,total_credits) values (%L,'x',0,99)$f$, alice), '42501');
  perform test.reset();
  perform test.throws('ledger rows cannot be updated, even by the owner', format($f$update public.credit_transactions set delta_total = 9 where client_package_id = %L$f$, cp.id), '42501');
  perform test.throws('ledger rows cannot be deleted, even by the owner', 'delete from public.credit_transactions', '42501');
  perform test.throws('audit log cannot be altered, even by the owner', $f$update public.activity_logs set action = 'x'$f$, '42501');
  perform test.throws('table CHECK stops negative credits at the source', format($f$update public.client_packages set reserved_credits = -1 where id = %L$f$, cp.id), '23514');
  perform test.throws('table CHECK stops over-booking at the source', format($f$update public.client_packages set reserved_credits = total_credits + 1 where id = %L$f$, cp.id), '23514');

  -- ---------- ledger integrity: counters always equal the sum of ledger lines
  for r in
    select c.id, c.total_credits t, c.reserved_credits rs, c.used_credits u,
           coalesce(sum(l.delta_total), 0) lt_, coalesce(sum(l.delta_reserved), 0) lr, coalesce(sum(l.delta_used), 0) lu
      from public.client_packages c left join public.credit_transactions l on l.client_package_id = c.id group by c.id
  loop
    perform test.eq('ledger matches counters (total) ' || r.id, r.t, r.lt_::int);
    perform test.eq('ledger matches counters (reserved) ' || r.id, r.rs, r.lr::int);
    perform test.eq('ledger matches counters (used) ' || r.id, r.u, r.lu::int);
  end loop;
  perform test.eq('every held package booking has a reservation or settlement line', (select count(*)::int from public.bookings bk
     where bk.payment_mode = 'package' and bk.status in ('confirmed','completed','no_show')
       and not exists (select 1 from public.credit_transactions t where t.booking_id = bk.id and t.type = 'reserve')), 0);
  perform test.eq('ledger records who acted', (select count(*)::int from public.credit_transactions where created_by is null), 0);
end $$;
