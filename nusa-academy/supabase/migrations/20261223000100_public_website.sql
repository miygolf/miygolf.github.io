-- =============================================================================
-- Public website: the pages people see before they sign in.
--   * website.* settings: on/off, prices on/off, WhatsApp and social links.
--   * show_on_website on coaches, programmes, packages and locations.
--     Coaches start OFF: a person's name, photo and bio go on the open internet
--     only once the academy (with that coach) says so. The rest starts ON.
--   * coach photos in a PRIVATE bucket like every other file: the web server
--     hands out a photo only while that coach is on the website.
--   * free lesson times and per-coach package prices for signed-out visitors.
--     Only the web server (service_role) may ask; the answer holds free times
--     and never who booked.
-- Safe to run again.
-- =============================================================================

-- ---------------------------------------------------------------- settings
insert into public.system_settings (key, value, description, is_public) values
  ('website.published',   'true', 'Show the website and let Google list it (off: only a sign-in page)', true),
  ('website.show_prices', 'true', 'Show lesson and package prices', true),
  ('website.whatsapp',    '""',   'WhatsApp number for questions', true),
  ('website.email',       '""',   'Email address, also used in the privacy notice', true),
  ('website.instagram',   '""',   'Instagram', true),
  ('website.tiktok',      '""',   'TikTok', true),
  ('website.facebook',    '""',   'Facebook', true)
on conflict (key) do nothing;

