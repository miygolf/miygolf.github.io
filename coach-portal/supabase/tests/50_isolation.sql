-- Client data isolation, checked table by table with real data in every table.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  carol uuid := '00000000-0000-0000-0000-0000000000ca';
  locA uuid := '00000000-0000-0000-0000-000000000001';
  lt uuid := '00000000-0000-0000-0000-0000000000a1';
  pk uuid := '00000000-0000-0000-0000-0000000000b1';
  cp public.client_packages; bk public.bookings; ls uuid; d uuid; t text; n int;
  client_tables text[] := array['client_packages','bookings','credit_transactions','payments','lessons','lesson_media','client_drills','notifications'];
  all_tables text[] := array['coach_settings','locations','lesson_types','availability_rules','availability_exceptions','packages','client_packages','bookings','credit_transactions','payments','lessons','lesson_private_notes','client_coach_notes','lesson_media','drills','client_drills','notifications','activity_logs','profiles','rate_limits'];
begin
  -- populate everything for alice
  perform test.as_user(coach);
  cp := public.assign_package(alice, pk);
  bk := public.create_booking(alice, lt, locA, now() - interval '1 day', 'package');
  bk := public.complete_booking(bk.id);
  perform public.record_payment(alice, 10000, 10000, 'cash', null, null, null, cp.id, bk.id);
  select id into ls from public.lessons where booking_id = bk.id;
  update public.lessons set published_at = now(), strengths = 'x' where id = ls;
  insert into public.lesson_private_notes (lesson_id, notes) values (ls, 'secret');
  insert into public.client_coach_notes (client_id, note) values (alice, 'secret');
  insert into public.lesson_media (lesson_id, client_id, kind, storage_path, mime_type, size_bytes) values (ls, alice, 'photo', alice || '/' || ls || '/a.jpg', 'image/jpeg', 1000);
  insert into public.drills (title) values ('Drill') returning id into d;
  insert into public.client_drills (client_id, drill_id) values (alice, d);
  insert into public.availability_exceptions (kind, location_id, starts_at, ends_at, reason) values ('blocked', null, now() + interval '30 days', now() + interval '31 days', 'private reason');
  perform test.reset();

  -- sanity: alice sees her own data in each client table
  perform test.as_user(alice);
  foreach t in array client_tables loop
    execute format('select count(*) from public.%I', t) into n;
    if n = 0 then raise exception 'FAIL: alice should see her own rows in %', t; end if;
  end loop;
  raise notice 'ok   client sees own data in every client table';
  perform test.reset();

  -- bob (active, different client) sees nothing of alice's
  perform test.as_user(bob);
  foreach t in array client_tables loop
    execute format('select count(*) from public.%I', t) into n;
    perform test.eq('other client sees 0 rows in ' || t, n, 0);
  end loop;
  perform test.eq('other client cannot read alice''s profile', (select count(*)::int from public.profiles where id = alice), 0);
  perform test.eq('other client sees only their own profile', (select count(*)::int from public.profiles), 1);
  foreach t in array array['lesson_private_notes','client_coach_notes','availability_rules','availability_exceptions','packages','activity_logs','drills'] loop
    execute format('select count(*) from public.%I', t) into n;
    perform test.eq('client sees 0 coach-only rows in ' || t, n, 0);
  end loop;
  perform test.reset();

  -- pending client (not yet approved): nothing but their own profile row
  perform test.as_user(carol);
  foreach t in array all_tables loop
    continue when t in ('profiles', 'rate_limits');
    execute format('select count(*) from public.%I', t) into n;
    perform test.eq('pending client sees 0 rows in ' || t, n, 0);
  end loop;
  perform test.eq('pending client sees only own profile', (select count(*)::int from public.profiles), 1);
  perform test.reset();

  -- suspended client (alice, suspended): loses access immediately
  perform test.as_user(coach);
  perform public.coach_set_client_status(alice, 'suspended');
  perform test.reset();
  perform test.as_user(alice);
  foreach t in array client_tables loop
    execute format('select count(*) from public.%I', t) into n;
    perform test.eq('suspended client sees 0 rows in ' || t, n, 0);
  end loop;
  perform test.throws('suspended client cannot book', format('select public.create_booking(null,%L,%L,%L)', lt, locA, now() + interval '3 days'), '42501');
  perform test.throws('suspended client cannot complete drills', format('select public.complete_drill(%L)', (select id from public.client_drills limit 1)), '42501');
  perform test.reset();

  -- anonymous: every exposed table is closed
  perform test.as_anon();
  foreach t in array all_tables loop
    perform test.throws('anon cannot read ' || t, format('select * from public.%I', t), '42501');
  end loop;
  perform test.throws('anon cannot read storage', 'select * from storage.objects', '42501');
  perform test.reset();

  -- the coach sees everything
  perform test.as_user(coach);
  foreach t in array client_tables loop
    execute format('select count(*) from public.%I', t) into n;
    if t <> 'notifications' and n = 0 then raise exception 'FAIL: coach should see rows in %', t; end if;
  end loop;
  raise notice 'ok   coach sees every client table';
  perform test.eq('coach reads private notes', (select count(*)::int from public.lesson_private_notes), 1);
  perform test.reset();

  -- RLS is switched on for every business table
  perform test.eq('RLS enabled on every public table', (select count(*)::int from pg_tables t
     where schemaname = 'public' and not rowsecurity), 0);
end $$;
