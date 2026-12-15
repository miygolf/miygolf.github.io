-- =============================================================================
-- TidyCal link: only coaches connect one and the key never comes back to the
-- app; only pack pages are read; a pack booking is matched to the student by
-- email and holds one lesson; a lesson that has ended is marked Present and
-- uses it; reading again changes nothing; cancelled / moved on TidyCal is
-- followed here; unknown bookers are listed, not guessed; no second invitation.
-- People from suite 10: …03 Coach Aiman, …05 Sam (student, stua@nusa.test).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create table tests.tc (k text primary key, v text);
grant all on tests.tc to authenticated, service_role;
create function tests.tcv(p_k text) returns text language sql stable security definer as $$ select v from tests.tc where k = p_k $$;
grant execute on function tests.tcv(text) to authenticated, service_role;

-- Sam gets a fresh 5-lesson pack valid for any programme and place.
do $$
declare v_pkg uuid; v_pp uuid; v_coach uuid := tests.coach('a0000000-0000-0000-0000-000000000003'); v_loc uuid; v_prog uuid;
begin
  insert into public.packages (name, price_myr, credits, validity_days) values ('TidyCal test 5-pack', 1000, 5, 180) returning id into v_pkg;
  insert into public.package_purchases (student_id, package_id, package_name, price_myr, credits_total, starts_at, expires_at, status)
  values (tests.student('a0000000-0000-0000-0000-000000000005'), v_pkg, 'TidyCal test 5-pack', 1000, 5, now() - interval '30 days', now() + interval '150 days', 'active')
  returning id into v_pp;
  insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason) values (v_pp, 'purchase', 5, 'test');
  -- Older packs stay out of the way: this test reads only the new one.
  update public.package_purchases set expires_at = now() - interval '1 second', status = 'expired'
   where student_id = tests.student('a0000000-0000-0000-0000-000000000005') and id <> v_pp and status = 'active'
     and starts_at is not null and starts_at < now() - interval '1 second';
  select cl.location_id, p.id into v_loc, v_prog
  from public.coach_locations cl join public.locations l on l.id = cl.location_id and l.is_active
  cross join public.programmes p
  where cl.coach_id = v_coach and p.is_active and p.audience <> 'junior'
  order by p.max_participants, p.sort_order limit 1;
  insert into tests.tc values ('pp', v_pp::text), ('coach', v_coach::text), ('loc', v_loc::text), ('prog', v_prog::text),
    ('sam', tests.student('a0000000-0000-0000-0000-000000000005')::text),
    -- Odd minutes far from other suites' lessons.
    ('future', (date_trunc('day', now()) + interval '47 days 01:17')::text),
    ('past', (date_trunc('day', now()) - interval '9 days' + interval '23:17')::text),
    ('moved_from', (date_trunc('day', now()) + interval '51 days 01:17')::text),
    ('moved_to', (date_trunc('day', now()) + interval '52 days 02:17')::text),
    ('late', (date_trunc('hour', now()) + interval '5 hours 17 minutes')::text);
end $$;
create function tests.tc_left() returns integer language sql stable security definer as $$
  select app_private.purchase_balance(tests.tcv('pp')::uuid) $$;
create function tests.tc_item(p_id bigint, p_type bigint, p_email text, p_start timestamptz, p_cancelled timestamptz default null) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', p_id, 'booking_type_id', p_type, 'starts_at', p_start, 'ends_at', p_start + interval '1 hour',
                            'cancelled_at', p_cancelled, 'contact', jsonb_build_object('email', p_email), 'contact_name', 'Booker ' || p_id) $$;
create function tests.tc_booking(p_id bigint) returns public.bookings language sql stable security definer as $$
  select b.* from app_private.tidycal_bookings t join public.bookings b on b.id = t.booking_id where t.tidycal_id = p_id $$;
create function tests.tc_outcome(p_id bigint) returns text language sql stable security definer as $$
  select outcome from app_private.tidycal_bookings where tidycal_id = p_id $$;

