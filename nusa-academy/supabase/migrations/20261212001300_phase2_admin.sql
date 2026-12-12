-- =============================================================================
-- NUSA Golf Academy · Migration 0013 · Phase 2: academy administration.
--   * Students created by staff (walk-ins, juniors whose guardian has no
--     login) with PDPA consent recorded by staff, and contact details.
--   * Guardian linking by email, coach assignment, coach locations.
--   * Location opening hours replaced atomically; overlapping hours refused.
--   * Safety rails: no removing a coach from a location, or closing a
--     location, while future lessons are scheduled there.
--   * System settings: value type and range checked in the database.
--   * Dashboard figures.
-- Every function checks the caller's permission itself; table writes still
-- go through RLS (SECURITY INVOKER) unless noted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Students: contact details for students without their own login
-- -----------------------------------------------------------------------------
alter table public.students
  add column contact_email text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9 ()-]{7,20}$');

-- Coaches may only change golf details; contact details join the protected list.
create or replace function app_private.guard_student_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app_private.has_permission('students.manage') or auth.uid() is null then
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id
     or new.status is distinct from old.status
     or new.is_junior is distinct from old.is_junior
     or new.created_by is distinct from old.created_by
     or new.archived_at is distinct from old.archived_at then
    raise exception 'Only academy staff can change account status or links'
      using errcode = '42501';
  end if;
  if not (old.id = any (app_private.my_student_ids())) then
    if new.first_name is distinct from old.first_name
       or new.last_name is distinct from old.last_name
       or new.date_of_birth is distinct from old.date_of_birth
       or new.gender is distinct from old.gender
       or new.medical_notes is distinct from old.medical_notes
       or new.emergency_contact_name is distinct from old.emergency_contact_name
       or new.emergency_contact_phone is distinct from old.emergency_contact_phone
       or new.contact_email is distinct from old.contact_email
       or new.contact_phone is distinct from old.contact_phone
       or new.home_location_id is distinct from old.home_location_id then
      raise exception 'Coaches can only update golf details (level, handicap, goals, learning preferences)'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Archiving stamps archived_at; un-archiving clears it.
create or replace function app_private.stamp_student_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'archived' and old.status is distinct from 'archived' then
    new.archived_at := now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;
  return new;
end;
$$;
create trigger students_archive_stamp before update of status on public.students
  for each row execute function app_private.stamp_student_archive();

-- -----------------------------------------------------------------------------
-- Consent recorded by staff (paper form, verbal, email) for people who do
-- not sign in themselves. profile_id stays NULL; who recorded it, how, and
-- who gave it are stored instead.
-- -----------------------------------------------------------------------------
alter table public.consent_records
  alter column profile_id drop not null,
  add column recorded_by   uuid references public.profiles (id) on delete set null,
  add column consent_method text not null default 'in_app'
    check (consent_method in ('in_app', 'paper_form', 'verbal', 'email')),
  add column given_by_name text check (given_by_name is null or char_length(given_by_name) between 2 and 120),
  add constraint consent_records_who check (
    profile_id is not null
    or (student_id is not null and recorded_by is not null and given_by_name is not null and consent_method <> 'in_app'));

-- Staff may record the withdrawal of a consent they hold on a student's behalf.
create policy consent_withdraw_staff on public.consent_records for update to authenticated
  using (profile_id is null and student_id is not null and (select app_private.has_permission('students.manage')))
  with check (profile_id is null and student_id is not null and (select app_private.has_permission('students.manage')));

