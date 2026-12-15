-- =============================================================================
-- The Owner is hidden.
--
-- Only an Owner sees who the Owner is: nobody else, not even a Super Admin,
-- sees an Owner's profile, roles or audit entries, the Owner role itself, or an
-- Owner's name on a failed notification. Things an Owner does stay in the audit
-- log, with no name ("System").
--
-- The Owner role is no longer granted or removed in the app at all: it is set
-- and removed only in the database (Supabase SQL Editor, see DEPLOYMENT.md).
-- To anyone who is not an Owner, an Owner's account answers "User not found".
-- =============================================================================

-- Is this person visible to the caller as far as the Owner rule goes?
create or replace function app_private.owner_visible(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_profile_id is null
      or p_profile_id = (select auth.uid())
      or app_private.is_owner()
      or not app_private.user_has_role(p_profile_id, 'owner');
$$;

-- Profiles visible to the caller (beyond their own): as before, but an Owner
-- only to themself and to other Owners.
create or replace function app_private.can_view_profile(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.owner_visible(p_profile_id) and (
         p_profile_id = (select auth.uid())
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
          and s.id = any (app_private.my_student_ids())));
$$;

-- Role assignments: an Owner's are hidden, all of them.
drop policy if exists user_roles_select on public.user_roles;
create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = (select auth.uid())
         or ((select app_private.has_permission('users.view')) and app_private.owner_visible(user_id)));

-- The Owner role itself is listed only to Owners.
drop policy if exists roles_select on public.roles;
create policy roles_select on public.roles for select to authenticated
  using (key <> 'owner' or (select app_private.is_owner()));
drop policy if exists role_permissions_select on public.role_permissions;
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (role_id <> (select id from public.roles where key = 'owner') or (select app_private.is_owner()));

-- Audit entries about an Owner (their profile, their roles, the Owner role,
-- or a row that belongs to them) are shown only to Owners.
create or replace function app_private.audit_about_owner(p_table text, p_record uuid, p_old jsonb, p_new jsonb)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (p_table = 'profiles' and not app_private.owner_visible(p_record))
      or (p_table = 'user_roles' and (
            coalesce(p_new ->> 'role_id', p_old ->> 'role_id') = (select id::text from public.roles where key = 'owner')
            or not app_private.owner_visible(coalesce(p_new ->> 'user_id', p_old ->> 'user_id')::uuid)))
      or not app_private.owner_visible(coalesce(p_new ->> 'profile_id', p_old ->> 'profile_id')::uuid);
$$;

drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select to authenticated
  using ((select app_private.has_permission('audit.view'))
         and ((select app_private.is_owner()) or not app_private.audit_about_owner(table_name, record_id, old_data, new_data)));

-- Who may change whom. New: the Owner role is never granted or removed in the
-- app, and an Owner's account is "not found" to anyone but an Owner.
create or replace function app_private.assert_can_change_user(p_user_id uuid, p_role_key text default null)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if not app_private.owner_visible(p_user_id) then
    raise exception 'User not found' using errcode = 'P0001', hint = 'USER_NOT_FOUND';
  end if;
  if p_role_key = 'owner' then
    raise exception 'Unknown role %', p_role_key using errcode = 'P0001', hint = 'UNKNOWN_ROLE';
  end if;
  if app_private.user_has_role(p_user_id, 'super_admin') and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can change a Super Admin''s account' using errcode = '42501', hint = 'SUPER_ADMIN_PROTECTED';
  end if;
  if app_private.user_has_role(p_user_id, 'owner')
     and (p_user_id is distinct from auth.uid() or p_role_key is null or p_role_key = 'super_admin') then
    raise exception 'An Owner''s account cannot be changed in the app' using errcode = '42501';
  end if;
  if app_private.is_super_admin() then
    return;
  end if;
  if p_role_key = 'super_admin' then
    raise exception 'Only a Super Admin can grant or remove the super_admin role' using errcode = '42501';
  end if;
  if p_role_key = 'manager' and not app_private.is_owner() then
    raise exception 'Only a Super Admin can grant or remove the manager role' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.set_profile_status(p_user_id uuid, p_status public.profile_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.assert_can_change_user(p_user_id);
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own account status' using errcode = 'P0001', hint = 'SELF_STATUS';
  end if;
  if not app_private.is_admin() and app_private.user_has_role(p_user_id, 'manager') then
    raise exception 'Only a Super Admin can change an admin account' using errcode = '42501';
  end if;
  update public.profiles set status = p_status where id = p_user_id;
end;
$$;

create or replace function public.set_role_permission(p_role_key text, p_permission_key text, p_granted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id uuid;
begin
  if not app_private.is_admin() then
    raise exception 'Only a Super Admin can change role permissions' using errcode = '42501';
  end if;
  if p_role_key = 'owner' and not app_private.is_owner() then
    raise exception 'Unknown role %', p_role_key using errcode = 'P0001', hint = 'UNKNOWN_ROLE';
  end if;
  if p_role_key in ('super_admin', 'owner') then
    raise exception 'This role always has every permission' using errcode = 'P0001', hint = 'IMMUTABLE_ROLE';
  end if;
  select id into v_role_id from public.roles where key = p_role_key;
  if v_role_id is null then
    raise exception 'Unknown role %', p_role_key using errcode = 'P0001', hint = 'UNKNOWN_ROLE';
  end if;
  if not exists (select 1 from public.permissions where key = p_permission_key) then
    raise exception 'Unknown permission %', p_permission_key using errcode = 'P0001', hint = 'UNKNOWN_PERMISSION';
  end if;

  if p_granted then
    insert into public.role_permissions (role_id, permission_key, granted_by)
    values (v_role_id, p_permission_key, auth.uid())
    on conflict do nothing;
  else
    delete from public.role_permissions where role_id = v_role_id and permission_key = p_permission_key;
  end if;
end;
$$;

-- Delivery problems: no Owner's name for anyone but an Owner.
create or replace function public.outbox_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'email_enabled', app_private.setting_bool('notifications.email_enabled', true),
    'whatsapp_enabled', app_private.setting_bool('notifications.whatsapp_enabled', false),
    'push_enabled', app_private.setting_bool('notifications.push_enabled', true),
    'push_devices', (select count(*) from public.push_subscriptions),
    'counts', coalesce((
      select jsonb_object_agg(k, n) from (
        select o.channel::text || '.' || o.status::text as k, count(*) as n
        from public.notification_outbox o where o.created_at > now() - interval '30 days'
        group by 1) t), '{}'::jsonb),
    'due', (select count(*) from public.notification_outbox o where o.status = 'pending' and o.next_attempt_at <= now()),
    'problems', coalesce((
      select jsonb_agg(t order by t.at desc) from (
        select o.id, o.channel, o.status, o.attempts, o.updated_at as at, n.title,
               case when app_private.owner_visible(p.id) then o.last_error end as error,
               case when app_private.owner_visible(p.id) then p.full_name end as recipient
        from public.notification_outbox o
        join public.notifications n on n.id = o.notification_id
        join public.profiles p on p.id = n.recipient_id
        where o.status in ('failed', 'skipped') or (o.status = 'pending' and o.attempts > 0)
        order by o.updated_at desc
        limit 25) t), '[]'::jsonb));
end;
$$;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
