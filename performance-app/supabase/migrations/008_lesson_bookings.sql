-- MIY Golf Performance — Phase 10: lesson bookings.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 004–007 first (coach links, lessons, approval).
--
-- What this adds:
--   * coach_availability — the coach's weekly windows (day, start, end, location).
--   * booking_settings   — lesson length, minimum notice, how far ahead students may book, time zone.
--   * bookings           — a student's request for one slot: requested → confirmed / declined / cancelled.
--
-- Rules the DATABASE enforces (the app only calls these functions):
--   * Only an APPROVED student can see slots or ask for one, and only the slots the coach opened.
--   * A slot cannot be held twice: two overlapping requests/confirmed lessons for one coach are refused
--     (an exclusion constraint, plus a per-coach lock so the loser always gets a friendly answer).
--   * Confirming a booking creates the planned lesson in the existing lessons list; cancelling cancels it.
--   * The coach's own planned lessons also block slots, so nothing is double-booked.
--   * Nobody edits bookings directly: students and coaches read their own rows and change them only
--     through request_booking / respond_booking / cancel_booking.

create extension if not exists btree_gist with schema extensions;

-- 1. Settings, one row per coach.
create table if not exists public.booking_settings (
  coach_id     uuid primary key references auth.users (id) on delete cascade,
  lesson_min   int  not null default 60 check (lesson_min between 15 and 240 and lesson_min % 5 = 0),
  notice_hours int  not null default 12 check (notice_hours between 0 and 336),
  max_days     int  not null default 30 check (max_days between 1 and 120),
  timezone     text not null default 'Asia/Kuala_Lumpur' check (timezone in ('Asia/Kuala_Lumpur', 'Asia/Singapore', 'Asia/Jakarta', 'Asia/Bangkok', 'UTC')),
  updated_at   timestamptz not null default now()
);
alter table public.booking_settings enable row level security;
drop policy if exists "booking_settings: coach reads" on public.booking_settings;
create policy "booking_settings: coach reads" on public.booking_settings
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "booking_settings: coach writes" on public.booking_settings;
create policy "booking_settings: coach writes" on public.booking_settings
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "booking_settings: coach edits" on public.booking_settings;
create policy "booking_settings: coach edits" on public.booking_settings
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);