create or replace function public.staff_create_student(
  p_first_name        text,
  p_last_name         text,
  p_date_of_birth     date,
  p_gender            text,
  p_experience_level  public.experience_level,
  p_home_location_id  uuid,
  p_contact_email     text,
  p_contact_phone     text,
  p_emergency_name    text,
  p_emergency_phone   text,
  p_consent_method    text,
  p_consent_given_by  text,
  p_video_consent     boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_junior boolean;
  v_version text;
begin
  if not app_private.has_permission('students.manage') then
    raise exception 'You do not have permission to add students' using errcode = '42501';
  end if;
  if char_length(coalesce(trim(p_first_name), '')) = 0 then
    raise exception 'First name is required' using errcode = 'P0001', hint = 'NAME_REQUIRED';
  end if;
  if p_date_of_birth is not null and (p_date_of_birth > current_date or p_date_of_birth < date '1900-01-01') then
    raise exception 'Please enter a valid date of birth' using errcode = 'P0001', hint = 'INVALID_DOB';
  end if;
  if p_consent_method not in ('paper_form', 'verbal', 'email')
     or char_length(coalesce(trim(p_consent_given_by), '')) < 2 then
    raise exception 'Record who gave PDPA consent and how' using errcode = 'P0001', hint = 'CONSENT_REQUIRED';
  end if;
  v_junior := p_date_of_birth is not null and p_date_of_birth > current_date - interval '18 years';

  insert into public.students (
    first_name, last_name, date_of_birth, gender, is_junior, experience_level, home_location_id,
    contact_email, contact_phone, emergency_contact_name, emergency_contact_phone, status, created_by)
  values (
    trim(p_first_name), coalesce(trim(p_last_name), ''), p_date_of_birth, nullif(p_gender, ''), v_junior,
    coalesce(p_experience_level, 'new_to_golf'), p_home_location_id,
    nullif(trim(p_contact_email), ''), nullif(trim(p_contact_phone), ''),
    nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), 'active', auth.uid())
  returning id into v_id;

  select value #>> '{}' into v_version from public.system_settings where key = 'privacy.policy_version';
  insert into public.consent_records (student_id, consent_type, policy_version, recorded_by, consent_method, given_by_name)
  values (v_id, case when v_junior then 'guardian_consent' else 'pdpa_processing' end::public.consent_type,
          coalesce(v_version, 'unknown'), auth.uid(), p_consent_method, trim(p_consent_given_by));
  if coalesce(p_video_consent, false) then
    insert into public.consent_records (student_id, consent_type, policy_version, recorded_by, consent_method, given_by_name)
    values (v_id, 'video_recording', coalesce(v_version, 'unknown'), auth.uid(), p_consent_method, trim(p_consent_given_by));
  end if;
  return v_id;
end;
$$;

