-- =============================================================================
-- Coach calendar invitations: only coaches turn them on; turning on queues the
-- next 30 days; every lesson change queues the lesson for coaches who are on;
-- the worker lease / finish cycle never loses an edit made while sending;
-- turning off forgets everything; only the server reads the queue.
-- People from suite 10: …03 Coach Aiman, …04 Coach Bella, …05 Sam (student).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create table tests.inv (k text primary key, v text);
grant all on tests.inv to authenticated, service_role;
create function tests.queued(p_session uuid) returns integer language sql stable security definer as $$
  select count(*)::integer from app_private.calendar_invite_queue where session_id = p_session;
$$;
grant execute on function tests.queued(uuid) to authenticated, service_role;

-- A lesson for each coach in five days, each with Sam (booked before anyone turned invitations on).
do $$
declare v_loc uuid; v_prog uuid; v_s uuid; v_at timestamptz; v_coach uuid; i integer := 0;
begin
  foreach v_coach in array array[tests.coach('a0000000-0000-0000-0000-000000000003'), tests.coach('a0000000-0000-0000-0000-000000000004')] loop
    i := i + 1;
    select cl.location_id, pl.programme_id into v_loc, v_prog
    from public.coach_locations cl join public.programme_locations pl on pl.location_id = cl.location_id
    where cl.coach_id = v_coach limit 1;
    v_at := date_trunc('day', now()) + interval '5 days' + make_interval(hours => 2 + i * 3, mins => 11);
    -- Earlier suites book lessons relative to now(): step past any of them (and leave room to move this one by an hour).
    while exists (select 1 from public.lesson_sessions s where s.coach_id = v_coach
                  and s.during && tstzrange(v_at - interval '1 hour', v_at + interval '3 hours')) loop
      v_at := v_at + interval '1 hour';
    end loop;
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
    values (v_coach, v_loc, v_prog, v_at, v_at + interval '1 hour') returning id into v_s;
    insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
    values (v_s, tests.student('a0000000-0000-0000-0000-000000000005'), v_coach, v_loc, v_prog, v_at, v_at + interval '1 hour', 'confirmed', 'staff_created');
    insert into tests.inv values ('s' || i, v_s::text);
  end loop;
end $$;
do $$ begin
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 0, 'nothing is queued while no coach has invitations on');
end $$;

-- 1. Who may turn it on
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail('select public.set_calendar_invites(true)', 'NOT_A_COACH', 'a student cannot turn invitations on');
select tests.expect_fail('select * from app_private.calendar_invite_queue', '42501', 'the queue is out of the app''s reach');
select tests.expect_fail('select * from public.claim_calendar_invites(5)', '42501', 'only the server claims the queue');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
select public.set_calendar_invites(true);
insert into tests.inv select 'on', public.calendar_invites_enabled()::text;
commit;
do $$ begin
  perform tests.assert((select v from tests.inv where k = 'on') = 'true', 'the coach sees invitations are on');
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 1, 'turning on queues the coming lessons');
  perform tests.assert(tests.queued((select v from tests.inv where k = 's2')::uuid) = 0, 'another coach''s lessons are not queued');
end $$;

-- 2. The worker claims, sends, records
begin;
set local role service_role;
insert into tests.inv
  select 'claim1', c.invites_on || '|' || c.active || '|' || c.golfers || '|' || c.email || '|' || c.changes || '|' || coalesce(c.sent_state, '-')
  from public.claim_calendar_invites(10) c where c.session_id = (select v from tests.inv where k = 's1')::uuid;
select public.finish_calendar_invite((select v from tests.inv where k = 's1')::uuid, 1,
  tests.coach('a0000000-0000-0000-0000-000000000003'), 'coacha@nusa.test', 0, 'active', 'fp1');
commit;
do $$ begin
  perform tests.assert((select v from tests.inv where k = 'claim1') = 'true|true|1|coacha@nusa.test|1|-',
    'the claim says: invitations on, lesson active, one golfer, coach email: ' || coalesce((select v from tests.inv where k = 'claim1'), 'missing'));
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 0, 'finishing clears the queue entry');
  perform tests.assert(exists (select 1 from app_private.calendar_invites_sent
                               where session_id = (select v from tests.inv where k = 's1')::uuid and state = 'active' and sequence = 0),
    'what was sent is recorded');
end $$;

-- 3. A change while sending is not lost
update public.lesson_sessions set starts_at = starts_at + interval '30 minutes', ends_at = ends_at + interval '30 minutes'
 where id = (select v from tests.inv where k = 's1')::uuid;