-- 1. Only a coach connects TidyCal; the app never reaches the tables
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail('select public.set_tidycal_link(''abcdefghijklmnopqrstuvwxyz0123456789'')', 'NOT_A_COACH', 'a student cannot connect TidyCal');
select tests.expect_fail('select * from app_private.tidycal_links', '42501', 'API keys are out of the app''s reach');
select tests.expect_fail('select * from app_private.tidycal_bookings', '42501', 'TidyCal bookings are out of the app''s reach');
select tests.expect_fail('select * from public.tidycal_links_due(0)', '42501', 'only the server reads TidyCal');
select tests.expect_fail('select public.tidycal_apply(gen_random_uuid(), ''x'', ''[]'')', '42501', 'only the server brings bookings in');
commit;

-- 2. The coach saves a key; a short or spaced key is refused
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
select tests.expect_fail('select public.set_tidycal_link(''short'')', 'TIDYCAL_KEY', 'a short key is refused');
select tests.expect_fail('select public.set_tidycal_link(''abc def ghi jkl mno pqr stu'')', 'TIDYCAL_KEY', 'a key with spaces is refused');
select public.set_tidycal_link('  tc-test-key-0123456789abcdefghij  ');
commit;
do $$ begin
  perform tests.assert((select api_key from app_private.tidycal_links where coach_id = tests.tcv('coach')::uuid) = 'tc-test-key-0123456789abcdefghij',
    'the key is kept, trimmed');
  perform tests.assert(not exists (select 1 from information_schema.routines r
                                    join information_schema.parameters p on p.specific_name = r.specific_name
                                   where r.routine_schema = 'public' and r.routine_name in ('tidycal_link_status', 'my_tidycal_bookings')
                                     and p.parameter_name = 'api_key'), 'the status never returns the key');
  -- Lessons from before the link are not read: let the link start 10 days ago for this test.
  update app_private.tidycal_links set added_at = now() - interval '10 days' where coach_id = tests.tcv('coach')::uuid;
end $$;

-- 3. The server reads the account; pages named "package" are pack pages
begin;
set local role service_role;
insert into tests.tc select 'due1', count(*)::text from public.tidycal_links_due(5, array[tests.tcv('coach')::uuid]);
insert into tests.tc select 'due2', count(*)::text from public.tidycal_links_due(5, array[tests.tcv('coach')::uuid]);
select public.tidycal_store_account(tests.tcv('coach')::uuid, 'wrong-key-0123456789abcdefgh', '{"name":"x"}', '[]', null);
select public.tidycal_store_account(tests.tcv('coach')::uuid, 'tc-test-key-0123456789abcdefghij', '{"name":"Coach Aiman","email":"aiman@nusa.test"}',
  '[{"id":111,"title":"Private Lesson with Package","duration_minutes":60},{"id":222,"title":"Private Lesson RM250 (Book & Pay)","duration_minutes":60}]', null);
commit;
do $$ begin
  perform tests.assert(tests.tcv('due1') = '1' and tests.tcv('due2') = '0', 'a link just read is not handed out again');
  perform tests.assert((select booking_type_ids from app_private.tidycal_links where coach_id = tests.tcv('coach')::uuid) = '{111}',
    'only the package page is ticked at first');
  perform tests.assert((select account_name from app_private.tidycal_links where coach_id = tests.tcv('coach')::uuid) = 'Coach Aiman',
    'a wrong key stores nothing; the right one stores the account');
end $$;

-- 4. The coach picks where the lessons go
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.set_tidycal_options('{111, 999}', tests.tcv('loc')::uuid, tests.tcv('prog')::uuid, true);
insert into tests.tc select 'st', public.tidycal_link_status()::text;
commit;
do $$
declare s jsonb := tests.tcv('st')::jsonb;
begin
  perform tests.assert((select booking_type_ids from app_private.tidycal_links where coach_id = tests.tcv('coach')::uuid) = '{111}',
    'a page that is not on the account is dropped');
  perform tests.assert(s->>'account_name' = 'Coach Aiman' and jsonb_array_length(s->'booking_types') = 2
    and (s->>'location_id')::uuid = tests.tcv('loc')::uuid, 'the coach sees the account, both pages and the location: ' || s::text);
end $$;

