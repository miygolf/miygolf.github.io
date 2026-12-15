-- =============================================================================
-- Owner role: the academy owner runs everything a Super Admin does, but cannot
-- overwrite a Super Admin.
--
-- An Owner holds every permission and opens the Super Admin portal. An Owner
-- can grant and remove the Manager role, change role permissions and suspend
-- managers and other staff. Only a Super Admin can:
--   * grant or remove the Super Admin and Owner roles;
--   * change anything on a Super Admin's account (roles, suspension);
--   * suspend or reactivate an Owner;
--   * (as before) Super Admin and Owner always hold every permission.
-- =============================================================================

insert into public.roles (key, name, description, is_system, sort_order) values
  ('owner', 'Owner', 'Academy owner: every permission, but cannot change a Super Admin.', true, 2)
on conflict (key) do nothing;
update public.roles
  set sort_order = case key when 'manager' then 3 when 'coach' then 4 when 'student' then 5 when 'parent' then 6 end
  where key in ('manager', 'coach', 'student', 'parent');

create or replace function app_private.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.has_role('owner');
$$;

-- Super Admin or Owner: the academy's full administrators.
create or replace function app_private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_super_admin() or app_private.is_owner();
$$;


create or replace function app_private.has_permission(p_permission_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_admin()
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

-- True when the person holds the role (whatever their account status).
create or replace function app_private.user_has_role(p_user_id uuid, p_role_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id and r.key = p_role_key);
$$;

-- Who may grant or remove a role, and change a person's account.
create or replace function app_private.assert_can_change_user(p_user_id uuid, p_role_key text default null)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if app_private.is_super_admin() then
    return;
  end if;
  if app_private.user_has_role(p_user_id, 'super_admin') then
    raise exception 'Only a Super Admin can change a Super Admin''s account' using errcode = '42501', hint = 'SUPER_ADMIN_PROTECTED';
  end if;
  if p_role_key in ('super_admin', 'owner') then
    raise exception 'Only a Super Admin can grant or remove the % role', p_role_key using errcode = '42501';
  end if;
  if p_role_key = 'manager' and not app_private.is_owner() then
    raise exception 'Only a Super Admin or the Owner can grant or remove the manager role' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.grant_role(p_user_id uuid, p_role_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id uuid;
  v_name text;
begin
  perform app_private.assert_can_change_user(p_user_id, p_role_key);

  select id into v_role_id from public.roles where key = p_role_key;
  if v_role_id is null then
    raise exception 'Unknown role %', p_role_key using errcode = 'P0001', hint = 'UNKNOWN_ROLE';
  end if;
  select full_name into v_name from public.profiles where id = p_user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0001', hint = 'USER_NOT_FOUND';
  end if;

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid())
  on conflict do nothing;

  if p_role_key = 'coach' then
    insert into public.coaches (profile_id, display_name)
    values (p_user_id, coalesce(nullif(v_name, ''), 'Coach'))
    on conflict (profile_id) do update set is_active = true;
  elsif p_role_key = 'parent' then
    insert into public.parents (profile_id) values (p_user_id) on conflict (profile_id) do nothing;
  elsif p_role_key = 'student' then
    insert into public.students (profile_id, first_name, last_name, created_by)
    select p_user_id,
           coalesce(nullif(split_part(v_name, ' ', 1), ''), 'Student'),
           trim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)),
           auth.uid()
    where not exists (select 1 from public.students where profile_id = p_user_id);
  end if;

  update public.profiles set status = 'active' where id = p_user_id and status = 'invited';
end;
$$;

