-- =============================================================================
-- Coach calendar feed: only an active coach makes a link; only its hash is
-- stored; only the server reads the feed; a new link or turning it off stops
-- the old one; an inactive coach's link shows nothing.
-- People from suite 10: …03 Coach Aiman, …04 Coach Bella, …05 Sam (student).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create table tests.feed (k text primary key, v text);
grant all on tests.feed to authenticated, service_role;

-- A confirmed lesson for Coach Aiman inside the feed window, with Sam.
do $$
declare v_loc uuid; v_prog uuid; v_s uuid; v_at timestamptz;
begin
  select cl.location_id, pl.programme_id into v_loc, v_prog
  from public.coach_locations cl
  join public.programme_locations pl on pl.location_id = cl.location_id
  where cl.coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')
  limit 1;
  perform tests.assert(v_loc is not null, 'Coach Aiman teaches somewhere with a programme');
  v_at := date_trunc('day', now()) + interval '100 days 3 hours 7 minutes';
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
  values (tests.coach('a0000000-0000-0000-0000-000000000003'), v_loc, v_prog, v_at, v_at + interval '1 hour')
  returning id into v_s;
  insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
  values (v_s, tests.student('a0000000-0000-0000-0000-000000000005'), tests.coach('a0000000-0000-0000-0000-000000000003'),
          v_loc, v_prog, v_at, v_at + interval '1 hour', 'confirmed', 'staff_created');
  insert into tests.feed values ('session', v_s::text);
end $$;

-- 1. Who may make a link
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam, a student
set local role authenticated;
select tests.expect_fail('select public.create_calendar_feed()', 'NOT_A_COACH', 'a student cannot make a calendar link');
select tests.expect_fail('select * from public.coach_calendar_feeds', '42501', 'nobody reads the table directly');
select tests.expect_fail($$select * from public.calendar_feed('0000000000000000000000000000000000000000000000000000000000000000')$$,
  '42501', 'signed-in users cannot read a feed through the API');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
insert into tests.feed select 'token1', public.create_calendar_feed();
commit;

do $$
declare t text := (select v from tests.feed where k = 'token1');
begin
  perform tests.assert(t ~ '^[0-9a-f]{64}$', 'the link secret is 64 hex characters');
  perform tests.assert(not exists (select 1 from public.coach_calendar_feeds where token_hash = t), 'the secret itself is not stored');
  perform tests.assert(exists (select 1 from public.coach_calendar_feeds
                                where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')
                                  and token_hash = encode(sha256(convert_to(t, 'UTF8')), 'hex')), 'its hash is stored');
end $$;

-- 2. The server reads the feed
begin;
set local role service_role;
insert into tests.feed
  select 'row', f.students || '|' || f.golfers || '|' || f.programme || '|' || f.coach_name
  from public.calendar_feed((select v from tests.feed where k = 'token1')) f
  where f.session_id = (select v from tests.feed where k = 'session')::uuid;
insert into tests.feed
  select 'count', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token1'));
insert into tests.feed
  select 'other', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token1')) f
  join public.lesson_sessions s on s.id = f.session_id
  where s.coach_id <> tests.coach('a0000000-0000-0000-0000-000000000003');
commit;
do $$ begin
  perform tests.assert((select v from tests.feed where k = 'row') like '%|1|%|Coach Aiman',
    'the feed lists the confirmed lesson: ' || coalesce((select v from tests.feed where k = 'row'), 'missing'));
  perform tests.assert((select v from tests.feed where k = 'row') ~ '^\S+ \S\.\|', 'students appear as first name and initial');
  perform tests.assert((select v from tests.feed where k = 'other') = '0', 'only this coach''s lessons are in the feed');
  perform tests.assert((select last_fetched_at from public.coach_calendar_feeds
                         where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')) is not null, 'the last read is noted');
end $$;

begin;
set local role service_role;
insert into tests.feed select 'bad1', count(*)::text from public.calendar_feed('not-a-token');
insert into tests.feed select 'bad2', count(*)::text from public.calendar_feed(repeat('a', 64));
insert into tests.feed select 'bad3', count(*)::text from public.calendar_feed(null);
commit;
do $$ begin
  perform tests.assert((select string_agg(v, ',' order by k) from tests.feed where k like 'bad%') = '0,0,0', 'wrong links show nothing');
end $$;

-- 3. Status: own link only
begin;
select tests.login('a0000000-0000-0000-0000-000000000004');  -- Coach Bella
set local role authenticated;
insert into tests.feed select 'bella', count(*)::text from public.calendar_feed_status();
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
insert into tests.feed select 'aiman', count(*)::text from public.calendar_feed_status() where created_at is not null;
-- 4. A new link replaces the old one
insert into tests.feed select 'token2', public.create_calendar_feed();
commit;
do $$ begin
  perform tests.assert((select v from tests.feed where k = 'bella') = '0', 'a coach sees no other coach''s link');
  perform tests.assert((select v from tests.feed where k = 'aiman') = '1', 'a coach sees their own link');
  perform tests.assert((select count(*) from public.coach_calendar_feeds
                         where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')) = 1, 'still one link per coach');
end $$;
begin;
set local role service_role;
insert into tests.feed select 'old', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token1'));
insert into tests.feed select 'new', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token2'));
commit;
do $$ begin
  perform tests.assert((select v from tests.feed where k = 'old') = '0', 'the old link stops working');
  perform tests.assert((select v from tests.feed where k = 'new')::integer >= 1, 'the new link works');
end $$;

-- 5. An inactive coach's link shows nothing; turning it off removes it
update public.coaches set is_active = false where id = tests.coach('a0000000-0000-0000-0000-000000000003');
begin;
set local role service_role;
insert into tests.feed select 'inactive', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token2'));
commit;
update public.coaches set is_active = true where id = tests.coach('a0000000-0000-0000-0000-000000000003');
do $$ begin
  perform tests.assert((select v from tests.feed where k = 'inactive') = '0', 'an inactive coach''s link shows nothing');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.delete_calendar_feed();
commit;
begin;
set local role service_role;
insert into tests.feed select 'deleted', count(*)::text from public.calendar_feed((select v from tests.feed where k = 'token2'));
commit;
do $$ begin
  perform tests.assert((select v from tests.feed where k = 'deleted') = '0', 'a link turned off shows nothing');
  perform tests.assert(not has_function_privilege('anon', 'public.calendar_feed(text)', 'execute')
                   and not has_function_privilege('authenticated', 'public.calendar_feed(text)', 'execute'),
    'only the server may read feeds');
end $$;

-- Leave the data as the other suites expect.
delete from public.bookings where session_id = (select v from tests.feed where k = 'session')::uuid;
delete from public.lesson_sessions where id = (select v from tests.feed where k = 'session')::uuid;

select 'calendar feed suite passed' as result;
