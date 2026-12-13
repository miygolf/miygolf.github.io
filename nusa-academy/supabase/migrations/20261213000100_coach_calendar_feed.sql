-- =============================================================================
-- Coach calendar feed: a private link a coach adds to Google Calendar (or any
-- calendar app) once ("From URL"), so booked lessons appear there by
-- themselves.
--   * The link holds a random secret (244 random bits). Only its SHA-256 hash is
--     stored, so the database cannot give the link back: the coach copies it
--     when it is made, and can make a new one (the old one stops working) or
--     turn it off.
--   * The app (signed-in coach) can create, replace, turn off and see the
--     status of their own link. Nobody reads the table directly.
--   * The feed itself is read only by the server (service role), which is
--     the only caller of calendar_feed(); signed-out visitors still cannot
--     call any database function.
--   * The feed holds what the coach already sees in the app, minus private
--     details: lesson, place, time and students' first names + initial.
-- =============================================================================

create table public.coach_calendar_feeds (
  coach_id        uuid primary key references public.coaches (id) on delete cascade,
  token_hash      text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz not null default now(),
  last_fetched_at timestamptz
);
alter table public.coach_calendar_feeds enable row level security;
revoke all on public.coach_calendar_feeds from public, anon, authenticated;
comment on table public.coach_calendar_feeds is
  'One private calendar link per coach. Only the hash of the secret is kept. Reached through functions only.';

-- The signed-in user's own active coach record, or an error.
create or replace function app_private.own_coach_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v uuid;
begin
  select c.id into v
  from public.coaches c join public.profiles p on p.id = c.profile_id
  where c.profile_id = auth.uid() and c.is_active and p.status = 'active';
  if v is null then
    raise exception 'Only an active coach has a calendar link' using errcode = '42501', hint = 'NOT_A_COACH';
  end if;
  return v;
end;
$$;
revoke all on function app_private.own_coach_id() from public, anon;

-- Make (or replace) the caller's link. Returns the secret once.
create or replace function public.create_calendar_feed()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_coach uuid := app_private.own_coach_id();
  -- Two v4 UUIDs from the server's secure random source: 244 random bits.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.coach_calendar_feeds (coach_id, token_hash)
  values (v_coach, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
  on conflict (coach_id) do update
    set token_hash = excluded.token_hash, created_at = now(), last_fetched_at = null;
  return v_token;
end;
$$;

-- Turn the caller's link off.
create or replace function public.delete_calendar_feed()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.coach_calendar_feeds where coach_id = app_private.own_coach_id();
$$;

-- Whether the caller has a link, and when a calendar last read it.
create or replace function public.calendar_feed_status()
returns table (created_at timestamptz, last_fetched_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select f.created_at, f.last_fetched_at
  from public.coach_calendar_feeds f
  where f.coach_id = (select c.id from public.coaches c where c.profile_id = auth.uid());
$$;

-- Server only: the lessons behind a link (30 days back, 120 ahead).
-- Returns no rows for an unknown link or a coach who is no longer active.
create or replace function public.calendar_feed(p_token text)
returns table (
  session_id uuid, starts_at timestamptz, ends_at timestamptz, status text,
  coach_name text, programme text, location text, address text,
  capacity integer, students text, golfers integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_coach uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select f.coach_id into v_coach
  from public.coach_calendar_feeds f
  join public.coaches c on c.id = f.coach_id and c.is_active
  join public.profiles p on p.id = c.profile_id and p.status = 'active'
  where f.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if v_coach is null then
    return;
  end if;
  -- Calendars poll often: note the time at most once an hour.
  update public.coach_calendar_feeds
     set last_fetched_at = now()
   where coach_id = v_coach and (last_fetched_at is null or last_fetched_at < now() - interval '1 hour');

  return query
  select s.id, s.starts_at, s.ends_at, s.status::text,
         co.display_name, pr.name, l.name,
         nullif(concat_ws(', ', l.address_line1, l.city), ''),
         s.capacity,
         string_agg(st.first_name || coalesce(' ' || nullif(left(st.last_name, 1), '') || '.', ''), ', '
                    order by st.first_name),
         count(b.id)::integer
  from public.lesson_sessions s
  join public.coaches co on co.id = s.coach_id
  join public.programmes pr on pr.id = s.programme_id
  join public.locations l on l.id = s.location_id
  join public.bookings b on b.session_id = s.id and b.status in ('confirmed', 'completed', 'no_show')
  join public.students st on st.id = b.student_id
  where s.coach_id = v_coach
    and s.status <> 'cancelled'
    and s.starts_at >= now() - interval '30 days'
    and s.starts_at < now() + interval '120 days'
  group by s.id, co.display_name, pr.name, l.name, l.address_line1, l.city
  order by s.starts_at
  limit 2000;
end;
$$;

revoke all on function public.create_calendar_feed() from public, anon;
revoke all on function public.delete_calendar_feed() from public, anon;
revoke all on function public.calendar_feed_status() from public, anon;
revoke all on function public.calendar_feed(text) from public, anon, authenticated;
grant execute on function public.create_calendar_feed() to authenticated;
grant execute on function public.delete_calendar_feed() to authenticated;
grant execute on function public.calendar_feed_status() to authenticated;
grant execute on function public.calendar_feed(text) to service_role;
