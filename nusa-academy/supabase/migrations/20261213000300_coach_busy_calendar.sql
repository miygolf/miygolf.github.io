-- =============================================================================
-- Coach busy times from their own calendar: no double booking.
--   * A coach pastes the private iCal address of their own calendar (Google
--     Calendar "Secret address in iCal format", or Outlook / iCloud) once in
--     My account. The server reads it every few minutes while people book and
--     keeps only busy START/END times: never titles, places or guests.
--   * Every booking rule (free times shown to students, booking, staff
--     booking, approving and moving a booking) refuses a time that overlaps a
--     busy time: COACH_BUSY. Like time off, this holds for staff too; a coach
--     who wants a calendar entry ignored marks it "Free" in their calendar.
--   * The address is a secret: it is kept where the app cannot read it, and the
--     coach only ever sees its host name. Only the server (service role) reads
--     it, to fetch the calendar, and writes the busy times back.
--   * If a fetch fails, the last busy times are kept (safer than forgetting
--     them) and the coach sees the error.
-- =============================================================================

create table app_private.coach_busy_sources (
  coach_id   uuid primary key references public.coaches (id) on delete cascade,
  url        text not null check (url ~ '^https://[^/\s]+/\S*$' and length(url) <= 2000),
  added_at   timestamptz not null default now(),
  checked_at timestamptz,                    -- last fetch started
  synced_at  timestamptz,                    -- last fetch that worked
  busy_count integer not null default 0,
  last_error text
);
alter table app_private.coach_busy_sources enable row level security;
revoke all on app_private.coach_busy_sources from public, anon, authenticated;
comment on table app_private.coach_busy_sources is
  'Private calendar address per coach (a secret). Read only by the server, through functions.';

create table app_private.coach_busy_blocks (
  id       bigint generated always as identity primary key,
  coach_id uuid not null references app_private.coach_busy_sources (coach_id) on delete cascade,
  during   tstzrange not null check (not isempty(during) and not lower_inf(during) and not upper_inf(during))
);
create index coach_busy_blocks_during_idx on app_private.coach_busy_blocks using gist (coach_id, during);
alter table app_private.coach_busy_blocks enable row level security;
revoke all on app_private.coach_busy_blocks from public, anon, authenticated;
comment on table app_private.coach_busy_blocks is
  'Busy times read from a coach''s own calendar: start and end only.';

