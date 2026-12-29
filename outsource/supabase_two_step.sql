-- Two-step sign-in for every app on this Supabase project: portal, Outsource, Riise Claim, NGShot and Nusa Planner.
-- Once someone has switched it on (in Nusa Planner), the server answers none of their requests until the sign-in was made
-- with the 6-digit code too. People who have not switched it on notice nothing.
-- Run after planner/supabase_mfa.sql (it holds the rule itself, planner_mfa_ok). Safe to run again.
--
-- Why a check before each request, and not more row rules: a row rule answers "no rows", and NGShot reads "no rows" as
-- "deleted in the cloud" and would clear the rounds on that phone. A refusal is an error: every app keeps its data and tries again.
-- For the same reason the message must not contain the words "row-level security".
--
-- To switch this off again:
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--   drop policy if exists "two-step code" on storage.objects;
-- A lost phone: delete the person's factor under Authentication, Users (or: delete from auth.mfa_factors where user_id = '...').

create or replace function public.two_step_check() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.planner_mfa_ok() then
    raise exception 'Two-step code needed. Sign out, then sign in again with your code.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.two_step_check() from public;
grant execute on function public.two_step_check() to anon, authenticated, service_role;

-- tables and functions: the Data API runs this before every request
alter role authenticator set pgrst.db_pre_request = 'public.two_step_check';
notify pgrst, 'reload config';

-- files (NGShot lesson videos) do not go through the Data API, so they need a rule of their own
drop policy if exists "two-step code" on storage.objects;
create policy "two-step code" on storage.objects as restrictive for all to authenticated
  using ((select public.planner_mfa_ok())) with check ((select public.planner_mfa_ok()));