-- These end up in links on an open page: only plain values are accepted.
alter table public.system_settings
  drop constraint if exists system_settings_website_whatsapp,
  add constraint system_settings_website_whatsapp check (
    key <> 'website.whatsapp' or value = '""'::jsonb
    or (jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^[1-9][0-9]{7,14}$')
  ),
  drop constraint if exists system_settings_website_email,
  add constraint system_settings_website_email check (
    key <> 'website.email' or value = '""'::jsonb
    or (jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^[^@\s"<>]+@[^@\s"<>]+\.[^@\s"<>]+$' and length(value #>> '{}') <= 200)
  ),
  drop constraint if exists system_settings_website_links,
  add constraint system_settings_website_links check (
    key not in ('website.instagram', 'website.tiktok', 'website.facebook') or value = '""'::jsonb
    or (jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s"<>\\]*)?$' and length(value #>> '{}') <= 300)
  );

-- Settings may not be emptied, except the optional texts.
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
  if jsonb_typeof(new.value) = 'string' and char_length(new.value #>> '{}') = 0
     and old.key not in ('videos.app_name', 'videos.app_url', 'website.whatsapp', 'website.email',
                         'website.instagram', 'website.tiktok', 'website.facebook') then
    raise exception 'Setting % cannot be empty', old.key using errcode = 'P0001', hint = 'SETTING_RANGE';
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------- what is shown
alter table public.coaches    add column if not exists show_on_website boolean not null default false;
alter table public.programmes add column if not exists show_on_website boolean not null default true;
alter table public.packages   add column if not exists show_on_website boolean not null default true;
alter table public.locations  add column if not exists show_on_website boolean not null default true;

alter table public.coaches drop constraint if exists coaches_photo_path_shape;
alter table public.coaches add constraint coaches_photo_path_shape
  check (photo_path is null or photo_path ~ ('^' || id::text || '/[A-Za-z0-9_-]{1,60}\.(jpg|png|webp)$'));

-- Coaches edit their own row, so the guard also covers the website switch: a
-- coach may take themselves off the website, but only the academy puts them on.
create or replace function app_private.guard_coach_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app_private.has_permission('coaches.manage') or auth.uid() is null then
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id
     or new.is_active is distinct from old.is_active
     or new.auto_booking_enabled is distinct from old.auto_booking_enabled then
    raise exception 'Only academy staff can change coach status or booking settings'
      using errcode = '42501';
  end if;
  if new.show_on_website and not old.show_on_website and not app_private.has_permission('settings.manage') then
    raise exception 'Only academy staff can put a coach on the website' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- One switch for all four lists. Whoever manages settings manages the website.
create or replace function public.set_website_visibility(p_kind text, p_id uuid, p_shown boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not app_private.has_permission('settings.manage') then
    raise exception 'You do not have permission to change the website' using errcode = '42501';
  end if;
  if p_shown is null or p_kind is null or p_kind not in ('coaches', 'programmes', 'packages', 'locations') then
    raise exception 'Not a website list' using errcode = '22023';
  end if;
  execute format('update public.%I set show_on_website = $1 where id = $2', p_kind) using p_shown, p_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.set_website_visibility(text, uuid, boolean) from public, anon;
grant execute on function public.set_website_visibility(text, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- coach photos
-- Private bucket: {coach_id}/{file}. Upload, replace and remove: staff who manage
-- coaches, or whoever manages the website. Visitors get the photo from the web
-- server (/coach-photo/{coach_id}), which first checks the coach is shown.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('coach-photos', 'coach-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "coach photos: read" on storage.objects;
create policy "coach photos: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'coach-photos' and (
    (select app_private.has_permission('coaches.manage')) or (select app_private.has_permission('settings.manage'))));
drop policy if exists "coach photos: upload" on storage.objects;
create policy "coach photos: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'coach-photos' and (
    (select app_private.has_permission('coaches.manage')) or (select app_private.has_permission('settings.manage')))
    and exists (select 1 from public.coaches c where c.id = app_private.path_uuid(name)));
drop policy if exists "coach photos: delete" on storage.objects;
create policy "coach photos: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'coach-photos' and (
    (select app_private.has_permission('coaches.manage')) or (select app_private.has_permission('settings.manage'))));

-- Sets (or clears) the photo and returns the old path, so its file can be deleted.
create or replace function public.set_coach_photo(p_coach_id uuid, p_path text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if not (app_private.has_permission('coaches.manage') or app_private.has_permission('settings.manage')) then
    raise exception 'You do not have permission to change coach photos' using errcode = '42501';
  end if;
  if p_path is not null and p_path !~ ('^' || p_coach_id::text || '/[A-Za-z0-9_-]{1,60}\.(jpg|png|webp)$') then
    raise exception 'That is not a coach photo' using errcode = '22023';
  end if;
  select photo_path into v_old from public.coaches where id = p_coach_id for update;
  if not found then
    raise exception 'Coach not found' using errcode = 'P0002';
  end if;
  update public.coaches set photo_path = p_path where id = p_coach_id;
  return v_old;
end;
$$;
revoke all on function public.set_coach_photo(uuid, text) from public, anon;
grant execute on function public.set_coach_photo(uuid, text) to authenticated;

-- ---------------------------------------------------------------- free times
-- The slot search moves into one shared function; get_available_slots (signed-in
-- people) and website_free_times (the website) both use it, so the website can
-- never show a time the booking page would refuse.
create or replace function app_private.free_slots(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_from date, p_to date, p_staff boolean)
returns table (starts_at timestamptz, ends_at timestamptz, session_id uuid, spots_left integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_minutes integer;
  v_step integer := greatest(app_private.setting_int('booking.slot_interval_minutes', 30), 5);
  v_max integer;
begin
  select l.timezone, l.max_concurrent_sessions into v_tz, v_max from public.locations l where l.id = p_location_id;
  select p.default_duration_minutes into v_minutes from public.programmes p where p.id = p_programme_id;
  if v_tz is null or v_minutes is null then
    return;
  end if;

  return query
  with cand as (
    select distinct (gs at time zone v_tz) as s_at
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
    join public.coach_availability a
      on a.coach_id = p_coach_id and a.location_id = p_location_id and a.is_active
     and a.weekday = extract(dow from d)
     and a.effective_from <= d::date and (a.effective_to is null or a.effective_to >= d::date)
    cross join lateral generate_series(d + a.start_time, d + a.end_time - make_interval(mins => v_minutes),
                                       make_interval(mins => v_step)) gs
  ), slots as (
    select c.s_at, c.s_at + make_interval(mins => v_minutes) as e_at,
           app_private.joinable_session(p_coach_id, p_location_id, p_programme_id, c.s_at,
                                        c.s_at + make_interval(mins => v_minutes)) as join_id
    from cand c
    where app_private.slot_problem(p_coach_id, p_location_id, p_programme_id, c.s_at,
                                   c.s_at + make_interval(mins => v_minutes), p_staff) is null
  )
  select sl.s_at, sl.e_at, sl.join_id,
         case when sl.join_id is null
              then (select p.max_participants from public.programmes p where p.id = p_programme_id)
              else (select s.capacity - (select count(*)::integer from public.bookings b
                                         where b.session_id = s.id and b.status = 'confirmed')
                    from public.lesson_sessions s where s.id = sl.join_id) end
  from slots sl
  where not exists (
      select 1 from public.lesson_sessions s
      where s.coach_id = p_coach_id and s.status <> 'cancelled'
        and s.during && tstzrange(sl.s_at, sl.e_at, '[)')
        and s.id is distinct from sl.join_id)
    and (v_max is null or sl.join_id is not null or (
      select count(*) from public.lesson_sessions s
      where s.location_id = p_location_id and s.status <> 'cancelled'
        and s.during && tstzrange(sl.s_at, sl.e_at, '[)')) < v_max)
  order by sl.s_at;
end;
$$;

create or replace function public.get_available_slots(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, session_id uuid, spots_left integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to see available times' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a range of at most 31 days' using errcode = '22023';
  end if;
  return query
    select f.starts_at, f.ends_at, f.session_id, f.spots_left
    from app_private.free_slots(p_coach_id, p_location_id, p_programme_id, p_from, p_to,
                                app_private.has_permission('bookings.manage')) f;
end;
$$;

-- Free times of every coach shown on the website, for one lesson type. One jsonb
-- array (a table answer would be cut at the API's row limit), earliest first:
--   {"c": coach_id, "l": location_id, "t": start, "auto": confirmed at once?,
--    "left": places left in a group lesson that is already running (else null)}
create or replace function public.website_free_times(
  p_programme_id uuid, p_from date, p_to date, p_coach_id uuid default null, p_location_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 13 then
    raise exception 'Choose a range of at most 14 days' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'c', c.id, 'l', l.id, 't', f.starts_at,
             'auto', public.booking_mode(c.id, l.id, p.id) = 'automatic',
             'left', case when f.session_id is not null then f.spots_left end)
           order by f.starts_at, c.display_name, l.name)
    from public.programmes p
    join public.programme_locations pl on pl.programme_id = p.id and pl.is_active
    join public.locations l on l.id = pl.location_id and l.is_active and l.show_on_website
    join public.coach_locations cl on cl.location_id = l.id
    join public.coaches c on c.id = cl.coach_id and c.is_active and c.show_on_website
    cross join lateral app_private.free_slots(c.id, l.id, p.id, p_from, p_to, false) f
    where p.id = p_programme_id and p.is_active and p.show_on_website
      and (p_coach_id is null or c.id = p_coach_id)
      and (p_location_id is null or l.id = p_location_id)), '[]'::jsonb);
end;
$$;

-- Prices of "price per coach" packages for the coaches shown on the website.
create or replace function public.website_package_prices()
returns table (package_id uuid, coach_id uuid, price_myr numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, c.id, app_private.package_price_for(k.id, c.id)
  from public.packages k cross join public.coaches c
  where k.is_active and k.show_on_website and k.price_per_coach and c.is_active and c.show_on_website;
$$;

revoke all on function public.website_free_times(uuid, date, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.website_package_prices() from public, anon, authenticated;
grant execute on function public.website_free_times(uuid, date, date, uuid, uuid) to service_role;
grant execute on function public.website_package_prices() to service_role;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;

notify pgrst, 'reload schema';