begin;
set local role service_role;
insert into tests.inv select 'claim2', c.changes::text from public.claim_calendar_invites(10) c
 where c.session_id = (select v from tests.inv where k = 's1')::uuid;
commit;
-- … and the lesson changes again before the worker finishes.
update public.lesson_sessions set starts_at = starts_at + interval '30 minutes', ends_at = ends_at + interval '30 minutes'
 where id = (select v from tests.inv where k = 's1')::uuid;
begin;
set local role service_role;
select public.finish_calendar_invite((select v from tests.inv where k = 's1')::uuid, (select v from tests.inv where k = 'claim2')::integer,
  tests.coach('a0000000-0000-0000-0000-000000000003'), 'coacha@nusa.test', 1, 'active', 'fp2');
commit;
do $$ begin
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 1, 'an edit made while sending stays queued');
  perform tests.assert((select not_before <= now() from app_private.calendar_invite_queue
                         where session_id = (select v from tests.inv where k = 's1')::uuid), 'and is due at once');
end $$;
begin;
set local role service_role;
insert into tests.inv select 'claim3', c.changes || '|' || c.sent_sequence from public.claim_calendar_invites(10) c
 where c.session_id = (select v from tests.inv where k = 's1')::uuid;
select public.finish_calendar_invite((select v from tests.inv where k = 's1')::uuid, split_part((select v from tests.inv where k = 'claim3'), '|', 1)::integer,
  tests.coach('a0000000-0000-0000-0000-000000000003'), 'coacha@nusa.test', 2, 'active', 'fp3');
commit;
do $$ begin
  perform tests.assert((select v from tests.inv where k = 'claim3') = '2|1', 'the next claim sees both edits and the last sequence');
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 0, 'then the queue is clear');
end $$;

-- 4. A cancelled booking queues the lesson; the claim says it is no longer active
update public.bookings set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'test'
 where session_id = (select v from tests.inv where k = 's1')::uuid;
begin;
set local role service_role;
insert into tests.inv select 'claim4', c.active || '|' || c.golfers || '|' || c.sent_state from public.claim_calendar_invites(10) c
 where c.session_id = (select v from tests.inv where k = 's1')::uuid;
-- A failed send stays queued for later.
select public.fail_calendar_invite((select v from tests.inv where k = 's1')::uuid, 'SMTP down');
commit;
do $$ begin
  perform tests.assert((select v from tests.inv where k = 'claim4') = 'false|0|active', 'a cancelled lesson is claimed as no longer active: '
    || coalesce((select v from tests.inv where k = 'claim4'), 'missing'));
  perform tests.assert((select last_error = 'SMTP down' and not_before > now() + interval '5 minutes' from app_private.calendar_invite_queue
                         where session_id = (select v from tests.inv where k = 's1')::uuid), 'a failed send waits and keeps the reason');
end $$;

-- 5. Turning off forgets everything for that coach
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.set_calendar_invites(false);
commit;
do $$ begin
  perform tests.assert(not exists (select 1 from public.coach_calendar_invites where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')),
    'invitations are off');
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 0, 'nothing is left in the queue');
  perform tests.assert(not exists (select 1 from app_private.calendar_invites_sent where coach_id = tests.coach('a0000000-0000-0000-0000-000000000003')),
    'and nothing more will be sent');
end $$;
update public.bookings set status = 'confirmed', cancelled_at = null where session_id = (select v from tests.inv where k = 's1')::uuid;
do $$ begin
  perform tests.assert(tests.queued((select v from tests.inv where k = 's1')::uuid) = 0, 'later changes are not queued while off');
  perform tests.assert(not has_function_privilege('authenticated', 'public.claim_calendar_invites(integer)', 'execute')
                   and not has_function_privilege('authenticated', 'public.finish_calendar_invite(uuid, integer, uuid, text, integer, text, text)', 'execute')
                   and not has_function_privilege('anon', 'public.set_calendar_invites(boolean)', 'execute'),
    'worker functions are server-only');
end $$;

-- Leave the data as the other suites expect.
delete from public.bookings where session_id in ((select v from tests.inv where k = 's1')::uuid, (select v from tests.inv where k = 's2')::uuid);
delete from public.lesson_sessions where id in ((select v from tests.inv where k = 's1')::uuid, (select v from tests.inv where k = 's2')::uuid);

select 'calendar invites suite passed' as result;
