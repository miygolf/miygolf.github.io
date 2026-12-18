-- MIY Golf Performance — Phase 9: coach-approved students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Before: a student who typed a coach's code was linked at once and the coach saw their data.
-- Now: the link starts as "pending". The coach sees only a name until they approve it. A coach can
-- also suspend a student (access stops at once) and reactivate them later.
--
--   pending    — asked to join; the coach sees the name, nothing else.
--   approved   — full coaching link (what every link was before).
--   suspended  — the coach has paused the student: no access to profile, rounds, notes or media.
--
-- Everyone who is linked today stays linked: their links become "approved". The status can only be
-- changed by the functions below (there is no update policy), so a student cannot approve themselves.

-- 1. Status column. Existing rows are backfilled as approved, then new rows default to pending.
alter table public.coach_links add column if not exists status text not null default 'approved';
alter table public.coach_links add column if not exists decided_at timestamptz;
do $$ begin
  alter table public.coach_links add constraint coach_links_status_check
    check (status in ('pending', 'approved', 'suspended'));
exception when duplicate_object then null;
end $$;
alter table public.coach_links alter column status set default 'pending';

-- 2. "Is the coach of" now means an APPROVED link. Every rule that uses it (profiles, rounds,
--    lessons, packages, drills, assessments, videos) is therefore closed to pending and suspended links.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student and l.status = 'approved'
  );
$$;

-- 3. The student asks to join the coach who owns `coach_code`. Always starts as pending.
drop function if exists public.link_coach(text);
create function public.link_coach(coach_code text)
returns table (coach_id uuid, full_name text, status text) language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  coach uuid;
  st text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select cc.coach_id into coach from public.coach_codes cc where cc.code = upper(regexp_replace(coach_code, '\s', '', 'g'));
  if coach is null then raise exception 'No coach has that code. Check it with your coach.' using errcode = 'P0002'; end if;
  if coach = me then raise exception 'That is your own coach code.' using errcode = '22023'; end if;
  insert into public.coach_links (coach_id, student_id, status) values (coach, me, 'pending') on conflict do nothing;
  select l.status into st from public.coach_links l where l.coach_id = coach and l.student_id = me;
  return query select coach, coalesce((select p.full_name from public.profiles p where p.id = coach), ''), st;
end;
$$;

-- 4. The coaches the signed-in student has asked, with the state of each request.
drop function if exists public.my_coaches();
create function public.my_coaches()
returns table (coach_id uuid, full_name text, home_club text, linked_at timestamptz, status text)
language sql stable security definer set search_path = '' as $$
  select l.coach_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status
  from public.coach_links l left join public.profiles p on p.id = l.coach_id
  where l.student_id = (select auth.uid())
  order by l.created_at;
$$;

-- 5. The signed-in coach's students in every state. A pending student's profile is closed to the
--    coach, so this gives only what is needed to decide: name, home club and when they asked.
create or replace function public.coach_clients()
returns table (student_id uuid, full_name text, home_club text, requested_at timestamptz, status text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.student_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status, l.decided_at
  from public.coach_links l left join public.profiles p on p.id = l.student_id
  where l.coach_id = (select auth.uid())
  order by (l.status = 'pending') desc, l.created_at desc;
$$;

-- 6. The coach approves, suspends or reactivates. Declining a request or removing a student is a
--    delete of the link (already allowed for both sides).
create or replace function public.set_client_status(p_student uuid, p_status text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cur text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_status not in ('approved', 'suspended') then
    raise exception 'Status must be approved or suspended.' using errcode = '22023';
  end if;
  select l.status into cur from public.coach_links l where l.coach_id = me and l.student_id = p_student for update;
  if cur is null then raise exception 'That student is not linked to you.' using errcode = 'P0002'; end if;
  if cur = 'pending' and p_status = 'suspended' then
    raise exception 'Approve the request first, or decline it.' using errcode = '22023';
  end if;
  update public.coach_links set status = p_status, decided_at = now() where coach_id = me and student_id = p_student;
  return p_status;
end;
$$;

revoke execute on function public.link_coach(text) from public, anon;
revoke execute on function public.my_coaches() from public, anon;
revoke execute on function public.coach_clients() from public, anon;
revoke execute on function public.set_client_status(uuid, text) from public, anon;
grant execute on function public.link_coach(text) to authenticated;
grant execute on function public.my_coaches() to authenticated;
grant execute on function public.coach_clients() to authenticated;
grant execute on function public.set_client_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';
