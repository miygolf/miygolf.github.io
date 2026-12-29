-- Two-step sign-in for Nusa Planner (js/v-mfa.js). Once someone has switched it on, a password alone no longer opens their planner:
-- the server wants the 6-digit code from their authenticator app too. People who have not switched it on notice nothing.
-- Run after supabase_capture.sql, supabase_pro.sql, supabase_couple.sql and supabase_push.sql, and again whenever one of them is run again.
-- Safe to run again. Covers only the planner's own rows (pln_*, plf_receipt) in the shared table; outsource/supabase_two_step.sql covers all the apps.
-- A lost phone: delete the person's factor under Authentication, Users (or: delete from auth.mfa_factors where user_id = '...').
create or replace function public.planner_mfa_ok() returns boolean language sql stable security definer set search_path = '' as
$$ select auth.uid() is null or coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified') $$;
revoke all on function public.planner_mfa_ok() from public, anon;
grant execute on function public.planner_mfa_ok() to authenticated;

-- reading and writing the planner's rows ("restrictive": on top of the rules that are there already)
drop policy if exists planner_mfa on public.outsource_records;
create policy planner_mfa on public.outsource_records as restrictive for all to authenticated
  using (not (col like 'pln\_%' or col = 'plf_receipt') or (select public.planner_mfa_ok()))
  with check (not (col like 'pln\_%' or col = 'plf_receipt') or (select public.planner_mfa_ok()));
drop policy if exists planner_mfa on public.planner_captures;
create policy planner_mfa on public.planner_captures as restrictive for all to authenticated using ((select public.planner_mfa_ok()));
drop policy if exists planner_mfa on public.planner_shared;
create policy planner_mfa on public.planner_shared as restrictive for all to authenticated
  using ((select public.planner_mfa_ok())) with check ((select public.planner_mfa_ok()));

-- the planner's functions work past those rules, so what they change is checked here. auth.uid() is empty for automatic capture and the timer.
create or replace function public.planner_mfa_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.planner_mfa_ok() then raise exception 'Two-step code needed' using errcode = '42501'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
do $$ declare t text; begin
  foreach t in array array['planner_capture_keys', 'planner_codes', 'planner_pro', 'planner_couples', 'planner_couple_invites', 'planner_push_devices', 'planner_push_queue'] loop
    execute format('drop trigger if exists planner_mfa_guard on public.%I', t);
    execute format('create trigger planner_mfa_guard before insert or update or delete on public.%I for each row execute function public.planner_mfa_guard()', t);
  end loop;
end $$;

-- and what they show: the owner's list of codes, and an open invite code for Couple Sharing
create or replace function public.planner_is_owner(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.planner_owners where user_id = u) and (u is distinct from auth.uid() or public.planner_mfa_ok()) $$;
create or replace function public.planner_couple_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.planner_couples;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.planner_mfa_ok() then raise exception 'Two-step code needed' using errcode = '42501'; end if;
  select * into c from public.planner_couples where me in (a, b);
  return jsonb_build_object('on', public.planner_is_pro(me),
    'couple', case when c.id is null then null else jsonb_build_object('id', c.id, 'since', c.made_at, 'name', case when c.a = me then c.a_name else c.b_name end,
      'spouse', jsonb_build_object('id', case when c.a = me then c.b else c.a end, 'name', case when c.a = me then c.b_name else c.a_name end)) end,
    'invite', (select jsonb_build_object('code', code, 'until', until) from public.planner_couple_invites where user_id = me and until > now() and c.id is null));
end $$;
