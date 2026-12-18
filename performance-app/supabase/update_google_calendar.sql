-- MIY Golf Performance: UPDATE for Google Calendar (Phase 12).
-- For a project that ALREADY ran setup_all.sql or update_phases_9_11.sql.
-- Supabase -> SQL Editor -> New query -> paste all of this -> Run. Safe to run again.
-- The last result lists the new table: you should see 2 rows (calendar_busy, coach_calendar).
-- After this, create the `sync-calendar` Edge Function (see README), or the app cannot read the calendar.

-- ===== migrations/010_calendar_busy.sql =====
-- MIY Golf Performance — Phase 12: read the coach's Google Calendar so students cannot book over it.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 008 and 009 first (bookings). Also needs the `sync-calendar` Edge Function (see README) to fill it.
--
-- What this adds:
--   * coach_calendar — the coach's private Google Calendar link ("secret address in iCal format"),
--     plus when it was last read and whether that worked. Only the coach can see or change their own row.
--   * calendar_busy  — ONLY the start and end of each busy time, copied from that calendar by the Edge Function.
--     No event titles, places or guests are ever stored. Nobody can read this table directly.
--   * open slots and booking requests skip busy times; confirming a request over a busy time is refused.
--
-- The calendar link is a secret: whoever has it can read the calendar. It is stored here in plain text,
-- visible only to the coach (row level security) and to the Edge Function. Only calendar.google.com links are accepted.

create table if not exists public.coach_calendar (
  coach_id        uuid primary key references auth.users (id) on delete cascade,
  ical_url        text not null check (
    char_length(ical_url) <= 400
    and ical_url ~ '^https://calendar\.google\.com/calendar/ical/[^/?#[:space:]]+/(private-[A-Za-z0-9]+|public)/basic\.ics$'
  ),
  last_attempt_at timestamptz,
  last_synced_at  timestamptz,
  last_error      text check (char_length(last_error) <= 200),
  busy_count      int not null default 0,
  created_at      timestamptz not null default now()
);
alter table public.coach_calendar enable row level security;
drop policy if exists "coach_calendar: coach reads" on public.coach_calendar;
create policy "coach_calendar: coach reads" on public.coach_calendar
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach writes" on public.coach_calendar;
create policy "coach_calendar: coach writes" on public.coach_calendar
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach edits" on public.coach_calendar;
create policy "coach_calendar: coach edits" on public.coach_calendar
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach deletes" on public.coach_calendar;
create policy "coach_calendar: coach deletes" on public.coach_calendar
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- Busy times: written only by calendar_apply(), read only by the slot functions below.
create table if not exists public.calendar_busy (
  coach_id  uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at   timestamptz not null,
  check (ends_at > starts_at)
);
create index if not exists calendar_busy_coach on public.calendar_busy (coach_id, starts_at);
alter table public.calendar_busy enable row level security;
revoke all on public.calendar_busy from public, anon, authenticated;

-- Changing or removing the link throws away the old busy times, so nothing stale keeps blocking slots.
create or replace function public.coach_calendar_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.calendar_busy where coach_id = old.coach_id;
  if tg_op = 'DELETE' then return old; end if;
  new.last_attempt_at := null; new.last_synced_at := null; new.last_error := null; new.busy_count := 0;
  return new;
end;
$$;
revoke execute on function public.coach_calendar_reset() from public, anon, authenticated;
drop trigger if exists coach_calendar_reset_del on public.coach_calendar;
create trigger coach_calendar_reset_del before delete on public.coach_calendar for each row execute function public.coach_calendar_reset();
drop trigger if exists coach_calendar_reset_upd on public.coach_calendar;
create trigger coach_calendar_reset_upd before update of ical_url on public.coach_calendar
  for each row when (old.ical_url is distinct from new.ical_url) execute function public.coach_calendar_reset();

