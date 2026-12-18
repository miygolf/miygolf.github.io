-- NGShot update: Phases 9-11 (approved students, lesson bookings, credits and payments).
-- For a project that already ran setup_all.sql before 18 Dec 2026.
-- Supabase -> SQL Editor -> New query -> paste ALL of this -> Run. Safe to run again.
-- The last result lists the 4 new tables.

-- ===== 007_client_approval.sql =====
-- MIY Golf Performance — Phase 9: coach-approved students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Before: a student who typed a coach's code was linked at once and the coach saw their data.
-- Now: the link starts as "pending". The coach sees only a name until they approve it. A coach can
-- also suspend a student (access stops at once) and reactivate them later.
--
--   pending    — asked to join; the coach sees the name, nothing else.
--   approved   — full coaching link (what every link was before).
--   suspended  — the coach has paused the student: no access to profile, rounds, notes or media.
--
-- Everyone who is linked today stays linked: their links become "approved". The status can only be
-- changed by the functions below (there is no update policy), so a student cannot approve themselves.

-- 1. Status column. Existing rows are backfilled as approved, then new rows default to pending.
alter table public.coach_links add column if not exists status text not null default 'approved';
alter table public.coach_links add column if not exists decided_at timestamptz;
do $$ begin
  alter table public.coach_links add constraint coach_links_status_check
    check (status in ('pending', 'approved', 'suspended'));
exception when duplicate_object then null;
end $$;
alter table public.coach_links alter column status set default 'pending';

-- 2. "Is the coach of" now means an APPROVED link. Every rule that uses it (profiles, rounds,
--    lessons, packages, drills, assessments, videos) is therefore closed to pending and suspended links.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student and l.status = 'approved'
  );
$$;

-- 3. The student asks to join the coach who owns `coach_code`. Always starts as pending.
drop function if exists public.link_coach(text);
create function public.link_coach(coach_code text)
returns table (coach_id uuid, full_name text, status text) language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  coach uuid;
  st text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select cc.coach_id into coach from public.coach_codes cc where cc.code = upper(regexp_replace(coach_code, '\s', '', 'g'));
  if coach is null then raise exception 'No coach has that code. Check it with your coach.' using errcode = 'P0002'; end if;
  if coach = me then raise exception 'That is your own coach code.' using errcode = '22023'; end if;
  insert into public.coach_links (coach_id, student_id, status) values (coach, me, 'pending') on conflict do nothing;
  select l.status into st from public.coach_links l where l.coach_id = coach and l.student_id = me;
  return query select coach, coalesce((select p.full_name from public.profiles p where p.id = coach), ''), st;
end;
$$;

-- 4. The coaches the signed-in student has asked, with the state of each request.
drop function if exists public.my_coaches();
create function public.my_coaches()
returns table (coach_id uuid, full_name text, home_club text, linked_at timestamptz, status text)
language sql stable security definer set search_path = '' as $$
  select l.coach_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status
  from public.coach_links l left join public.profiles p on p.id = l.coach_id
  where l.student_id = (select auth.uid())
  order by l.created_at;
$$;

