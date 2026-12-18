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
