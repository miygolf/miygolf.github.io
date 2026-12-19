-- =============================================================================
-- Coach busy times from their own calendar: only coaches connect one; only the
-- known calendar services are accepted; the secret address never comes back to
-- the app; only the server reads it and stores busy times; a busy time blocks
-- every booking rule (COACH_BUSY), except an exact copy of the coach's own
-- academy lesson; a failed read keeps the last busy times.
-- People from suite 10: …03 Coach Aiman, …05 Sam (student).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create table tests.busy (k text primary key, v text);
grant all on tests.busy to authenticated, service_role;

-- A time a student could book Coach Aiman (open hours, the coach's published times, no lesson, no time off).
do $$
declare v_coach uuid := tests.coach('a0000000-0000-0000-0000-000000000003'); v_loc uuid; v_prog uuid; v_at timestamptz;
begin
  for v_loc, v_prog in
    select cl.location_id, pl.programme_id
    from public.coach_locations cl join public.programme_locations pl on pl.location_id = cl.location_id and pl.is_active
    where cl.coach_id = v_coach
  loop
    select t into v_at
    from generate_series(date_trunc('hour', now()) + interval '3 days', date_trunc('hour', now()) + interval '20 days', interval '1 hour') t
    where app_private.slot_problem(v_coach, v_loc, v_prog, t, t + interval '1 hour', false) is null
      -- The checks below also use the hour after and 15 minutes before: those must be open too, whatever the time of day.
      and app_private.slot_problem(v_coach, v_loc, v_prog, t + interval '1 hour', t + interval '2 hours', true) is null
      and app_private.slot_problem(v_coach, v_loc, v_prog, t - interval '15 minutes', t + interval '30 minutes', true) is null
      and not exists (select 1 from public.lesson_sessions s where s.coach_id = v_coach and s.during && tstzrange(t - interval '1 day', t + interval '1 day'))
    order by t limit 1;
    exit when v_at is not null;
  end loop;
  perform tests.assert(v_at is not null, 'found a free hour for the coach');
  insert into tests.busy values ('coach', v_coach::text), ('loc', v_loc::text), ('prog', v_prog::text), ('at', v_at::text);
end $$;
create function tests.problem(p_offset interval default '0', p_minutes integer default 60) returns text language sql stable security definer as $$
  select app_private.slot_problem((select v from tests.busy where k = 'coach')::uuid, (select v from tests.busy where k = 'loc')::uuid,
    (select v from tests.busy where k = 'prog')::uuid, (select v from tests.busy where k = 'at')::timestamptz + p_offset,
    (select v from tests.busy where k = 'at')::timestamptz + p_offset + make_interval(mins => p_minutes), true);
$$;

-- 1. Only a coach connects a calendar; the app never reaches the tables
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail('select public.set_busy_calendar(''https://calendar.google.com/calendar/ical/a/private-b/basic.ics'')', 'NOT_A_COACH',
  'a student cannot connect a calendar');
select tests.expect_fail('select * from app_private.coach_busy_sources', '42501', 'calendar addresses are out of the app''s reach');
select tests.expect_fail('select * from app_private.coach_busy_blocks', '42501', 'busy times are out of the app''s reach');
select tests.expect_fail('select * from public.busy_calendars_due(0)', '42501', 'only the server reads calendars');
select tests.expect_fail('select public.store_busy_blocks(gen_random_uuid(), ''x'', ''[]'', null)', '42501', 'only the server stores busy times');
commit;

-- 2. Only the known calendar services, https only
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
select tests.expect_fail('select public.set_busy_calendar(''http://calendar.google.com/calendar/ical/a/private-b/basic.ics'')', 'BUSY_CALENDAR_URL', 'plain http is refused');
select tests.expect_fail('select public.set_busy_calendar(''https://evil.example/calendar.ics'')', 'BUSY_CALENDAR_URL', 'another site is refused');
select tests.expect_fail('select public.set_busy_calendar(''https://calendar.google.com.evil.example/x.ics'')', 'BUSY_CALENDAR_URL', 'a look-alike host is refused');
select tests.expect_fail('select public.set_busy_calendar(''https://me@calendar.google.com/x.ics'')', 'BUSY_CALENDAR_URL', 'a user name in the address is refused');
select tests.expect_fail('select public.set_busy_calendar(''https://calendar.google.com:8443/x.ics'')', 'BUSY_CALENDAR_URL', 'another port is refused');
select tests.expect_fail('select public.set_busy_calendar(''not a link'')', 'BUSY_CALENDAR_URL', 'text that is not a link is refused');
insert into tests.busy select 'host', public.set_busy_calendar('  webcal://CALENDAR.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics ');
insert into tests.busy select 'status', s.host || '|' || s.busy_upcoming || '|' || (s.synced_at is null) from public.busy_calendar_status() s;
commit;
do $$ begin
  perform tests.assert((select v from tests.busy where k = 'host') = 'calendar.google.com', 'the coach gets the host back');
  perform tests.assert((select v from tests.busy where k = 'status') = 'calendar.google.com|0|true', 'status shows the host, nothing read yet: '
    || coalesce((select v from tests.busy where k = 'status'), 'missing'));
  perform tests.assert((select url from app_private.coach_busy_sources where coach_id = (select v from tests.busy where k = 'coach')::uuid)
    = 'https://calendar.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics', 'webcal becomes https, host in lower case');
  perform tests.assert(not exists (select 1 from information_schema.routines r
                                    join information_schema.parameters p on p.specific_name = r.specific_name
                                   where r.routine_schema = 'public' and r.routine_name = 'busy_calendar_status' and p.parameter_name = 'url'),
    'the status never returns the secret address');
  perform tests.assert(app_private.busy_calendar_url('webcal://p42-caldav.icloud.com/published/2/abc') = 'https://p42-caldav.icloud.com/published/2/abc'
                   and app_private.busy_calendar_url('https://outlook.office365.com/owa/calendar/a/b/reachcalendar.ics') like 'https://outlook.office365.com/%',
    'iCloud and Outlook addresses are accepted');
end $$;

-- 3. The server reads due calendars once, then stores busy times
begin;
set local role service_role;
insert into tests.busy select 'due1', count(*)::text from public.busy_calendars_due(5, array[(select v from tests.busy where k = 'coach')::uuid]);
insert into tests.busy select 'due2', count(*)::text from public.busy_calendars_due(5, array[(select v from tests.busy where k = 'coach')::uuid]);
select public.store_busy_blocks((select v from tests.busy where k = 'coach')::uuid,
  'https://calendar.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics',
  jsonb_build_array(jsonb_build_object('s', (select v from tests.busy where k = 'at')::timestamptz + interval '30 minutes',
                                        'e', (select v from tests.busy where k = 'at')::timestamptz + interval '45 minutes'),
                    jsonb_build_object('s', now() - interval '3 days', 'e', now() - interval '2 days')), null);
commit;
do $$ begin
  perform tests.assert((select v from tests.busy where k = 'due1') = '1' and (select v from tests.busy where k = 'due2') = '0',
    'a calendar just read is not handed out again');
  perform tests.assert((select busy_count from app_private.coach_busy_sources where coach_id = (select v from tests.busy where k = 'coach')::uuid) = 1,
    'busy times long past are not kept');
  perform tests.assert(tests.problem() = 'COACH_BUSY', 'a lesson overlapping a busy time is refused: ' || coalesce(tests.problem(), 'free'));
  perform tests.assert(tests.problem('1 hour') is null, 'the next hour is still free');
  perform tests.assert(tests.problem('-15 minutes', 45) is null, 'a lesson ending as the busy time starts is free');
end $$;

-- 4. Students' free times leave the busy hour out
do $$
declare v_slots integer; v_at timestamptz := (select v from tests.busy where k = 'at')::timestamptz;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-0000-0000-000000000005', 'role', 'authenticated')::text, true);
  select count(*) into v_slots
  from public.get_available_slots((select v from tests.busy where k = 'coach')::uuid, (select v from tests.busy where k = 'loc')::uuid,
                                   (select v from tests.busy where k = 'prog')::uuid, (v_at - interval '1 day')::date, (v_at + interval '1 day')::date) s
  where s.starts_at < v_at + interval '45 minutes' and s.ends_at > v_at + interval '30 minutes';
  perform tests.assert(v_slots = 0, 'no free time offered over the busy time');
  perform set_config('request.jwt.claims', '{}', true);
end $$;

-- 5. A busy time that is exactly one of the coach's academy lessons is that lesson
do $$
declare v_s uuid; v_at timestamptz := (select v from tests.busy where k = 'at')::timestamptz;
begin
  perform public.store_busy_blocks((select v from tests.busy where k = 'coach')::uuid,
    'https://calendar.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics',
    jsonb_build_array(jsonb_build_object('s', v_at, 'e', v_at + interval '1 hour')), null);
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
  values ((select v from tests.busy where k = 'coach')::uuid, (select v from tests.busy where k = 'loc')::uuid,
          (select v from tests.busy where k = 'prog')::uuid, v_at, v_at + interval '1 hour') returning id into v_s;
  perform tests.assert(app_private.slot_problem((select v from tests.busy where k = 'coach')::uuid, (select v from tests.busy where k = 'loc')::uuid,
    (select v from tests.busy where k = 'prog')::uuid, v_at, v_at + interval '1 hour', true) is null,
    'the coach''s own lesson in their calendar does not block itself');
  update public.lesson_sessions set status = 'cancelled' where id = v_s;
  perform tests.assert(tests.problem() = 'COACH_BUSY', 'once that lesson is cancelled, the calendar entry blocks again');
  delete from public.lesson_sessions where id = v_s;
end $$;

-- 6. All-day entries block the whole day in the academy's time zone
do $$
declare v_day date := ((select v from tests.busy where k = 'at')::timestamptz at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform public.store_busy_blocks((select v from tests.busy where k = 'coach')::uuid,
    'https://calendar.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics',
    jsonb_build_array(jsonb_build_object('d', v_day, 'to', v_day + 1)), null);
  perform tests.assert(tests.problem() = 'COACH_BUSY', 'an all-day entry blocks the day');
  perform tests.assert((select lower(during) = v_day::timestamp at time zone 'Asia/Kuala_Lumpur' from app_private.coach_busy_blocks
                         where coach_id = (select v from tests.busy where k = 'coach')::uuid), 'from local midnight');
end $$;

-- 7. A failed read keeps the last busy times; an old address cannot overwrite a new one
do $$ begin
  perform public.store_busy_blocks((select v from tests.busy where k = 'coach')::uuid,
    'https://calendar.google.com/calendar/ical/coach%40example.com/private-abc123/basic.ics', null, 'The calendar service answered 503.');
  perform tests.assert(tests.problem() = 'COACH_BUSY', 'a failed read keeps blocking');
  perform tests.assert((select last_error from app_private.coach_busy_sources where coach_id = (select v from tests.busy where k = 'coach')::uuid)
    = 'The calendar service answered 503.', 'and the coach sees why');
  perform public.store_busy_blocks((select v from tests.busy where k = 'coach')::uuid, 'https://calendar.google.com/old.ics', '[]', null);
  perform tests.assert(tests.problem() = 'COACH_BUSY', 'a read of an address the coach replaced is ignored');
end $$;

-- 8. Lessons booked before a busy time was added are shown as clashes
do $$
declare v_s uuid; v_at timestamptz := (select v from tests.busy where k = 'at')::timestamptz;
begin
  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
  values ((select v from tests.busy where k = 'coach')::uuid, (select v from tests.busy where k = 'loc')::uuid,
          (select v from tests.busy where k = 'prog')::uuid, v_at, v_at + interval '1 hour') returning id into v_s;
  insert into tests.busy values ('clash_session', v_s::text);
end $$;
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
insert into tests.busy select 'clashes', s.clashes::text || '|' || coalesce(s.last_error, '-') from public.busy_calendar_status() s;
-- 9. Disconnecting frees the time at once
select public.delete_busy_calendar();
commit;
do $$ begin
  perform tests.assert((select v from tests.busy where k = 'clashes') = '1|The calendar service answered 503.',
    'the coach sees the clash and the last error: ' || coalesce((select v from tests.busy where k = 'clashes'), 'missing'));
  perform tests.assert(not exists (select 1 from app_private.coach_busy_blocks where coach_id = (select v from tests.busy where k = 'coach')::uuid),
    'disconnecting removes the busy times');
  delete from public.lesson_sessions where id = (select v from tests.busy where k = 'clash_session')::uuid;
  perform tests.assert(tests.problem() is null, 'and the time is free again');
  perform tests.assert(not has_function_privilege('authenticated', 'public.busy_calendars_due(integer, uuid[])', 'execute')
                   and not has_function_privilege('authenticated', 'public.store_busy_blocks(uuid, text, jsonb, text)', 'execute')
                   and not has_function_privilege('anon', 'public.set_busy_calendar(text)', 'execute')
                   and not has_function_privilege('anon', 'public.busy_calendar_status()', 'execute'),
    'server functions are server-only; signed-out visitors can call none');
end $$;

drop function tests.problem(interval, integer);
select 'busy calendar suite passed' as result;
