-- =============================================================================
-- NUSA Golf Academy · Migration 0005 · Sessions, bookings, attendance.
--
-- Double-booking protection is enforced by the DATABASE, not the UI:
--   * lesson_sessions: EXCLUDE overlapping sessions for the same coach
--   * lesson_sessions: EXCLUDE overlapping sessions for the same bookable facility
--   * bookings:        EXCLUDE overlapping confirmed bookings for the same student
--   * trigger: session capacity (group lessons) checked under a row lock
--   * trigger: location capacity (max concurrent sessions) checked under a row lock
-- =============================================================================

create table public.lesson_sessions (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches (id) on delete restrict,
  location_id  uuid not null references public.locations (id) on delete restrict,
  facility_id  uuid references public.location_facilities (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  during       tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  capacity     integer not null default 1 check (capacity between 1 and 50),
  status       public.session_status not null default 'scheduled',
  notes        text,
  created_by   uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '8 hours'),
  constraint lesson_sessions_no_coach_overlap
    exclude using gist (coach_id with =, during with &&) where (status <> 'cancelled'),
  constraint lesson_sessions_no_facility_overlap
    exclude using gist (facility_id with =, during with &&) where (facility_id is not null and status <> 'cancelled')
);
create index lesson_sessions_location_time_idx on public.lesson_sessions using gist (location_id, during);
create index lesson_sessions_coach_start_idx on public.lesson_sessions (coach_id, starts_at);
create index lesson_sessions_start_idx on public.lesson_sessions (starts_at);
create trigger lesson_sessions_updated_at before update on public.lesson_sessions
  for each row execute function app_private.set_updated_at();