-- 5. Bringing bookings in
begin;
set local role service_role;
insert into tests.tc select 'r1', public.tidycal_apply(tests.tcv('coach')::uuid, 'tc-test-key-0123456789abcdefghij', jsonb_build_array(
  tests.tc_item(5001, 111, 'STUA@nusa.test', tests.tcv('future')::timestamptz),   -- Sam, coming up
  tests.tc_item(5002, 222, 'stua@nusa.test', tests.tcv('future')::timestamptz + interval '2 days'),  -- not a pack page
  tests.tc_item(5003, 111, 'stranger@example.com', tests.tcv('future')::timestamptz + interval '3 days'),  -- nobody here
  tests.tc_item(5004, 111, 'stua@nusa.test', tests.tcv('past')::timestamptz),  -- Sam, already taught
  tests.tc_item(5005, 111, 'stua@nusa.test', now() - interval '40 days'),  -- before the link
  tests.tc_item(5006, 111, 'stua@nusa.test', tests.tcv('moved_from')::timestamptz),  -- will move
  tests.tc_item(5007, 111, 'stua@nusa.test', tests.tcv('late')::timestamptz),  -- will be cancelled late
  tests.tc_item(5008, 111, 'stua@nusa.test', tests.tcv('future')::timestamptz + interval '5 days', now() - interval '1 day')  -- cancelled already
))::text;
commit;
do $$
declare r jsonb := tests.tcv('r1')::jsonb; b public.bookings;
begin
  perform tests.assert((r->>'booked')::int = 4 and (r->>'used')::int = 1 and (r->>'needs_you')::int = 1, 'four booked, one used, one needs the coach: ' || r::text);
  b := tests.tc_booking(5001);
  perform tests.assert(b.status = 'confirmed' and b.student_id = tests.tcv('sam')::uuid and b.package_purchase_id = tests.tcv('pp')::uuid
    and b.coach_id = tests.tcv('coach')::uuid and b.location_id = tests.tcv('loc')::uuid and b.ends_at - b.starts_at = interval '1 hour',
    'the booking is Sam''s, confirmed, holding a lesson of the pack (email matched whatever its case)');
  perform tests.assert(not exists (select 1 from app_private.tidycal_bookings where tidycal_id in (5002, 5005)),
    'other pages and lessons before the link are not read');
  perform tests.assert(tests.tc_outcome(5003) = 'no_student', 'an unknown booker is listed, not guessed');
  perform tests.assert(tests.tc_outcome(5008) = 'cancelled_before' and tests.tc_booking(5008) is null, 'a booking cancelled already is not booked');
  b := tests.tc_booking(5004);
  perform tests.assert(b.status = 'completed' and app_private.booking_charged(b.id)
    and (select status from public.booking_attendance where booking_id = b.id) = 'present', 'a lesson already taught is marked Present and uses a lesson');
  perform tests.assert(tests.tc_left() = 4, 'one lesson used of 5: ' || tests.tc_left());
  perform tests.assert(not exists (select 1 from app_private.student_invite_queue q join app_private.tidycal_bookings t on t.booking_id = q.booking_id),
    'no second invitation to the student');
  perform tests.assert(not exists (select 1 from app_private.calendar_invite_queue q join public.bookings x on x.session_id = q.session_id
                                    join app_private.tidycal_bookings t on t.booking_id = x.id), 'no second invitation to the coach');
end $$;

-- 6. Reading the same bookings again changes nothing
begin;
set local role service_role;
insert into tests.tc select 'r2', public.tidycal_apply(tests.tcv('coach')::uuid, 'tc-test-key-0123456789abcdefghij', jsonb_build_array(
  tests.tc_item(5001, 111, 'stua@nusa.test', tests.tcv('future')::timestamptz),
  tests.tc_item(5004, 111, 'stua@nusa.test', tests.tcv('past')::timestamptz),
  tests.tc_item(5006, 111, 'stua@nusa.test', tests.tcv('moved_from')::timestamptz)
))::text;
insert into tests.tc select 'r2b', public.tidycal_apply(tests.tcv('coach')::uuid, 'wrong-key-0123456789abcdefgh',
  jsonb_build_array(tests.tc_item(5009, 111, 'stua@nusa.test', tests.tcv('future')::timestamptz + interval '9 days')))::text;
