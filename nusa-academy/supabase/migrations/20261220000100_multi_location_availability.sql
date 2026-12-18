-- =============================================================================
-- Coaches who teach at several locations (ranges and a playing course), some
-- on the same day.
--   1. Availability windows may now overlap ACROSS locations (e.g. range
--      07:00-21:00 and Bangi playing 08:00-12:00 on a Saturday). Windows at the
--      same location still may not overlap. What a coach can actually be asked
--      to do is limited by the lessons already booked (one place at a time).
--   2. Travel buffer: a student cannot book a time that is closer than
--      booking.travel_buffer_minutes to the coach's lesson at ANOTHER location.
--      Staff may still book by hand. 0 turns the buffer off.
-- =============================================================================

create or replace function app_private.check_coach_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.is_active then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('availability:' || new.coach_id::text));
  if exists (
    select 1 from public.coach_availability a
    where a.coach_id = new.coach_id
      and a.location_id = new.location_id
      and a.weekday = new.weekday
      and a.is_active
      and a.id <> new.id
      and a.start_time < new.end_time and new.start_time < a.end_time
      and daterange(a.effective_from, a.effective_to, '[]') && daterange(new.effective_from, new.effective_to, '[]')
  ) then
    raise exception 'Availability overlaps another window on the same day at this location'
      using errcode = 'P0001', hint = 'AVAILABILITY_OVERLAP';
  end if;
  return new;
end;
$$;

insert into public.system_settings (key, value, description, is_public) values
  ('booking.travel_buffer_minutes', '60', 'Minimum minutes between a coach''s lessons at two different locations', true)
on conflict (key) do nothing;

create or replace function app_private.slot_problem(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_ends_at timestamptz, p_staff boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_ls timestamp;
  v_le timestamp;
  v_dow smallint;
begin
  select l.timezone into v_tz from public.locations l where l.id = p_location_id and l.is_active;
  if v_tz is null then
    return 'LOCATION_INACTIVE';
  end if;
  if not exists (select 1 from public.coaches c where c.id = p_coach_id and c.is_active) then
    return 'COACH_INACTIVE';
  end if;
  if not exists (select 1 from public.coach_locations cl where cl.coach_id = p_coach_id and cl.location_id = p_location_id) then
    return 'COACH_NOT_AT_LOCATION';
  end if;
  if not exists (select 1 from public.programmes p
                 join public.programme_locations pl on pl.programme_id = p.id
                 where p.id = p_programme_id and p.is_active
                   and pl.location_id = p_location_id and pl.is_active) then
    return 'PROGRAMME_NOT_OFFERED';
  end if;
  if p_starts_at <= now() then
    return 'IN_PAST';
  end if;
  if not p_staff then
    if p_starts_at < now() + make_interval(hours => app_private.setting_int('booking.min_lead_hours', 12)) then
      return 'TOO_SOON';
    end if;
    if p_starts_at > now() + make_interval(days => app_private.setting_int('booking.max_advance_days', 60)) then
      return 'TOO_FAR';
    end if;
  end if;

  v_ls := p_starts_at at time zone v_tz;
  v_le := p_ends_at at time zone v_tz;
  v_dow := extract(dow from v_ls);
  if v_le::date <> v_ls::date and v_le::time <> time '00:00' then
    return 'OUTSIDE_HOURS';
  end if;
  if not exists (select 1 from public.location_operating_hours h
                 where h.location_id = p_location_id and h.weekday = v_dow
                   and h.opens_at <= v_ls::time
                   and (h.closes_at >= v_le::time or v_le::time = time '00:00')) then
    return 'OUTSIDE_HOURS';
  end if;
  if exists (select 1 from public.location_closures c
             where c.location_id = p_location_id and v_ls::date between c.starts_on and c.ends_on) then
    return 'LOCATION_CLOSED';
  end if;
  if exists (select 1 from public.coach_time_off t
             where t.coach_id = p_coach_id and t.period && tstzrange(p_starts_at, p_ends_at, '[)')) then
    return 'COACH_TIME_OFF';
  end if;
  if not p_staff and not exists (
      select 1 from public.coach_availability a
      where a.coach_id = p_coach_id and a.location_id = p_location_id and a.is_active
        and a.weekday = v_dow
        and a.effective_from <= v_ls::date and (a.effective_to is null or a.effective_to >= v_ls::date)
        and a.start_time <= v_ls::time and a.end_time >= v_le::time) then
    return 'COACH_UNAVAILABLE';
  end if;
  if exists (select 1 from app_private.coach_busy_blocks b
             where b.coach_id = p_coach_id and b.during && tstzrange(p_starts_at, p_ends_at, '[)')
               and not exists (select 1 from public.lesson_sessions s
                               where s.coach_id = p_coach_id and s.status <> 'cancelled'
                                 and s.starts_at = lower(b.during) and s.ends_at = upper(b.during))) then
    return 'COACH_BUSY';
  end if;
  if not p_staff and app_private.setting_int('booking.travel_buffer_minutes', 60) > 0 and exists (
      select 1 from public.lesson_sessions s
      where s.coach_id = p_coach_id and s.status <> 'cancelled'
        and s.location_id <> p_location_id
        and s.during && tstzrange(
              p_starts_at - make_interval(mins => app_private.setting_int('booking.travel_buffer_minutes', 60)),
              p_ends_at + make_interval(mins => app_private.setting_int('booking.travel_buffer_minutes', 60)), '[)')) then
    return 'TRAVEL_BUFFER';
  end if;
  return null;
end;
$$;