create table public.bookings (
  id                  uuid primary key default gen_random_uuid(),
  session_id          uuid references public.lesson_sessions (id) on delete restrict,
  student_id          uuid not null references public.students (id) on delete restrict,
  coach_id            uuid not null references public.coaches (id) on delete restrict,
  location_id         uuid not null references public.locations (id) on delete restrict,
  programme_id        uuid not null references public.programmes (id) on delete restrict,
  starts_at           timestamptz not null,
  ends_at             timestamptz not null,
  during              tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  status              public.booking_status not null default 'requested',
  method              public.booking_method not null,
  package_purchase_id uuid references public.package_purchases (id) on delete restrict,
  price_myr           numeric(10, 2) check (price_myr is null or price_myr >= 0), -- pay-per-lesson price snapshot
  student_note        text check (char_length(student_note) <= 1000),
  requested_by        uuid references public.profiles (id) on delete set null,
  decided_by          uuid references public.profiles (id) on delete set null,
  decided_at          timestamptz,
  rejection_reason    text,
  cancelled_by        uuid references public.profiles (id) on delete set null,
  cancelled_at        timestamptz,
  cancellation_reason text,
  is_late_cancellation boolean not null default false,
  rescheduled_from_id uuid references public.bookings (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (ends_at > starts_at),
  check (status not in ('confirmed', 'completed', 'no_show') or session_id is not null),
  check (status <> 'rejected' or rejection_reason is not null),
  check (status <> 'cancelled' or cancelled_at is not null),
  constraint bookings_no_student_overlap
    exclude using gist (student_id with =, during with &&) where (status in ('confirmed', 'completed'))
);
create index bookings_student_start_idx on public.bookings (student_id, starts_at desc);
create index bookings_coach_start_idx on public.bookings (coach_id, starts_at desc);
create index bookings_session_idx on public.bookings (session_id);
create index bookings_status_idx on public.bookings (status, starts_at);
create index bookings_location_start_idx on public.bookings (location_id, starts_at);
create index bookings_purchase_idx on public.bookings (package_purchase_id);
-- A student cannot hold two live bookings in the same session.
create unique index bookings_one_per_student_session
  on public.bookings (session_id, student_id) where status in ('requested', 'confirmed', 'completed', 'no_show');
create trigger bookings_updated_at before update on public.bookings
  for each row execute function app_private.set_updated_at();

alter table public.credit_ledger
  add constraint credit_ledger_booking_fk foreign key (booking_id) references public.bookings (id) on delete restrict;
create index credit_ledger_booking_idx on public.credit_ledger (booking_id);

create table public.booking_attendance (
  id              uuid primary key default gen_random_uuid(),
  booking_id      uuid not null unique references public.bookings (id) on delete cascade,
  status          public.attendance_status not null,
  checked_in_at   timestamptz,
  credit_deducted boolean not null default false,
  notes           text,
  marked_by       uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger booking_attendance_updated_at before update on public.booking_attendance
  for each row execute function app_private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Integrity triggers
-- -----------------------------------------------------------------------------

-- Session: coach must work at the location; facility must belong to the location;
-- location concurrency limit respected (checked while holding a lock on the location).
create or replace function app_private.validate_lesson_session()
returns trigger
language plpgsql
security definer  -- must see/lock rows regardless of the caller's RLS
set search_path = ''
as $$
declare
  v_max integer;
  v_overlapping integer;
begin
  if new.status = 'cancelled' then
    return new;
  end if;

  if not exists (select 1 from public.coach_locations cl
                 where cl.coach_id = new.coach_id and cl.location_id = new.location_id) then
    raise exception 'Coach does not work at this location' using errcode = 'P0001', hint = 'COACH_NOT_AT_LOCATION';
  end if;

  if new.facility_id is not null and not exists (
      select 1 from public.location_facilities f
      where f.id = new.facility_id and f.location_id = new.location_id and f.is_active) then
    raise exception 'Facility is not available at this location' using errcode = 'P0001', hint = 'FACILITY_INVALID';
  end if;

  -- Serialise session creation per location so the capacity check is race-free.
  select l.max_concurrent_sessions into v_max
  from public.locations l where l.id = new.location_id
  for update;

  if v_max is not null then
    select count(*) into v_overlapping
    from public.lesson_sessions s
    where s.location_id = new.location_id
      and s.status <> 'cancelled'
      and s.id <> new.id
      and s.during && tstzrange(new.starts_at, new.ends_at, '[)');
    if v_overlapping >= v_max then
      raise exception 'Location is fully booked at this time' using errcode = 'P0001', hint = 'LOCATION_FULL';
    end if;
  end if;

  return new;
end;
$$;

create trigger lesson_sessions_validate
  before insert or update of coach_id, location_id, facility_id, starts_at, ends_at, status
  on public.lesson_sessions
  for each row execute function app_private.validate_lesson_session();

-- Booking: copy coach/location/programme/time from its session, enforce capacity
-- while holding a lock on the session row.
create or replace function app_private.sync_booking_with_session()
returns trigger
language plpgsql
security definer  -- must see/lock rows regardless of the caller's RLS
set search_path = ''
as $$
declare
  s public.lesson_sessions%rowtype;
  v_taken integer;
begin
  if new.session_id is null then
    return new;
  end if;

  select * into s from public.lesson_sessions where id = new.session_id for update;
  if not found then
    raise exception 'Session not found' using errcode = 'P0001', hint = 'SESSION_NOT_FOUND';
  end if;

  new.coach_id     := s.coach_id;
  new.location_id  := s.location_id;
  new.programme_id := s.programme_id;
  new.starts_at    := s.starts_at;
  new.ends_at      := s.ends_at;

  if new.status = 'confirmed'
     and (tg_op = 'INSERT' or old.status is distinct from 'confirmed' or old.session_id is distinct from new.session_id) then
    if s.status <> 'scheduled' then
      raise exception 'Session is not open for booking' using errcode = 'P0001', hint = 'SESSION_CLOSED';
    end if;
    select count(*) into v_taken
    from public.bookings b
    where b.session_id = s.id and b.status = 'confirmed' and b.id <> new.id;
    if v_taken >= s.capacity then
      raise exception 'This lesson is full' using errcode = 'P0001', hint = 'SESSION_FULL';
    end if;
  end if;

  return new;
end;
$$;

create trigger bookings_sync_session
  before insert or update of session_id, status
  on public.bookings
  for each row execute function app_private.sync_booking_with_session();