commit;
do $$
declare r jsonb := tests.tcv('r2')::jsonb;
begin
  perform tests.assert((r->>'booked')::int = 0 and (r->>'used')::int = 0 and (r->>'cancelled')::int = 0 and (r->>'moved')::int = 0,
    'nothing happens twice: ' || r::text);
  perform tests.assert(tests.tc_left() = 4, 'still 4 left');
  perform tests.assert(tests.tcv('r2b')::jsonb ? 'skipped' and tests.tc_outcome(5009) is null, 'a key changed meanwhile brings nothing in');
  perform tests.assert((select count(*) from public.bookings where student_note = 'Booked on TidyCal' and student_id = tests.tcv('sam')::uuid) = 4,
    'no booking made twice');
end $$;

-- 7. Cancelled and moved on TidyCal
begin;
set local role service_role;
insert into tests.tc select 'r3', public.tidycal_apply(tests.tcv('coach')::uuid, 'tc-test-key-0123456789abcdefghij', jsonb_build_array(
  tests.tc_item(5001, 111, 'stua@nusa.test', tests.tcv('future')::timestamptz, now()),          -- cancelled in good time
  tests.tc_item(5006, 111, 'stua@nusa.test', tests.tcv('moved_to')::timestamptz),               -- moved to another day
  tests.tc_item(5007, 111, 'stua@nusa.test', tests.tcv('late')::timestamptz, now())              -- cancelled a few hours before
))::text;
commit;
do $$
declare r jsonb := tests.tcv('r3')::jsonb; b public.bookings;
begin
  perform tests.assert((r->>'cancelled')::int = 2 and (r->>'moved')::int = 1, 'two cancelled, one moved: ' || r::text);
  b := tests.tc_booking(5001);
  perform tests.assert(b.status = 'cancelled' and not b.is_late_cancellation and not app_private.booking_charged(b.id),
    'cancelled in good time: no lesson used');
  b := tests.tc_booking(5007);
  perform tests.assert(b.status = 'cancelled' and b.is_late_cancellation, 'cancelled inside the window: a late cancellation');
  perform tests.assert(app_private.booking_charged(b.id) = app_private.setting_bool('credits.deduct_on_late_cancel', true),
    'the academy''s late-cancel rule decides whether a lesson is used');
  b := tests.tc_booking(5006);
  perform tests.assert(b.status = 'confirmed' and b.starts_at = tests.tcv('moved_to')::timestamptz and b.package_purchase_id = tests.tcv('pp')::uuid,
    'the moved lesson is booked at the new time, holding a lesson');
  perform tests.assert(exists (select 1 from public.bookings x where x.student_id = tests.tcv('sam')::uuid and x.status = 'cancelled'
                                 and x.cancellation_reason = 'Moved on TidyCal' and x.starts_at = tests.tcv('moved_from')::timestamptz
                                 and not app_private.booking_charged(x.id)), 'the old time is cancelled without using a lesson');
  perform tests.assert(tests.tc_left() = case when app_private.setting_bool('credits.deduct_on_late_cancel', true) then 3 else 4 end,
    'pack balance after a taught lesson and a late cancellation: ' || tests.tc_left());
end $$;

-- 8. The coach sees what came in; another coach and the student see nothing
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
insert into tests.tc select 'list', count(*)::text from public.my_tidycal_bookings(50);
insert into tests.tc select 'used', lessons_left::text || '/' || lessons_total::text from public.my_tidycal_bookings(50) where tidycal_id = 5004;
insert into tests.tc select 'needs', (public.tidycal_link_status()->>'needs_you');
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail('select * from public.my_tidycal_bookings(50)', 'NOT_A_COACH', 'a student sees no TidyCal list');
commit;
do $$ begin
  perform tests.assert(tests.tcv('list') = '6', 'the coach sees the six pack bookings read: ' || tests.tcv('list'));
  perform tests.assert(tests.tcv('used') like '%/5', 'each row shows the pack''s lessons left: ' || tests.tcv('used'));
  perform tests.assert(tests.tcv('needs') = '1', 'one booking needs the coach (the unknown booker): ' || tests.tcv('needs'));
end $$;

-- 9. Disconnecting keeps the lessons brought in
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.delete_tidycal_link();
commit;
do $$ begin
  perform tests.assert(not exists (select 1 from app_private.tidycal_links where coach_id = tests.tcv('coach')::uuid), 'the key is gone');
  perform tests.assert((tests.tc_booking(5006)).status = 'confirmed', 'lessons already brought in stay');
end $$;
