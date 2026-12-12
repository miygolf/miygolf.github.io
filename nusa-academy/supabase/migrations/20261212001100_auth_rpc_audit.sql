-- =============================================================================
-- NUSA Golf Academy · Migration 0011 · Sign-up trigger, access RPCs, role
-- management RPCs and audit triggers.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Sign-up: create profile + role records. Public sign-up can ONLY create a
-- student (18+) or a parent. Any other account_type (e.g. 'staff_invite')
-- creates a profile with no role; staff roles are granted by an admin RPC.
-- ---------------------------------------------------------------------------
create or replace function app_private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta         jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  -- No account_type (dashboard / admin API users) → profile without a role.
  v_type       text := coalesce(meta ->> 'account_type', 'staff_invite');
  v_name       text := left(coalesce(nullif(trim(meta ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1)), 120);
  v_phone      text := nullif(trim(meta ->> 'phone'), '');
  v_version    text;
  v_role_id    uuid;
begin
  if v_phone is not null and v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
    v_phone := null;
  end if;

  if v_type = 'student' and coalesce(meta ->> 'is_adult', 'false') <> 'true' then
    raise exception 'Students under 18 must be registered by a parent or guardian'
      using errcode = 'P0001', hint = 'JUNIOR_NEEDS_GUARDIAN';
  end if;

  insert into public.profiles (id, full_name, email, phone, status)
  values (new.id, v_name, new.email, v_phone,
          case when v_type in ('student', 'parent') then 'active' else 'invited' end::public.profile_status);

  if v_type in ('student', 'parent') then
    select id into v_role_id from public.roles where key = v_type;
    insert into public.user_roles (user_id, role_id) values (new.id, v_role_id);

    if v_type = 'student' then
      insert into public.students (profile_id, first_name, last_name, is_junior, status, created_by)
      values (new.id,
              coalesce(nullif(split_part(v_name, ' ', 1), ''), 'Student'),
              trim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)),
              false, 'active', new.id);
    else
      insert into public.parents (profile_id) values (new.id);
    end if;
  end if;

  select value #>> '{}' into v_version from public.system_settings where key = 'privacy.policy_version';
  if coalesce(meta ->> 'pdpa_consent', 'false') = 'true' then
    insert into public.consent_records (profile_id, consent_type, policy_version)
    values (new.id, 'pdpa_processing', coalesce(v_version, 'unknown'));
  end if;
  if coalesce(meta ->> 'marketing_consent', 'false') = 'true' then
    insert into public.consent_records (profile_id, consent_type, policy_version)
    values (new.id, 'marketing', coalesce(v_version, 'unknown'));
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app_private.handle_new_user();

create or replace function app_private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function app_private.handle_user_email_change();

-- ---------------------------------------------------------------------------
-- get_my_access(): everything the UI needs to route and gate features.
-- ---------------------------------------------------------------------------
create or replace function public.get_my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'full_name', p.full_name,
    'email', p.email,
    'status', p.status,
    'roles', coalesce((
      select jsonb_agg(r.key order by r.sort_order)
      from public.user_roles ur join public.roles r on r.id = ur.role_id
      where ur.user_id = p.id and p.status = 'active'), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct pm.key)
      from public.permissions pm
      where app_private.has_permission(pm.key)), '[]'::jsonb),
    'coach_id', app_private.my_coach_id(),
    'parent_id', app_private.my_parent_id(),
    'student_id', (select s.id from public.students s where s.profile_id = p.id and app_private.has_role('student')),
    'has_pdpa_consent', exists (
      select 1 from public.consent_records c
      where c.profile_id = p.id and c.consent_type = 'pdpa_processing' and c.withdrawn_at is null)
  )
  from public.profiles p
  where p.id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Role management (all audited by the user_roles / role_permissions triggers).
-- ---------------------------------------------------------------------------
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
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if p_role_key in ('super_admin', 'manager') and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can grant the % role', p_role_key using errcode = '42501';
  end if;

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
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if p_role_key in ('super_admin', 'manager') and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can remove the % role', p_role_key using errcode = '42501';
  end if;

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
  if not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can change role permissions' using errcode = '42501';
  end if;
  if p_role_key = 'super_admin' then
    raise exception 'Super Admin always has every permission' using errcode = 'P0001', hint = 'IMMUTABLE_ROLE';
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
declare
  v_target_is_admin boolean;
begin
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own account status' using errcode = 'P0001', hint = 'SELF_STATUS';
  end if;
  select exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id and r.key in ('super_admin', 'manager'))
  into v_target_is_admin;
  if v_target_is_admin and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can change an admin account' using errcode = '42501';
  end if;
  update public.profiles set status = p_status where id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Parent registers a junior (PDPA: guardian consent is mandatory).
