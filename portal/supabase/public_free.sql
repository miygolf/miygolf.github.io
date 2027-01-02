-- The free times on the public website (miy.nusagolf.com): the same list that the student pages show, readable without a page id.
-- Run after student_pages.sql. Safe to run again.
--
-- It gives days and start times only: no names, no places, no lesson and no page id. The list is empty (null) when the coach switches
-- "free times" off in the portal, because the portal then takes its free-times row away; the website falls back to the working hours.
--
-- To take it out again:  drop function public.portal_free();

create or replace function public.portal_free() returns jsonb language sql stable security definer set search_path = '' as
$$
  select jsonb_build_object('day', p.body ->> 'day', 'free', p.body -> 'free')
  from public.portal_pages p
  where jsonb_typeof(p.body -> 'free') = 'array' and p.body ->> 'day' ~ '^\d{4}-\d\d-\d\d$' and public.planner_is_owner(p.owner)
  order by p.updated_at desc limit 1
$$;
revoke all on function public.portal_free() from public;
grant execute on function public.portal_free() to anon, authenticated;
notify pgrst, 'reload schema';
