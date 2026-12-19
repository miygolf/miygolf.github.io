-- =============================================================================
-- Lesson invitations for students and parents: a confirmed booking is queued;
-- the claim names the student (own login) and linked parents; a request is not
-- queued; a moved lesson is queued again; anyone can turn theirs off (and on,
-- which sends their coming lessons); a cancelled booking is claimed as gone;
-- only the server reads the queue.
-- People from suite 10: …03 Coach Aiman, …05 Sam (adult student), …07 Pat
-- (parent of Jay, a junior without a login).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create table tests.sinv (k text primary key, v text);
grant all on tests.sinv to authenticated, service_role;
create function tests.squeued(p_booking uuid) returns integer language sql stable security definer as $$
  select count(*)::integer from app_private.student_invite_queue where booking_id = p_booking;
$$;
grant execute on function tests.squeued(uuid) to authenticated, service_role;

-- A lesson for Sam and one for Jay (Coach Aiman), and a request for Sam.
do $$
declare v_coach uuid := tests.coach('a0000000-0000-0000-0000-000000000003'); v_loc uuid; v_prog uuid;
        v_at timestamptz; v_s uuid; v_b uuid; v_who text; v_student uuid; i integer := 0;
begin
  select cl.location_id, pl.programme_id into v_loc, v_prog
  from public.coach_locations cl join public.programme_locations pl on pl.location_id = cl.location_id
  where cl.coach_id = v_coach limit 1;
  foreach v_who in array array['sam', 'jay', 'req'] loop
    i := i + 1;
    v_student := case when v_who = 'jay' then (select id from public.students where first_name = 'Jay')
                      else tests.student('a0000000-0000-0000-0000-000000000005') end;
    v_at := date_trunc('day', now()) + interval '6 days' + make_interval(hours => i * 3, mins => 17);
    while exists (select 1 from public.lesson_sessions s where s.coach_id = v_coach
                  and s.during && tstzrange(v_at - interval '1 hour', v_at + interval '3 hours'))
       or exists (select 1 from public.bookings b where b.student_id = v_student
                  and b.during && tstzrange(v_at - interval '1 hour', v_at + interval '3 hours')) loop
      v_at := v_at + interval '1 hour';
    end loop;
    if v_who = 'req' then
      insert into public.bookings (student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
      values (v_student, v_coach, v_loc, v_prog, v_at, v_at + interval '1 hour', 'requested', 'manual_request') returning id into v_b;
    else
      insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
      values (v_coach, v_loc, v_prog, v_at, v_at + interval '1 hour') returning id into v_s;
      insert into public.bookings (session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at, status, method)
      values (v_s, v_student, v_coach, v_loc, v_prog, v_at, v_at + interval '1 hour', 'confirmed', 'staff_created') returning id into v_b;
      insert into tests.sinv values (v_who || '_session', v_s::text);
    end if;
    insert into tests.sinv values (v_who, v_b::text);
  end loop;
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'sam')::uuid) = 1, 'a confirmed booking is queued');
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'jay')::uuid) = 1, 'a junior''s booking is queued');
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'req')::uuid) = 0, 'a request waiting for approval is not');
end $$;

-- 1. The app cannot touch the queue
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail('select * from app_private.student_invite_queue', '42501', 'the queue is out of the app''s reach');
select tests.expect_fail('select * from public.claim_student_invites(5)', '42501', 'only the server claims the queue');
select tests.expect_fail('select * from public.calendar_invite_optouts', '42501', 'the opt-out list is read through functions only');
insert into tests.sinv select 'enabled0', public.my_calendar_invites_enabled()::text;
commit;

-- 2. The worker sees who gets it
begin;
set local role service_role;
insert into tests.sinv
  select case when c.booking_id = (select v from tests.sinv where k = 'sam')::uuid then 'claim_sam' else 'claim_jay' end,
         case when c.booking_id = (select v from tests.sinv where k = 'sam')::uuid
              then c.active || '|' || (select string_agg((r->>'email') || ':' || (r->>'role') || ':' || (r->>'off'), ',') from jsonb_array_elements(c.recipients) r)
                   || '|' || jsonb_array_length(c.sent) || '|' || c.student_name
              else c.active || '|' || (select string_agg((r->>'email') || ':' || (r->>'role'), ',') from jsonb_array_elements(c.recipients) r) end
  from public.claim_student_invites(100) c
  where c.booking_id in ((select v from tests.sinv where k = 'sam')::uuid, (select v from tests.sinv where k = 'jay')::uuid);