-- ---------------------------------------------------------------------------
create or replace function public.register_junior(
  p_first_name text,
  p_last_name text,
  p_date_of_birth date,
  p_relationship public.guardian_relationship,
  p_guardian_consent boolean,
  p_video_consent boolean default false,
  p_gender text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_id uuid := app_private.my_parent_id();
  v_student_id uuid;
  v_version text;
begin
  if v_parent_id is null then
    raise exception 'Only a parent or guardian account can register a junior' using errcode = '42501';
  end if;
  if not coalesce(p_guardian_consent, false) then
    raise exception 'Guardian consent is required to register a junior'
      using errcode = 'P0001', hint = 'CONSENT_REQUIRED';
  end if;
  if p_date_of_birth is null or p_date_of_birth > current_date or p_date_of_birth < current_date - interval '25 years' then
    raise exception 'Please enter a valid date of birth' using errcode = 'P0001', hint = 'INVALID_DOB';
  end if;
  if char_length(coalesce(trim(p_first_name), '')) = 0 then
    raise exception 'First name is required' using errcode = 'P0001', hint = 'NAME_REQUIRED';
  end if;

  insert into public.students (first_name, last_name, date_of_birth, gender, is_junior, status, created_by)
  values (trim(p_first_name), coalesce(trim(p_last_name), ''), p_date_of_birth, p_gender,
          p_date_of_birth > current_date - interval '18 years', 'active', auth.uid())
  returning id into v_student_id;

  insert into public.parent_students (parent_id, student_id, relationship, created_by)
  values (v_parent_id, v_student_id, p_relationship, auth.uid());

  select value #>> '{}' into v_version from public.system_settings where key = 'privacy.policy_version';
  insert into public.consent_records (profile_id, student_id, consent_type, policy_version)
  values (auth.uid(), v_student_id, 'guardian_consent', coalesce(v_version, 'unknown'));
  if coalesce(p_video_consent, false) then
    insert into public.consent_records (profile_id, student_id, consent_type, policy_version)
    values (auth.uid(), v_student_id, 'video_recording', coalesce(v_version, 'unknown'));
  end if;

  return v_student_id;
end;
$$;

-- Record PDPA consent for an existing account (e.g. staff invited before consenting).
create or replace function public.give_pdpa_consent()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version text;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select value #>> '{}' into v_version from public.system_settings where key = 'privacy.policy_version';
  insert into public.consent_records (profile_id, consent_type, policy_version)
  select auth.uid(), 'pdpa_processing', coalesce(v_version, 'unknown')
  where not exists (
    select 1 from public.consent_records
    where profile_id = auth.uid() and consent_type = 'pdpa_processing' and withdrawn_at is null);
end;
$$;

-- Admin overview counts (Phase 1 dashboard). Returns only what the caller may see.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app_private.has_permission('students.view') or app_private.has_permission('users.view')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'students_total',   (select count(*) from public.students where status <> 'archived'),
    'students_active',  (select count(*) from public.students where status = 'active'),
    'students_new_30d', (select count(*) from public.students where created_at >= now() - interval '30 days'),
    'coaches_active',   (select count(*) from public.coaches where is_active),
    'locations_active', (select count(*) from public.locations where is_active),
    'programmes_active',(select count(*) from public.programmes where is_active),
    'users_total',      (select count(*) from public.profiles where status <> 'archived'),
    'users_invited',    (select count(*) from public.profiles where status = 'invited')
  );
end;
$$;

revoke all on function public.get_my_access() from public, anon;
revoke all on function public.grant_role(uuid, text) from public, anon;
revoke all on function public.revoke_role(uuid, text) from public, anon;
revoke all on function public.set_role_permission(text, text, boolean) from public, anon;
revoke all on function public.set_profile_status(uuid, public.profile_status) from public, anon;
revoke all on function public.register_junior(text, text, date, public.guardian_relationship, boolean, boolean, text) from public, anon;
revoke all on function public.give_pdpa_consent() from public, anon;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.get_my_access() to authenticated;
grant execute on function public.grant_role(uuid, text) to authenticated;
grant execute on function public.revoke_role(uuid, text) to authenticated;
grant execute on function public.set_role_permission(text, text, boolean) to authenticated;
grant execute on function public.set_profile_status(uuid, public.profile_status) to authenticated;
grant execute on function public.register_junior(text, text, date, public.guardian_relationship, boolean, boolean, text) to authenticated;
grant execute on function public.give_pdpa_consent() to authenticated;
grant execute on function public.admin_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- Bootstrap the first Super Admin. Run ONCE from the Supabase SQL editor:
--   select app_private.bootstrap_super_admin('owner@example.com');
-- Refuses to run if a Super Admin already exists. Not callable by app users.
-- ---------------------------------------------------------------------------
create or replace function app_private.bootstrap_super_admin(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_role_id uuid;
begin
  select id into v_role_id from public.roles where key = 'super_admin';
  if exists (select 1 from public.user_roles where role_id = v_role_id) then
    raise exception 'A Super Admin already exists. Use the Users screen to grant roles.';
  end if;
  select id into v_user_id from public.profiles where lower(email) = lower(trim(p_email));
  if v_user_id is null then
    raise exception 'No account with email %. Sign up in the app first.', p_email;
  end if;
  insert into public.user_roles (user_id, role_id) values (v_user_id, v_role_id);
  update public.profiles set status = 'active' where id = v_user_id;
  return 'Super Admin granted to ' || p_email;
end;
$$;
revoke all on function app_private.bootstrap_super_admin(text) from public, authenticated, anon;

-- ---------------------------------------------------------------------------
-- Audit triggers
-- ---------------------------------------------------------------------------
create or replace function app_private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_record uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;
  end if;
  v_record := coalesce(v_new ->> 'id', v_old ->> 'id',
                       v_new ->> 'user_id', v_old ->> 'user_id',
                       v_new ->> 'student_id', v_old ->> 'student_id',
                       v_new ->> 'coaching_note_id', v_old ->> 'coaching_note_id')::uuid;
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    (select id from public.profiles where id = auth.uid()),
    lower(tg_op), tg_table_name, v_record, v_old, v_new);
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'user_roles', 'role_permissions', 'roles', 'system_settings', 'consent_records',
    'students', 'parent_students', 'student_coaches', 'coaches', 'coach_locations',
    'locations', 'location_facilities', 'programmes', 'programme_locations', 'packages',
    'package_purchases', 'credit_ledger', 'lesson_sessions', 'bookings', 'booking_attendance',
    'payment_methods', 'payments', 'refunds', 'coach_pay_rules', 'coach_earnings', 'coach_statements']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function app_private.audit_row()', t || '_audit', t);
  end loop;
end $$;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
revoke all on function app_private.bootstrap_super_admin(text) from authenticated;
