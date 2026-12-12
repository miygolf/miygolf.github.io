-- =============================================================================
-- NUSA Golf Academy · Migration 0009 · Access helper functions for RLS.
--
-- All helpers: SECURITY DEFINER (so they can read role tables without recursive
-- RLS), STABLE, empty search_path, live in app_private (not exposed by the API).
-- A suspended or archived profile has NO roles as far as the database is concerned.
-- Policies call them as (select app_private.fn()) so Postgres evaluates them once
-- per statement instead of once per row.
-- =============================================================================

create or replace function app_private.has_role(p_role_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = (select auth.uid())
      and r.key = p_role_key
      and p.status = 'active'
  );
$$;

create or replace function app_private.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.has_role('super_admin');
$$;

create or replace function app_private.has_permission(p_permission_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_super_admin()
      or exists (
        select 1
        from public.user_roles ur
        join public.role_permissions rp on rp.role_id = ur.role_id
        join public.profiles p on p.id = ur.user_id
        where ur.user_id = (select auth.uid())
          and rp.permission_key = p_permission_key
          and p.status = 'active'
      );
$$;

create or replace function app_private.my_coach_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select c.id
  from public.coaches c
  where c.profile_id = (select auth.uid())
    and c.is_active
    and app_private.has_role('coach');
$$;

create or replace function app_private.my_parent_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select pa.id
  from public.parents pa
  where pa.profile_id = (select auth.uid())
    and app_private.has_role('parent');
$$;

-- Students the caller IS (own student record) or is GUARDIAN of.
create or replace function app_private.my_student_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct sid), '{}')
  from (
    select s.id as sid
    from public.students s
    where s.profile_id = (select auth.uid())
      and app_private.has_role('student')
    union all
    select ps.student_id
    from public.parent_students ps
    where ps.parent_id = app_private.my_parent_id()
  ) x;
$$;

-- Students the caller may BOOK for (self, or guardian with can_book).
create or replace function app_private.bookable_student_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct sid), '{}')
  from (
    select s.id as sid
    from public.students s
    where s.profile_id = (select auth.uid())
      and s.status = 'active'
      and app_private.has_role('student')
    union all
    select ps.student_id
    from public.parent_students ps
    join public.students s on s.id = ps.student_id and s.status = 'active'
    where ps.parent_id = app_private.my_parent_id()
      and ps.can_book
  ) x;
$$;

-- Students the caller teaches: assigned, or has a (non-rejected) booking with.
create or replace function app_private.coach_student_ids()
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct sid), '{}')
  from (
    select sc.student_id as sid
    from public.student_coaches sc
    where sc.coach_id = app_private.my_coach_id()
    union all
    select b.student_id
    from public.bookings b
    where b.coach_id = app_private.my_coach_id()
      and b.status <> 'rejected'
  ) x;
$$;

create or replace function app_private.can_view_student(p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_student_id = any (app_private.my_student_ids())
      or p_student_id = any (app_private.coach_student_ids())
      or app_private.has_permission('students.view');
$$;

-- Profiles visible to the caller (beyond their own).
create or replace function app_private.can_view_profile(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_profile_id = (select auth.uid())
      or app_private.has_permission('users.view')
      or app_private.has_permission('students.view')
      or app_private.has_permission('coaches.view')
      -- coach → their students and those students' guardians
      or exists (
        select 1 from public.students s
        where s.profile_id = p_profile_id
          and s.id = any (app_private.coach_student_ids()))
      or exists (
        select 1 from public.parent_students ps
        join public.parents pa on pa.id = ps.parent_id
        where pa.profile_id = p_profile_id
          and ps.student_id = any (app_private.coach_student_ids()))
      -- guardian → linked children who have their own login
      or exists (
        select 1 from public.students s
        where s.profile_id = p_profile_id
          and s.id = any (app_private.my_student_ids()));
$$;

-- Execution rights: authenticated users run helpers only through policies/RPCs.
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