-- Used ONLY by the sync-calendar Edge Function (it connects as the database owner). Nobody signed in can run these.
-- calendar_claim: says whether a read is due and, if so, hands over the link and marks the attempt (so a crowd of
-- students opening the page cannot make the function hammer Google).
create or replace function public.calendar_claim(p_coach uuid, p_min_age interval)
returns table (st text, url text, zone text)
language plpgsql volatile security definer set search_path = '' as $$
declare c public.coach_calendar;
begin
  select * into c from public.coach_calendar where coach_id = p_coach for update;
  if c.coach_id is null then return query select 'none'::text, null::text, null::text; return; end if;
  if c.last_attempt_at is not null and c.last_attempt_at > now() - p_min_age then
    return query select 'fresh'::text, null::text, null::text; return;
  end if;
  update public.coach_calendar set last_attempt_at = now() where coach_id = p_coach;
  return query select 'claimed'::text, c.ical_url, coalesce((select b.timezone from public.booking_settings b where b.coach_id = p_coach), 'Asia/Kuala_Lumpur');
end;
$$;
revoke execute on function public.calendar_claim(uuid, interval) from public, anon, authenticated;

-- calendar_apply: swaps in the new busy times in one step, or records why the read failed (old times stay).
-- p_rows is a list like [{"s": "2026-12-20T02:00:00Z", "e": "2026-12-20T03:00:00Z"}].
create or replace function public.calendar_apply(p_coach uuid, p_url text, p_rows jsonb, p_error text)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if not exists (select 1 from public.coach_calendar where coach_id = p_coach and ical_url = p_url) then
    return 0; -- the link was changed or removed while we were reading it
  end if;
  if p_error is not null then
    update public.coach_calendar set last_error = left(p_error, 200) where coach_id = p_coach;
    return 0;
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Bad busy list.' using errcode = '22023';
  end if;
  delete from public.calendar_busy where coach_id = p_coach;
  insert into public.calendar_busy (coach_id, starts_at, ends_at)
    select p_coach, (r ->> 's')::timestamptz, (r ->> 'e')::timestamptz
    from jsonb_array_elements(p_rows) r
    where (r ->> 'e')::timestamptz > (r ->> 's')::timestamptz;
  get diagnostics n = row_count;
  update public.coach_calendar set last_synced_at = now(), last_error = null, busy_count = n where coach_id = p_coach;
  return n;
end;
$$;
revoke execute on function public.calendar_apply(uuid, text, jsonb, text) from public, anon, authenticated;

-- Open slots now skip busy times (this replaces the function from 008; request_booking uses it too).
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
      select 1 from public.calendar_busy cb
      where cb.coach_id = p_coach and tstzrange(cb.starts_at, cb.ends_at) && tstzrange(c.s, c.e)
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

-- Confirming is refused if the time now clashes with the calendar (this replaces the function from 009).
create or replace function public.respond_booking(p_id uuid, p_action text, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  tz text;
  v_lesson uuid;
  v_local timestamp;
  v_pkg uuid;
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
  if exists (
    select 1 from public.calendar_busy cb
    where cb.coach_id = me and tstzrange(cb.starts_at, cb.ends_at) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: that time now clashes with something in your Google Calendar. Decline this request, or move the event first.' using errcode = 'P0001';
  end if;

  -- The lesson counts towards the oldest package that is still running and has a lesson left
  -- (done and already-planned lessons both use a credit). No package: it is a pay-per-lesson booking.
  select p.id into v_pkg
  from public.coaching_packages p
  where p.coach_id = me and p.student_id = b.student_id and not p.closed
    and (p.expires_on is null or p.expires_on >= v_local::date)
    and p.start_date <= v_local::date
    and p.sessions > (select count(*) from public.coach_notes n where n.package_id = p.id and n.kind = 'lesson' and n.status in ('done', 'planned'))
  order by p.start_date, p.created_at
  limit 1;

  v_lesson := gen_random_uuid();
  insert into public.coach_notes (id, coach_id, student_id, kind, note_date, title, lesson_time, duration_min, status, package_id)
  values (v_lesson, me, b.student_id, 'lesson', v_local::date, left(case when b.location = '' then 'Lesson' else 'Lesson · ' || b.location end, 120),
          to_char(v_local, 'HH24:MI'), (extract(epoch from (b.ends_at - b.starts_at)) / 60)::int, 'planned', v_pkg);
  update public.bookings set status = 'confirmed', coach_note = coalesce(p_reason, ''), decided_at = now(), lesson_id = v_lesson where id = b.id;
  return 'confirmed';
end;
$$;

-- ===== grants =====
grant select, insert, update, delete on public.coach_calendar to authenticated;

-- ===== tell the API about the new table =====
notify pgrst, 'reload schema';

-- ===== check =====
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('coach_calendar', 'calendar_busy')
order by table_name;