commit;
do $$ begin
  perform tests.assert((select v from tests.sinv where k = 'enabled0') = 'true', 'invitations are on by default');
  perform tests.assert((select v from tests.sinv where k = 'claim_sam') = 'true|stua@nusa.test:student:false|0|Sam',
    'an adult student gets their own lessons: ' || coalesce((select v from tests.sinv where k = 'claim_sam'), 'missing'));
  perform tests.assert((select v from tests.sinv where k = 'claim_jay') = 'true|parp@nusa.test:parent',
    'a junior''s lessons go to the parent: ' || coalesce((select v from tests.sinv where k = 'claim_jay'), 'missing'));
end $$;

-- 3. Finishing records what went out; a moved lesson is queued again
begin;
set local role service_role;
select public.finish_student_invite((select v from tests.sinv where k = 'sam')::uuid, 1,
  jsonb_build_array(jsonb_build_object('profile_id', 'a0000000-0000-0000-0000-000000000005', 'email', 'stua@nusa.test',
                                       'sequence', 0, 'state', 'active', 'fingerprint', 'fp1')));
commit;
do $$ begin
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'sam')::uuid) = 0, 'finishing clears the queue entry');
  perform tests.assert(exists (select 1 from app_private.student_invites_sent where booking_id = (select v from tests.sinv where k = 'sam')::uuid
                               and state = 'active' and sequence = 0), 'what was sent is recorded');
end $$;
update public.lesson_sessions set starts_at = starts_at + interval '15 minutes', ends_at = ends_at + interval '15 minutes'
 where id = (select v from tests.sinv where k = 'sam_session')::uuid;
do $$ begin
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'sam')::uuid) = 1, 'a moved lesson is queued again');
end $$;

-- 4. Turning off: the claim says so (nothing is sent to them); turning on sends the coming lessons
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select public.set_my_calendar_invites(false);
insert into tests.sinv select 'enabled1', public.my_calendar_invites_enabled()::text;
commit;
begin;
set local role service_role;
insert into tests.sinv
  select 'claim_off', (select string_agg(r->>'off', ',') from jsonb_array_elements(c.recipients) r) || '|' || (c.sent->0->>'sequence')
  from public.claim_student_invites(100) c where c.booking_id = (select v from tests.sinv where k = 'sam')::uuid;
select public.finish_student_invite((select v from tests.sinv where k = 'sam')::uuid, 1, '[]');
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select public.set_my_calendar_invites(true);
commit;
do $$ begin
  perform tests.assert((select v from tests.sinv where k = 'enabled1') = 'false', 'the student sees invitations are off');
  perform tests.assert((select v from tests.sinv where k = 'claim_off') = 'true|0',
    'the claim marks them off, next to what they were sent: ' || coalesce((select v from tests.sinv where k = 'claim_off'), 'missing'));
  perform tests.assert(not exists (select 1 from public.calendar_invite_optouts where profile_id = 'a0000000-0000-0000-0000-000000000005'),
    'turning on again removes the opt-out');
  perform tests.assert(tests.squeued((select v from tests.sinv where k = 'sam')::uuid) = 1, 'and queues the coming lessons');
end $$;

-- 5. A cancelled booking is claimed as gone
update public.bookings set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'test'
 where id = (select v from tests.sinv where k = 'sam')::uuid;
begin;
set local role service_role;
insert into tests.sinv select 'claim_cancel', c.active::text || '|' || c.changes
  from public.claim_student_invites(100) c where c.booking_id = (select v from tests.sinv where k = 'sam')::uuid;
select public.fail_student_invite((select v from tests.sinv where k = 'sam')::uuid, 'SMTP down');
commit;
do $$ begin
  perform tests.assert(split_part((select v from tests.sinv where k = 'claim_cancel'), '|', 1) = 'false', 'a cancelled booking is no longer active');
  perform tests.assert((select last_error = 'SMTP down' and not_before > now() + interval '5 minutes' from app_private.student_invite_queue
                         where booking_id = (select v from tests.sinv where k = 'sam')::uuid), 'a failed send waits and keeps the reason');
  perform tests.assert(not has_function_privilege('authenticated', 'public.claim_student_invites(integer)', 'execute')
                   and not has_function_privilege('authenticated', 'public.finish_student_invite(uuid, integer, jsonb)', 'execute')
                   and not has_function_privilege('anon', 'public.set_my_calendar_invites(boolean)', 'execute')
                   and not has_function_privilege('anon', 'public.my_calendar_invites_enabled()', 'execute'),
    'worker functions are server-only; signed-out visitors can call none');
end $$;

-- Leave the data as the other suites expect.
delete from public.bookings where id in (select v::uuid from tests.sinv where k in ('sam', 'jay', 'req'));
delete from public.lesson_sessions where id in (select v::uuid from tests.sinv where k in ('sam_session', 'jay_session'));

select 'student invites suite passed' as result;
