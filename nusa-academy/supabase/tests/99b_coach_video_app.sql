-- =============================================================================
-- Each coach's own video app link: the coach sets their own, https only;
-- students read it; nobody else's link can be changed.
-- People from suite 10: …01 Ada (Super Admin), …03 Coach Aiman, …04 Coach Bella,
-- …05 Sam (Aiman's student).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
update public.coaches set video_app_name = 'CoachNow', video_app_url = 'https://app.coachnow.io/aiman'
  where profile_id = 'a0000000-0000-0000-0000-000000000003';
do $$ begin
  perform tests.assert((select video_app_url from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003') = 'https://app.coachnow.io/aiman',
    'a coach sets their own link');
end $$;
do $$ declare n int; begin
  with u as (update public.coaches set video_app_url = 'https://evil.example.com' where profile_id = 'a0000000-0000-0000-0000-000000000004' returning 1)
  select count(*) into n from u;
  perform tests.assert(n = 0, 'a coach cannot change another coach''s link');
end $$;
select tests.expect_fail($$update public.coaches set video_app_url = 'javascript:alert(1)' where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'a script link is refused');
select tests.expect_fail($$update public.coaches set video_app_url = 'http://coachnow.io/aiman' where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'a plain http link is refused');
select tests.expect_fail($$update public.coaches set video_app_url = 'https://coach now.io' where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'a link with a space is refused');
select tests.expect_fail($$update public.coaches set video_app_name = repeat('x', 31) where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'a long name is refused');
select tests.expect_fail($$update public.coaches set video_app_name = '' where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'an empty name is stored as null, not empty');
select tests.expect_fail($$update public.coaches set is_active = false where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '42501', 'coaches still cannot change their own status');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam, Aiman's student
set local role authenticated;
do $$ begin
  perform tests.assert(exists (select 1 from public.student_coaches sc join public.coaches c on c.id = sc.coach_id
                        join public.students s on s.id = sc.student_id
                        where s.profile_id = 'a0000000-0000-0000-0000-000000000005' and c.video_app_url = 'https://app.coachnow.io/aiman'),
    'a student reads their coach''s link');
end $$;
do $$ declare n int; begin
  with u as (update public.coaches set video_app_url = null returning 1)
  select count(*) into n from u;
  perform tests.assert(n = 0, 'students cannot change coach links');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
set local role authenticated;
update public.coaches set video_app_name = 'Skillest', video_app_url = 'https://skillest.com/bella'
  where profile_id = 'a0000000-0000-0000-0000-000000000004';
update public.coaches set video_app_name = null, video_app_url = null
  where profile_id in ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000004');
do $$ begin
  perform tests.assert((select count(*) from public.coaches where video_app_url is not null) = 0,
    'staff set and clear any coach''s link');
end $$;
commit;

select 'coach video app suite passed' as result;