-- 5. The signed-in coach's students in every state. A pending student's profile is closed to the
--    coach, so this gives only what is needed to decide: name, home club and when they asked.
create or replace function public.coach_clients()
returns table (student_id uuid, full_name text, home_club text, requested_at timestamptz, status text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.student_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status, l.decided_at
  from public.coach_links l left join public.profiles p on p.id = l.student_id
  where l.coach_id = (select auth.uid())
  order by (l.status = 'pending') desc, l.created_at desc;
$$;

-- 6. The coach approves, suspends or reactivates. Declining a request or removing a student is a
--    delete of the link (already allowed for both sides).
create or replace function public.set_client_status(p_student uuid, p_status text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cur text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_status not in ('approved', 'suspended') then
    raise exception 'Status must be approved or suspended.' using errcode = '22023';
  end if;
  select l.status into cur from public.coach_links l where l.coach_id = me and l.student_id = p_student for update;
  if cur is null then raise exception 'That student is not linked to you.' using errcode = 'P0002'; end if;
  if cur = 'pending' and p_status = 'suspended' then
    raise exception 'Approve the request first, or decline it.' using errcode = '22023';
  end if;
  update public.coach_links set status = p_status, decided_at = now() where coach_id = me and student_id = p_student;
  return p_status;
end;
$$;

revoke execute on function public.link_coach(text) from public, anon;
revoke execute on function public.my_coaches() from public, anon;
revoke execute on function public.coach_clients() from public, anon;
revoke execute on function public.set_client_status(uuid, text) from public, anon;
grant execute on function public.link_coach(text) to authenticated;
grant execute on function public.my_coaches() to authenticated;
grant execute on function public.coach_clients() to authenticated;
grant execute on function public.set_client_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== 008_lesson_bookings.sql =====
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

-- ===== 009_credits_payments.sql =====
-- MIY Golf Performance — Phase 11: lesson credits on bookings, and payments.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 006 (packages), 007 (approval) and 008 (bookings) first.
--
--   * Confirming a booking now counts the lesson against the student's oldest running package that still
--     has a lesson left (done and already-planned lessons each use one). No package → a pay-per-lesson booking.
--     The package card then shows the lesson as "booked" and the credits left drop as lessons are done.
--   * payments — the coach's record of money received (Malaysian ringgit): amount, method, date, optional
--     package. The student can read their own. Nobody deletes or rewrites a payment: a mistake is VOIDED
--     (with the time it was voided), so the history stays honest.

-- 1. Payments.
create table if not exists public.payments (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  package_id uuid references public.coaching_packages (id) on delete set null,
  amount     numeric(10,2) not null check (amount > 0 and amount < 100000),
  method     text not null default 'bank_transfer' check (method in ('cash', 'bank_transfer', 'ewallet', 'card', 'other')),
  paid_on    date not null default current_date,
  note       text not null default '' check (char_length(note) <= 200),
  voided_at  timestamptz,
  created_at timestamptz not null default now(),
  check (coach_id <> student_id)
);
create index if not exists payments_student on public.payments (student_id, paid_on desc);
create index if not exists payments_coach on public.payments (coach_id, paid_on desc);
alter table public.payments enable row level security;

drop policy if exists "payments: read own" on public.payments;
create policy "payments: read own" on public.payments
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
-- Only the coach records a payment, only for a student they currently coach, and a package must belong to that pair.
drop policy if exists "payments: coach records" on public.payments;
create policy "payments: coach records" on public.payments
  for insert to authenticated with check (
    (select auth.uid()) = coach_id and public.is_coach_of(student_id)
    and (package_id is null or exists (select 1 from public.coaching_packages p where p.id = payments.package_id and p.coach_id = payments.coach_id and p.student_id = payments.student_id))
  );
drop policy if exists "payments: coach voids" on public.payments;
create policy "payments: coach voids" on public.payments
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
revoke delete on public.payments from anon, authenticated;

-- The only change allowed after saving: add a note and void it (once).
create or replace function public.payments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.coach_id <> old.coach_id or new.student_id <> old.student_id or new.package_id is distinct from old.package_id
     or new.amount <> old.amount or new.method <> old.method or new.paid_on <> old.paid_on or new.created_at <> old.created_at then
    raise exception 'A recorded payment cannot be changed. Void it and record a new one.' using errcode = 'P0001';
  end if;
  if old.voided_at is not null and new.voided_at is distinct from old.voided_at then
    raise exception 'This payment is already voided.' using errcode = 'P0001';
  end if;
  if new.voided_at is not null and old.voided_at is null then new.voided_at := now(); end if;
  return new;
end;
$$;
revoke execute on function public.payments_guard() from public, anon, authenticated;
drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before update on public.payments for each row execute function public.payments_guard();

-- 2. respond_booking again, now attaching the package. (Same name and arguments as in 008, so it replaces it.)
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


notify pgrst, 'reload schema';

-- ===== grants =====
grant select, insert, update, delete on public.booking_settings, public.coach_availability to authenticated;
grant select on public.bookings to authenticated;
grant select, insert, update on public.payments to authenticated;
notify pgrst, 'reload schema';

-- ===== check =====
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('booking_settings', 'coach_availability', 'bookings', 'payments')
order by table_name;