-- Link an existing parent / guardian account (found by email) to a student.
create or replace function public.link_guardian(
  p_student_id   uuid,
  p_parent_email text,
  p_relationship public.guardian_relationship,
  p_can_book     boolean default true
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent uuid;
  v_name text;
begin
  if not app_private.has_permission('students.manage') then
    raise exception 'You do not have permission to manage students' using errcode = '42501';
  end if;
  if not exists (select 1 from public.students where id = p_student_id) then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  select pa.id, pr.full_name into v_parent, v_name
  from public.parents pa
  join public.profiles pr on pr.id = pa.profile_id
  where lower(pr.email) = lower(trim(p_parent_email)) and pr.status = 'active';
  if v_parent is null then
    raise exception 'No active parent account with that email' using errcode = 'P0001', hint = 'PARENT_NOT_FOUND';
  end if;
  insert into public.parent_students (parent_id, student_id, relationship, can_book, created_by)
  values (v_parent, p_student_id, p_relationship, coalesce(p_can_book, true), auth.uid())
  on conflict (parent_id, student_id) do update
    set relationship = excluded.relationship, can_book = excluded.can_book;
  return coalesce(nullif(v_name, ''), trim(p_parent_email));
end;
$$;

-- Assign a coach to a student; a new primary coach replaces the old primary.
create or replace function public.assign_student_coach(p_student_id uuid, p_coach_id uuid, p_is_primary boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not app_private.has_permission('students.manage') then
    raise exception 'You do not have permission to manage students' using errcode = '42501';
  end if;
  if not exists (select 1 from public.coaches where id = p_coach_id and is_active) then
    raise exception 'This coach is not active' using errcode = 'P0001', hint = 'COACH_INACTIVE';
  end if;
  if p_is_primary then
    update public.student_coaches set is_primary = false
    where student_id = p_student_id and coach_id <> p_coach_id and is_primary;
  end if;
  insert into public.student_coaches (student_id, coach_id, is_primary, assigned_by)
  values (p_student_id, p_coach_id, p_is_primary, auth.uid())
  on conflict (student_id, coach_id) do update set is_primary = excluded.is_primary;
end;
$$;

-- -----------------------------------------------------------------------------
-- Coaches ↔ locations
-- -----------------------------------------------------------------------------
create unique index coach_locations_one_primary_idx on public.coach_locations (coach_id) where is_primary;

create or replace function public.set_primary_coach_location(p_coach_id uuid, p_location_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not app_private.has_permission('coaches.manage') then
    raise exception 'You do not have permission to manage coaches' using errcode = '42501';
  end if;
  if not exists (select 1 from public.coach_locations where coach_id = p_coach_id and location_id = p_location_id) then
    raise exception 'This coach does not work at that location' using errcode = 'P0001', hint = 'COACH_NOT_AT_LOCATION';
  end if;
  update public.coach_locations set is_primary = false where coach_id = p_coach_id and is_primary and location_id <> p_location_id;
  update public.coach_locations set is_primary = true where coach_id = p_coach_id and location_id = p_location_id;
end;
$$;

-- A coach cannot be removed from a location while future lessons are scheduled there.
create or replace function app_private.guard_coach_location_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.lesson_sessions s
    where s.coach_id = old.coach_id and s.location_id = old.location_id
      and s.status = 'scheduled' and s.ends_at > now()) then
    raise exception 'This coach has upcoming lessons at this location. Move or cancel them first.'
      using errcode = 'P0001', hint = 'COACH_HAS_SESSIONS';
  end if;
  return old;
end;
$$;
create trigger coach_locations_guard_removal before delete on public.coach_locations
  for each row execute function app_private.guard_coach_location_removal();

-- -----------------------------------------------------------------------------
-- Locations
-- -----------------------------------------------------------------------------
-- Opening hours for the same day may not overlap.
create or replace function app_private.check_operating_hours()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.location_operating_hours h
    where h.location_id = new.location_id and h.weekday = new.weekday and h.id <> new.id
      and h.opens_at < new.closes_at and new.opens_at < h.closes_at) then
    raise exception 'Opening hours overlap on the same day' using errcode = 'P0001', hint = 'HOURS_OVERLAP';
  end if;
  return new;
end;
$$;
create trigger location_operating_hours_no_overlap before insert or update on public.location_operating_hours
  for each row execute function app_private.check_operating_hours();

-- Replace a location's weekly hours in one transaction.
-- p_hours: [{"weekday":1,"opens_at":"07:00","closes_at":"21:00"}, ...]
create or replace function public.set_location_hours(p_location_id uuid, p_hours jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not app_private.has_permission('locations.manage') then
    raise exception 'You do not have permission to manage locations' using errcode = '42501';
  end if;
  if jsonb_typeof(p_hours) <> 'array' then
    raise exception 'Hours must be a list' using errcode = '22023';
  end if;
  delete from public.location_operating_hours where location_id = p_location_id;
  insert into public.location_operating_hours (location_id, weekday, opens_at, closes_at)
  select p_location_id, x.weekday, x.opens_at, x.closes_at
  from jsonb_to_recordset(p_hours) as x(weekday smallint, opens_at time, closes_at time);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- A location with upcoming lessons cannot be deactivated.
create or replace function app_private.guard_location_deactivation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and exists (
    select 1 from public.lesson_sessions s
    where s.location_id = new.id and s.status = 'scheduled' and s.ends_at > now()) then
    raise exception 'This location has upcoming lessons. Move or cancel them first.'
      using errcode = 'P0001', hint = 'LOCATION_HAS_SESSIONS';
  end if;
  return new;
end;
$$;
create trigger locations_guard_deactivation before update of is_active on public.locations
  for each row execute function app_private.guard_location_deactivation();

-- -----------------------------------------------------------------------------
-- Programmes: where each programme runs and its price there, saved in one go.
-- p_rows: [{"location_id":"…","price_myr":250}, …]  (price null = base price)
-- -----------------------------------------------------------------------------
create or replace function public.set_programme_locations(p_programme_id uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not app_private.has_permission('programmes.manage') then
    raise exception 'You do not have permission to manage programmes' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Locations must be a list' using errcode = '22023';
  end if;
  delete from public.programme_locations pl
  where pl.programme_id = p_programme_id
    and pl.location_id not in (select (x ->> 'location_id')::uuid from jsonb_array_elements(p_rows) x);
  insert into public.programme_locations (programme_id, location_id, price_myr, is_active)
  select p_programme_id, x.location_id, x.price_myr, true
  from jsonb_to_recordset(p_rows) as x(location_id uuid, price_myr numeric)
  on conflict (programme_id, location_id) do update set price_myr = excluded.price_myr, is_active = true;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- System settings: only the value changes; type and range are checked here.
-- -----------------------------------------------------------------------------
revoke update on public.system_settings from authenticated;
grant update (value) on public.system_settings to authenticated;

create or replace function app_private.guard_system_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(new.value) is distinct from jsonb_typeof(old.value) then
    raise exception 'Setting % must stay a %', old.key, jsonb_typeof(old.value)
      using errcode = 'P0001', hint = 'SETTING_TYPE';
  end if;
  if jsonb_typeof(new.value) = 'number' and (new.value)::numeric < 0 then
    raise exception 'Setting % cannot be negative', old.key using errcode = 'P0001', hint = 'SETTING_RANGE';
  end if;
  if jsonb_typeof(new.value) = 'string' and char_length(new.value #>> '{}') = 0 then
    raise exception 'Setting % cannot be empty', old.key using errcode = 'P0001', hint = 'SETTING_RANGE';
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger system_settings_guard before update on public.system_settings
  for each row execute function app_private.guard_system_setting();

-- -----------------------------------------------------------------------------
-- Audit: opening hours and closures too.
-- -----------------------------------------------------------------------------
create trigger location_operating_hours_audit after insert or update or delete on public.location_operating_hours
  for each row execute function app_private.audit_row();
create trigger location_closures_audit after insert or update or delete on public.location_closures
  for each row execute function app_private.audit_row();

-- -----------------------------------------------------------------------------
-- Dashboard figures
-- -----------------------------------------------------------------------------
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
    'students_total',    (select count(*) from public.students where status <> 'archived'),
    'students_active',   (select count(*) from public.students where status = 'active'),
    'students_junior',   (select count(*) from public.students where status <> 'archived' and is_junior),
    'students_new_30d',  (select count(*) from public.students where created_at >= now() - interval '30 days'),
    'parents_total',     (select count(*) from public.parents),
    'coaches_active',    (select count(*) from public.coaches where is_active),
    'locations_active',  (select count(*) from public.locations where is_active),
    'facilities_active', (select count(*) from public.location_facilities f
                            join public.locations l on l.id = f.location_id
                           where f.is_active and l.is_active),
    'programmes_active', (select count(*) from public.programmes where is_active),
    'users_total',       (select count(*) from public.profiles where status <> 'archived'),
    'users_invited',     (select count(*) from public.profiles where status = 'invited')
  );
end;
$$;

-- Per-location figures for the dashboards.
create or replace function public.location_summary()
returns table (
  location_id uuid, name text, city text, is_active boolean, auto_booking_enabled boolean,
  coaches bigint, students bigint, facilities bigint, programmes bigint, open_days bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app_private.has_permission('locations.manage') or app_private.has_permission('students.view')
          or app_private.has_permission('coaches.view')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
  select l.id, l.name, l.city, l.is_active, l.auto_booking_enabled,
    (select count(*) from public.coach_locations cl join public.coaches c on c.id = cl.coach_id
      where cl.location_id = l.id and c.is_active),
    (select count(*) from public.students s where s.home_location_id = l.id and s.status <> 'archived'),
    (select count(*) from public.location_facilities f where f.location_id = l.id and f.is_active),
    (select count(*) from public.programme_locations pl join public.programmes p on p.id = pl.programme_id
      where pl.location_id = l.id and pl.is_active and p.is_active),
    (select count(distinct h.weekday) from public.location_operating_hours h where h.location_id = l.id)
  from public.locations l
  order by l.is_active desc, l.name;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------
revoke all on function public.staff_create_student(text, text, date, text, public.experience_level, uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.link_guardian(uuid, text, public.guardian_relationship, boolean) from public, anon;
revoke all on function public.assign_student_coach(uuid, uuid, boolean) from public, anon;
revoke all on function public.set_primary_coach_location(uuid, uuid) from public, anon;
revoke all on function public.set_location_hours(uuid, jsonb) from public, anon;
revoke all on function public.location_summary() from public, anon;
revoke all on function public.set_programme_locations(uuid, jsonb) from public, anon;
grant execute on function public.staff_create_student(text, text, date, text, public.experience_level, uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.link_guardian(uuid, text, public.guardian_relationship, boolean) to authenticated;
grant execute on function public.assign_student_coach(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_primary_coach_location(uuid, uuid) to authenticated;
grant execute on function public.set_location_hours(uuid, jsonb) to authenticated;
grant execute on function public.location_summary() to authenticated;
grant execute on function public.set_programme_locations(uuid, jsonb) to authenticated;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
revoke all on function app_private.bootstrap_super_admin(text) from authenticated;