-- Calendar services whose private iCal links are accepted. Only these hosts
-- are ever fetched by the server (it checks the same list before every request).
create or replace function app_private.busy_calendar_url(p_url text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := regexp_replace(btrim(coalesce(p_url, '')), '^webcal://', 'https://', 'i');
  v_host text;
begin
  v_host := lower(substring(v from '^[hH][tT][tT][pP][sS]://([^/?#\s]+)/'));
  if v_host is null or length(v) > 2000 or v ~ '\s' then
    raise exception 'Paste the full calendar address (it starts with https:// or webcal://)'
      using errcode = '22023', hint = 'BUSY_CALENDAR_URL';
  end if;
  if not (v_host in ('calendar.google.com', 'outlook.live.com', 'outlook.office365.com', 'outlook.office.com')
          or v_host ~ '^p[0-9]{1,3}-caldav\.icloud\.com$') then
    raise exception 'Use the private iCal address from Google Calendar, Outlook or iCloud'
      using errcode = '22023', hint = 'BUSY_CALENDAR_URL';
  end if;
  return 'https://' || v_host || substring(v from '^[hH][tT][tT][pP][sS]://[^/?#\s]+(/.*)$');
end;
$$;

-- -----------------------------------------------------------------------------
-- The coach's own settings
-- -----------------------------------------------------------------------------
create or replace function public.set_busy_calendar(p_url text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_coach uuid := app_private.own_coach_id();
  v_url text := app_private.busy_calendar_url(p_url);
begin
  delete from app_private.coach_busy_sources where coach_id = v_coach;
  insert into app_private.coach_busy_sources (coach_id, url) values (v_coach, v_url);
  return substring(v_url from '^https://([^/]+)');
end;
$$;

create or replace function public.delete_busy_calendar()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from app_private.coach_busy_sources where coach_id = app_private.own_coach_id();
$$;

-- What the coach may see: the host (never the secret address), when it was
-- last read, how many busy times are coming up, and lessons that clash.
create or replace function public.busy_calendar_status()
returns table (host text, added_at timestamptz, checked_at timestamptz, synced_at timestamptz,
               busy_upcoming integer, clashes integer, last_error text)
language sql
stable
security definer
set search_path = ''
as $$
  select substring(s.url from '^https://([^/]+)'), s.added_at, s.checked_at, s.synced_at,
         (select count(*)::integer from app_private.coach_busy_blocks b
           where b.coach_id = s.coach_id and upper(b.during) > now()),
         (select count(distinct ls.id)::integer
            from public.lesson_sessions ls
            join app_private.coach_busy_blocks b on b.coach_id = ls.coach_id and b.during && ls.during
           where ls.coach_id = s.coach_id and ls.status = 'scheduled' and ls.starts_at > now()
             and not (lower(b.during) = ls.starts_at and upper(b.during) = ls.ends_at)),
         s.last_error
  from app_private.coach_busy_sources s
  where s.coach_id = app_private.own_coach_id();
$$;

-- -----------------------------------------------------------------------------
-- Server only: which calendars to read now, and storing what was read.
-- p_coach limits it to one coach; p_max_age_minutes skips calendars read more
-- recently than that. Returned rows are marked as being read, so many page
-- views at once fetch a calendar once.
-- -----------------------------------------------------------------------------
create or replace function public.busy_calendars_due(p_max_age_minutes integer, p_coach_ids uuid[] default null)
returns table (coach_id uuid, url text, timezone text, advance_days integer)
language sql
volatile
security definer
set search_path = ''
as $$
  update app_private.coach_busy_sources s
     set checked_at = now()
   where (p_coach_ids is null or s.coach_id = any (p_coach_ids))
     and (s.checked_at is null or s.checked_at <= now() - make_interval(mins => greatest(p_max_age_minutes, 0)))
     and exists (select 1 from public.coaches c where c.id = s.coach_id and c.is_active)
  returning s.coach_id, s.url,
            coalesce((select x.value #>> '{}' from public.system_settings x where x.key = 'academy.timezone'), 'Asia/Kuala_Lumpur'),
            app_private.setting_int('booking.max_advance_days', 60);
$$;

-- p_blocks: [{"s": "<start, ISO time>", "e": "<end>"}, …] for timed entries and
-- [{"d": "<first day>", "to": "<day after the last>"}, …] for all-day entries
-- (academy time zone). With p_error the old busy times stay.
-- p_url must still be the coach's address, so a calendar changed meanwhile is
-- not filled with the old one's times.
create or replace function public.store_busy_blocks(p_coach_id uuid, p_url text, p_blocks jsonb, p_error text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tz text := coalesce((select x.value #>> '{}' from public.system_settings x where x.key = 'academy.timezone'), 'Asia/Kuala_Lumpur');
begin
  perform 1 from app_private.coach_busy_sources s where s.coach_id = p_coach_id and s.url = p_url for update;
  if not found then
    return;
  end if;
  if p_error is not null then
    update app_private.coach_busy_sources set last_error = left(p_error, 300) where coach_id = p_coach_id;
    return;
  end if;
  if jsonb_typeof(coalesce(p_blocks, '[]')) <> 'array' or jsonb_array_length(coalesce(p_blocks, '[]')) > 5000 then
    raise exception 'Too many busy times' using errcode = '22023';
  end if;
  delete from app_private.coach_busy_blocks where coach_id = p_coach_id;
  insert into app_private.coach_busy_blocks (coach_id, during)
  select p_coach_id, r
  from (
    select case when x ? 'd'
                then tstzrange(((x->>'d')::date)::timestamp at time zone v_tz, ((x->>'to')::date)::timestamp at time zone v_tz, '[)')
                else tstzrange((x->>'s')::timestamptz, (x->>'e')::timestamptz, '[)') end as r
    from jsonb_array_elements(coalesce(p_blocks, '[]')) x
  ) t
  where not isempty(r) and upper(r) > now() - interval '1 day';
  update app_private.coach_busy_sources s
     set synced_at = now(), last_error = null,
         busy_count = (select count(*) from app_private.coach_busy_blocks b where b.coach_id = p_coach_id)
   where s.coach_id = p_coach_id;
end;
$$;

revoke all on function app_private.busy_calendar_url(text) from public, anon, authenticated;
revoke all on function public.set_busy_calendar(text) from public, anon;
revoke all on function public.delete_busy_calendar() from public, anon;
revoke all on function public.busy_calendar_status() from public, anon;
revoke all on function public.busy_calendars_due(integer, uuid[]) from public, anon, authenticated;
revoke all on function public.store_busy_blocks(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.set_busy_calendar(text) to authenticated;
grant execute on function public.delete_busy_calendar() to authenticated;
grant execute on function public.busy_calendar_status() to authenticated;
grant execute on function public.busy_calendars_due(integer, uuid[]) to service_role;
grant execute on function public.store_busy_blocks(uuid, text, jsonb, text) to service_role;

-- -----------------------------------------------------------------------------
-- Slot rules (from phase 3) with one more: the coach's own calendar is busy.
-- A busy time that is exactly one of this coach's academy lessons is that
-- lesson itself (its invitation in their calendar), not a clash.
-- -----------------------------------------------------------------------------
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
  return null;
end;
$$;