create or replace function public.revoke_role(p_user_id uuid, p_role_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role_id uuid;
begin
  perform app_private.assert_can_change_user(p_user_id, p_role_key);

  select id into v_role_id from public.roles where key = p_role_key;

  if p_role_key = 'super_admin' and (
       select count(*) from public.user_roles ur
       join public.profiles p on p.id = ur.user_id and p.status = 'active'
       where ur.role_id = v_role_id and ur.user_id <> p_user_id) = 0 then
    raise exception 'The academy must keep at least one active Super Admin'
      using errcode = 'P0001', hint = 'LAST_SUPER_ADMIN';
  end if;

  delete from public.user_roles where user_id = p_user_id and role_id = v_role_id;

  if p_role_key = 'coach' then
    update public.coaches set is_active = false where profile_id = p_user_id;
  end if;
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
    raise exception 'Only a Super Admin or the Owner can change role permissions' using errcode = '42501';
  end if;
  if p_role_key in ('super_admin', 'owner') then
    raise exception 'Super Admin and Owner always have every permission' using errcode = 'P0001', hint = 'IMMUTABLE_ROLE';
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
  if not app_private.is_super_admin() and app_private.user_has_role(p_user_id, 'owner') then
    raise exception 'Only a Super Admin can change an Owner''s account' using errcode = '42501';
  end if;
  if not app_private.is_admin() and app_private.user_has_role(p_user_id, 'manager') then
    raise exception 'Only a Super Admin or the Owner can change an admin account' using errcode = '42501';
  end if;
  update public.profiles set status = p_status where id = p_user_id;
end;
$$;

drop policy if exists settings_insert on public.system_settings;
create policy settings_insert on public.system_settings for insert to authenticated
  with check ((select app_private.is_admin()));

-- Announcements to staff reach Owners too.
create or replace function public.send_announcement(
  p_title text, p_body text, p_audience text, p_link text default null,
  p_location_id uuid default null, p_send_external boolean default true)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(btrim(p_title), '');
  v_body text := nullif(btrim(p_body), '');
  v_link text := nullif(btrim(p_link), '');
  v_id uuid;
  v_n integer;
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_title is null or char_length(v_title) > 160 then
    raise exception 'A title is needed' using errcode = 'P0001', hint = 'TITLE_REQUIRED';
  end if;
  if v_body is null or char_length(v_body) > 1000 then
    raise exception 'A message is needed' using errcode = 'P0001', hint = 'MESSAGE_REQUIRED';
  end if;
  if p_audience is null or p_audience not in ('everyone', 'students', 'parents', 'coaches', 'staff') then
    raise exception 'Unknown audience' using errcode = 'P0001', hint = 'AUDIENCE_INVALID';
  end if;
  if v_link is not null and v_link !~ '^/[A-Za-z0-9/_?=&.%-]*$' then
    raise exception 'Links must be a page in the app, starting with /' using errcode = 'P0001', hint = 'LINK_INVALID';
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations where id = p_location_id) then
    raise exception 'Unknown location' using errcode = 'P0001', hint = 'LOCATION_INVALID';
  end if;

  insert into public.announcements (title, body, link, audience, location_id, send_external, sent_by)
  values (v_title, v_body, v_link, p_audience, p_location_id, coalesce(p_send_external, true), auth.uid())
  returning id into v_id;

  insert into public.notifications (recipient_id, type, title, body, link, data)
  select r.pid, 'system', v_title, v_body, v_link,
         jsonb_build_object('announcement_id', v_id, 'in_app_only', not coalesce(p_send_external, true))
  from (
    select s.profile_id as pid from public.students s
    where p_audience in ('everyone', 'students') and s.profile_id is not null and s.status <> 'archived'
      and (p_location_id is null or s.home_location_id = p_location_id)
    union
    select pa.profile_id from public.parents pa
    where p_audience in ('everyone', 'parents')
      and exists (select 1 from public.parent_students ps join public.students s on s.id = ps.student_id
                  where ps.parent_id = pa.id and s.status <> 'archived'
                    and (p_location_id is null or s.home_location_id = p_location_id))
    union
    select c.profile_id from public.coaches c
    where p_audience in ('everyone', 'coaches') and c.is_active
      and (p_location_id is null or exists (select 1 from public.coach_locations cl
                                            where cl.coach_id = c.id and cl.location_id = p_location_id))
    union
    select ur.user_id from public.user_roles ur join public.roles ro on ro.id = ur.role_id
    where p_audience in ('everyone', 'staff') and ro.key in ('super_admin', 'owner', 'manager')
  ) r
  join public.profiles p on p.id = r.pid and p.status = 'active';
  get diagnostics v_n = row_count;

  update public.announcements set recipients = v_n where id = v_id;
  return v_n;
end;
$$;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