-- 2. Weekly windows. weekday: 0 = Sunday … 6 = Saturday. Windows of one coach on one day cannot overlap.
create table if not exists public.coach_availability (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  weekday    int  not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  location   text not null default '' check (char_length(location) <= 80),
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  exclude using gist (coach_id with =, weekday with =, (tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time)) with &&)
);
create index if not exists coach_availability_coach on public.coach_availability (coach_id, weekday);
alter table public.coach_availability enable row level security;
drop policy if exists "coach_availability: coach reads" on public.coach_availability;
create policy "coach_availability: coach reads" on public.coach_availability
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach writes" on public.coach_availability;
create policy "coach_availability: coach writes" on public.coach_availability
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach edits" on public.coach_availability;
create policy "coach_availability: coach edits" on public.coach_availability
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach deletes" on public.coach_availability;
create policy "coach_availability: coach deletes" on public.coach_availability
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- 3. Bookings. Read-only for the two people involved; changed only by the functions below.
create table if not exists public.bookings (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references auth.users (id) on delete cascade,
  student_id   uuid not null references auth.users (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  location     text not null default '' check (char_length(location) <= 80),
  status       text not null default 'requested' check (status in ('requested', 'confirmed', 'declined', 'cancelled')),
  student_note text not null default '' check (char_length(student_note) <= 500),
  coach_note   text not null default '' check (char_length(coach_note) <= 500),     -- reason for declining / cancelling
  cancelled_by text check (cancelled_by in ('student', 'coach')),
  late_cancel  boolean not null default false,                                     -- student cancelled inside 24 hours
  lesson_id    uuid references public.coach_notes (id) on delete set null,         -- the planned lesson made on confirm
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (ends_at > starts_at),
  check (coach_id <> student_id),
  exclude using gist (coach_id with =, tstzrange(starts_at, ends_at) with &&) where (status in ('requested', 'confirmed'))
);
create index if not exists bookings_student on public.bookings (student_id, starts_at desc);
create index if not exists bookings_coach on public.bookings (coach_id, starts_at desc);
alter table public.bookings enable row level security;
drop policy if exists "bookings: read own" on public.bookings;
create policy "bookings: read own" on public.bookings
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
revoke insert, update, delete on public.bookings from anon, authenticated;

-- 4. Open slots for one coach between two dates (inclusive, at most 31 days).
--    Internal: callers go through open_slots() which checks who is asking.
create or replace function public.app_slots(p_coach uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, location text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  tz text; len int; notice int; maxd int;
begin
  select coalesce(b.timezone, 'Asia/Kuala_Lumpur'), coalesce(b.lesson_min, 60), coalesce(b.notice_hours, 12), coalesce(b.max_days, 30)
    into tz, len, notice, maxd
  from (select 1) x left join public.booking_settings b on b.coach_id = p_coach;

  return query
  with days as (
    select g::date as d from generate_series(p_from, least(p_to, p_from + 30), interval '1 day') g
  ), cand as (
    select (dd.d + a.start_time + make_interval(mins => k * len)) at time zone tz as s,
           (dd.d + a.start_time + make_interval(mins => (k + 1) * len)) at time zone tz as e,
           a.location as loc
    from days dd
    join public.coach_availability a on a.coach_id = p_coach and a.weekday = extract(dow from dd.d)::int
    cross join generate_series(0, 95) k
    where (k + 1) * len <= extract(epoch from (a.end_time - a.start_time)) / 60
  )
  select c.s, c.e, c.loc
  from cand c
  where c.s >= now() + make_interval(hours => notice)
    and c.s <= now() + make_interval(days => maxd)
    and not exists (
      select 1 from public.bookings bk
      where bk.coach_id = p_coach and bk.status in ('requested', 'confirmed') and tstzrange(bk.starts_at, bk.ends_at) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.coach_notes n
      where n.coach_id = p_coach and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
        and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(c.s, c.e)
    )
  order by c.s;
end;
$$;
revoke execute on function public.app_slots(uuid, date, date) from public, anon, authenticated;

-- The signed-in coach, or an APPROVED student of that coach, may list the open slots.
create or replace function public.open_slots(p_coach uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, location text)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if me <> p_coach and not exists (
    select 1 from public.coach_links l where l.coach_id = p_coach and l.student_id = me and l.status = 'approved'
  ) then
    raise exception 'Your coach has not approved you yet.' using errcode = '42501';
  end if;
  if p_to < p_from then raise exception 'Bad date range.' using errcode = '22023'; end if;
  return query select * from public.app_slots(p_coach, p_from, p_to);
end;
$$;

-- 5. A student asks for one open slot.
create or replace function public.request_booking(p_coach uuid, p_starts_at timestamptz, p_location text, p_note text default '')
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_end timestamptz;
  v_id uuid;
  tz text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = p_coach and l.student_id = me and l.status = 'approved') then
    raise exception 'Your coach has not approved you yet.' using errcode = '42501';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'The note is too long (500 letters at most).' using errcode = '22023'; end if;

  -- One request at a time per coach, so the loser of a race gets a clean answer, not a deadlock.
  perform pg_advisory_xact_lock(hashtextextended('bookings:' || p_coach::text, 0));

  select coalesce((select b.timezone from public.booking_settings b where b.coach_id = p_coach), 'Asia/Kuala_Lumpur') into tz;
  select s.ends_at into v_end
  from public.app_slots(p_coach, (p_starts_at at time zone tz)::date, (p_starts_at at time zone tz)::date) s
  where s.starts_at = p_starts_at and s.location = coalesce(p_location, '');
  if v_end is null then
    raise exception 'slot_unavailable: that time is not available any more. Pick another.' using errcode = 'P0001';
  end if;

  if (select count(*) from public.bookings b where b.student_id = me and b.coach_id = p_coach and b.status = 'requested') >= 3 then
    raise exception 'You already have 3 requests waiting. Wait for your coach to answer, or cancel one.' using errcode = 'P0001';
  end if;

  begin
    insert into public.bookings (coach_id, student_id, starts_at, ends_at, location, student_note)
    values (p_coach, me, p_starts_at, v_end, coalesce(p_location, ''), coalesce(p_note, ''))
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable: that time was just taken. Pick another.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

-- 6. The coach confirms or declines a request. Confirming plans the lesson in the lessons list.
create or replace function public.respond_booking(p_id uuid, p_action text, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  tz text;
  v_lesson uuid;
  v_local timestamp;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_action not in ('confirm', 'decline') then raise exception 'Action must be confirm or decline.' using errcode = '22023'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('bookings:' || me::text, 0));
  select * into b from public.bookings where id = p_id and coach_id = me for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status <> 'requested' then raise exception 'This request was already answered (%).', b.status using errcode = 'P0001'; end if;

  if p_action = 'decline' then
    update public.bookings set status = 'declined', coach_note = coalesce(p_reason, ''), decided_at = now() where id = b.id;
    return 'declined';
  end if;

  if b.starts_at < now() then raise exception 'That time has already passed. Decline it instead.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = me and l.student_id = b.student_id and l.status = 'approved') then
    raise exception 'This student is paused or removed. Reactivate them first.' using errcode = 'P0001';
  end if;
  select coalesce((select s.timezone from public.booking_settings s where s.coach_id = me), 'Asia/Kuala_Lumpur') into tz;
  v_local := b.starts_at at time zone tz;
  if exists (
    select 1 from public.coach_notes n
    where n.coach_id = me and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
      and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: you already have a lesson planned at that time.' using errcode = 'P0001';
  end if;

  v_lesson := gen_random_uuid();
  insert into public.coach_notes (id, coach_id, student_id, kind, note_date, title, lesson_time, duration_min, status)
  values (v_lesson, me, b.student_id, 'lesson', v_local::date, left(case when b.location = '' then 'Lesson' else 'Lesson · ' || b.location end, 120),
          to_char(v_local, 'HH24:MI'), (extract(epoch from (b.ends_at - b.starts_at)) / 60)::int, 'planned');
  update public.bookings set status = 'confirmed', coach_note = coalesce(p_reason, ''), decided_at = now(), lesson_id = v_lesson where id = b.id;
  return 'confirmed';
end;
$$;

-- 7. Either side cancels. A student cancelling a confirmed lesson inside 24 hours is marked late.
create or replace function public.cancel_booking(p_id uuid, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  who text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;
  select * into b from public.bookings where id = p_id and me in (coach_id, student_id) for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status not in ('requested', 'confirmed') then raise exception 'This booking is already %.', b.status using errcode = 'P0001'; end if;
  who := case when me = b.coach_id then 'coach' else 'student' end;
  update public.bookings
     set status = 'cancelled', cancelled_by = who, coach_note = case when who = 'coach' then coalesce(p_reason, '') else coach_note end,
         late_cancel = (who = 'student' and b.status = 'confirmed' and b.starts_at - now() < interval '24 hours'),
         decided_at = coalesce(decided_at, now())
   where id = b.id;
  if b.lesson_id is not null then
    update public.coach_notes set status = 'cancelled' where id = b.lesson_id and status = 'planned';
  end if;
  return 'cancelled';
end;
$$;

revoke execute on function public.open_slots(uuid, date, date) from public, anon;
revoke execute on function public.request_booking(uuid, timestamptz, text, text) from public, anon;
revoke execute on function public.respond_booking(uuid, text, text) from public, anon;
revoke execute on function public.cancel_booking(uuid, text) from public, anon;
grant execute on function public.open_slots(uuid, date, date) to authenticated;
grant execute on function public.request_booking(uuid, timestamptz, text, text) to authenticated;
grant execute on function public.respond_booking(uuid, text, text) to authenticated;
grant execute on function public.cancel_booking(uuid, text) to authenticated;

notify pgrst, 'reload schema';
