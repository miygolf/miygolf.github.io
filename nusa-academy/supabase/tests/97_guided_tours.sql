-- =============================================================================
-- Guided tours: each person records and reads only their own; a tour is
-- recorded once; unknown tours and signed-out visitors are refused.
-- People from suite 10: …03 Coach Aiman, …05 Sam (student), …07 Pat (parent).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.guided_tours_seen) = 0, 'nothing seen yet');
end $$;
insert into public.guided_tours_seen (tour) values ('student');
insert into public.guided_tours_seen (tour) values ('student') on conflict do nothing;
do $$ begin
  perform tests.assert((select count(*) from public.guided_tours_seen where tour = 'student') = 1, 'a tour is recorded once');
end $$;
select tests.expect_fail($$insert into public.guided_tours_seen (tour) values ('finance')$$, '23514', 'unknown tours are refused');
select tests.expect_fail($$insert into public.guided_tours_seen (profile_id, tour)
  values ('a0000000-0000-0000-0000-000000000007', 'parent')$$, '42501', 'nobody records a tour for someone else');
select tests.expect_fail($$update public.guided_tours_seen set seen_at = now()$$, '42501', 'rows cannot be changed');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.guided_tours_seen) = 0, 'others'' tours are not visible');
end $$;
insert into public.guided_tours_seen (tour) values ('coach');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Super Admin
set local role authenticated;
insert into public.guided_tours_seen (tour) values ('admin'), ('manager');
do $$ begin
  perform tests.assert((select count(*) from public.guided_tours_seen) = 2, 'the admin and manager tours are recorded');
end $$;
commit;

begin;
set local role anon;
select tests.expect_fail('select * from public.guided_tours_seen', '42501', 'signed-out visitors cannot read tours');
commit;

do $$ begin
  perform tests.assert((select count(*) from public.guided_tours_seen) = 4, 'four tours recorded in all');
end $$;

select 'guided tours suite passed' as result;
