-- =============================================================================
-- NUSA Golf Academy · Migration 0014 · Phase 3: availability and booking.
--   * Coach weekly availability (replaced atomically, overlaps refused) and
--     time off (refused while lessons are booked in that period).
--   * get_available_slots: free start times from availability, opening hours,
--     closures, time off, existing lessons, location capacity, lead time and
--     booking horizon. Group lessons with spare places are offered to join.
--   * book_lesson (automatic when every switch allows it, otherwise a request),
--     staff_book, approve / reject, cancel (late-cancel flag), reschedule.
--   * Every booking write runs in one transaction, re-validates everything,
--     serialises per coach with an advisory lock, and still relies on the
--     Phase 1 exclusion constraints and capacity triggers as the last word.
--   * In-app notifications for requests, confirmations, rejections, cancels.
-- Credits are only reserved here (a package is attached to the booking when
-- one has unreserved credits); deduction happens at attendance (Phase 4).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Settings helpers
-- -----------------------------------------------------------------------------
create or replace function app_private.setting_int(p_key text, p_default integer)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::integer from public.system_settings s
                   where s.key = p_key and jsonb_typeof(s.value) = 'number'), p_default);
$$;

create or replace function app_private.setting_bool(p_key text, p_default boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::boolean from public.system_settings s
                   where s.key = p_key and jsonb_typeof(s.value) = 'boolean'), p_default);
$$;

-- -----------------------------------------------------------------------------
-- Coach availability: no overlapping windows for the same coach and weekday
-- (across locations too: a coach cannot be in two places at once).
-- -----------------------------------------------------------------------------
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
      and a.weekday = new.weekday
      and a.is_active
      and a.id <> new.id
      and a.start_time < new.end_time and new.start_time < a.end_time
      and daterange(a.effective_from, a.effective_to, '[]') && daterange(new.effective_from, new.effective_to, '[]')
  ) then
    raise exception 'Availability overlaps another window on the same day'
      using errcode = 'P0001', hint = 'AVAILABILITY_OVERLAP';
  end if;
  return new;
end;
$$;
create trigger coach_availability_no_overlap
  before insert or update on public.coach_availability
  for each row execute function app_private.check_coach_availability();

-- Replace a coach's weekly pattern at one location in one call. SECURITY
-- INVOKER: RLS decides (schedules.manage, or the coach with availability.manage_own).
-- p_rows: [{"weekday":1,"start":"09:00","end":"12:00"}, ...]
create or replace function public.set_coach_availability(p_coach_id uuid, p_location_id uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r jsonb;
  v_count integer := 0;
begin
  if not (app_private.has_permission('schedules.manage')
          or (coalesce(p_coach_id = app_private.my_coach_id(), false) and app_private.has_permission('availability.manage_own'))) then
    raise exception 'You cannot change this coach''s availability' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Availability must be a list' using errcode = '22023';
  end if;
  delete from public.coach_availability where coach_id = p_coach_id and location_id = p_location_id;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.coach_availability (coach_id, location_id, weekday, start_time, end_time)
    values (p_coach_id, p_location_id, (r ->> 'weekday')::smallint, (r ->> 'start')::time, (r ->> 'end')::time);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Time off may not hide lessons that are already booked.
create or replace function app_private.check_coach_time_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.lesson_sessions s
    where s.coach_id = new.coach_id
      and s.status = 'scheduled'
      and s.during && tstzrange(new.starts_at, new.ends_at, '[)')
  ) then
    raise exception 'Lessons are booked in this period'
      using errcode = 'P0001', hint = 'TIME_OFF_HAS_LESSONS';
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end;
$$;
create trigger coach_time_off_check
  before insert or update of coach_id, starts_at, ends_at on public.coach_time_off
  for each row execute function app_private.check_coach_time_off();

-- -----------------------------------------------------------------------------
-- Slot rules. Returns NULL when the time can be booked, otherwise a hint code.
-- p_staff = staff booking: lead time, horizon and coach availability are not
-- applied (staff may book outside the coach's published windows); hours,
-- closures and time off still are.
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
  return null;
end;
$$;

-- Automatic booking needs every switch on: academy, coach, location, programme.
create or replace function public.booking_mode(p_coach_id uuid, p_location_id uuid, p_programme_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.setting_bool('booking.auto_enabled', true)
               and coalesce((select c.auto_booking_enabled from public.coaches c where c.id = p_coach_id), false)
               and coalesce((select l.auto_booking_enabled from public.locations l where l.id = p_location_id), false)
               and coalesce((select p.auto_booking_enabled from public.programmes p where p.id = p_programme_id), false)
         then 'automatic' else 'request' end;
$$;

-- An existing group session at exactly this time with a free place, if any.
create or replace function app_private.joinable_session(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_starts_at timestamptz, p_ends_at timestamptz)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.lesson_sessions s
  where s.coach_id = p_coach_id and s.location_id = p_location_id and s.programme_id = p_programme_id
    and s.starts_at = p_starts_at and s.ends_at = p_ends_at
    and s.status = 'scheduled'
    and s.capacity > 1
    and (select count(*) from public.bookings b where b.session_id = s.id and b.status = 'confirmed') < s.capacity
  limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Free slots for one coach, location and programme between two dates
-- (location-local dates, at most 31 days). Anyone signed in may ask; only free
-- times (and spare places in group lessons) are revealed, never who booked.
-- -----------------------------------------------------------------------------
create or replace function public.get_available_slots(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_from date, p_to date)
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
  v_staff boolean := app_private.has_permission('bookings.manage');
  v_max integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to see available times' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a range of at most 31 days' using errcode = '22023';
  end if;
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
                                   c.s_at + make_interval(mins => v_minutes), v_staff) is null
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

-- -----------------------------------------------------------------------------
-- Notifications (in-app). Delivery by email/WhatsApp comes in Phase 6.
-- -----------------------------------------------------------------------------
create or replace function app_private.notify(
  p_profile_id uuid, p_type public.notification_type, p_title text, p_body text, p_link text, p_booking_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, type, title, body, link, data)
  select p_profile_id, p_type, left(p_title, 160), left(p_body, 1000), p_link, jsonb_build_object('booking_id', p_booking_id)
  where p_profile_id is not null and p_profile_id is distinct from auth.uid();
$$;

-- Student (own login) and every linked guardian.
create or replace function app_private.notify_student_side(
  p_student_id uuid, p_type public.notification_type, p_title text, p_body text, p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select s.profile_id as pid, '/student/bookings' as link from public.students s
    where s.id = p_student_id and s.profile_id is not null
    union
    select pa.profile_id, '/parent/bookings' from public.parent_students ps
    join public.parents pa on pa.id = ps.parent_id where ps.student_id = p_student_id
  loop
    perform app_private.notify(r.pid, p_type, p_title, p_body, r.link, p_booking_id);
  end loop;
end;
$$;

create or replace function app_private.notify_coach(
  p_coach_id uuid, p_type public.notification_type, p_title text, p_body text, p_booking_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select app_private.notify(c.profile_id, p_type, p_title, p_body, '/coach/bookings', p_booking_id)
  from public.coaches c where c.id = p_coach_id;
$$;

-- "Sat 3 Jan, 10:00 · Private Lesson" in the location's time zone.
create or replace function app_private.booking_label(p_booking_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select to_char(b.starts_at at time zone l.timezone, 'Dy FMDD Mon, HH24:MI') || ' · ' || p.name
         || ' · ' || st.first_name || ' ' || st.last_name
  from public.bookings b
  join public.locations l on l.id = b.location_id
  join public.programmes p on p.id = b.programme_id
  join public.students st on st.id = b.student_id
  where b.id = p_booking_id;
$$;

-- -----------------------------------------------------------------------------
-- Credits: an active package that covers this lesson and still has credits
-- that are not already reserved by other upcoming bookings.
-- -----------------------------------------------------------------------------
create or replace function app_private.pick_package(
  p_student_id uuid, p_programme_id uuid, p_location_id uuid, p_starts_at timestamptz, p_ignore_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pp.id
  from public.package_purchases pp
  join public.package_balances pb on pb.package_purchase_id = pp.id
  where pp.student_id = p_student_id
    and pp.status = 'active'
    and (pp.expires_at is null or pp.expires_at > p_starts_at)
    and (not exists (select 1 from public.package_programmes x where x.package_id = pp.package_id)
         or exists (select 1 from public.package_programmes x where x.package_id = pp.package_id and x.programme_id = p_programme_id))
    and (not exists (select 1 from public.package_locations x where x.package_id = pp.package_id)
         or exists (select 1 from public.package_locations x where x.package_id = pp.package_id and x.location_id = p_location_id))
    and pb.credits_remaining - (
      select count(*) from public.bookings b
      where b.package_purchase_id = pp.id
        and b.status in ('requested', 'confirmed')
        and b.id is distinct from p_ignore_booking
        and not exists (select 1 from public.credit_ledger cl
                        where cl.booking_id = b.id and cl.entry_type = 'lesson_deduction')) > 0
  order by pp.expires_at nulls last, pp.created_at
  limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Core write: validate and create one booking (requested or confirmed).
-- Callers check WHO may book; this checks WHAT may be booked.
-- -----------------------------------------------------------------------------
create or replace function app_private.place_booking(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_status public.booking_status, p_method public.booking_method,
  p_note text, p_staff boolean, p_minutes integer, p_rescheduled_from uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prog public.programmes%rowtype;
  v_student public.students%rowtype;
  v_ends timestamptz;
  v_problem text;
  v_session uuid;
  v_package uuid;
  v_price numeric(10, 2);
  v_id uuid;
begin
  select * into v_prog from public.programmes where id = p_programme_id;
  select * into v_student from public.students where id = p_student_id;
  if v_student.id is null then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_student.status <> 'active' then
    raise exception 'This student is not active' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  if v_prog.id is null then
    raise exception 'Programme not found' using errcode = 'P0001', hint = 'PROGRAMME_NOT_OFFERED';
  end if;
  if (v_prog.audience = 'junior' and not v_student.is_junior)
     or (v_prog.audience = 'adult' and v_student.is_junior) then
    raise exception 'This programme is not for this student''s age group' using errcode = 'P0001', hint = 'STUDENT_AUDIENCE';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Note is too long' using errcode = '22001';
  end if;

  v_ends := p_starts_at + make_interval(mins => coalesce(p_minutes, v_prog.default_duration_minutes));

  -- One booking at a time per coach: availability, overlap and capacity are
  -- read and written under this lock (the constraints remain the final guard).
  perform pg_advisory_xact_lock(hashtext('coach:' || p_coach_id::text));

  v_problem := app_private.slot_problem(p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, p_staff);
  if v_problem is not null then
    raise exception 'That time cannot be booked (%)', v_problem using errcode = 'P0001', hint = v_problem;
  end if;

  v_session := app_private.joinable_session(p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends);
  if v_session is null and exists (
      select 1 from public.lesson_sessions s
      where s.coach_id = p_coach_id and s.status <> 'cancelled'
        and s.during && tstzrange(p_starts_at, v_ends, '[)')) then
    raise exception 'That time was just taken' using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end if;
  if exists (
      select 1 from public.bookings b
      where b.student_id = p_student_id and b.status in ('requested', 'confirmed')
        and b.id is distinct from p_rescheduled_from
        and b.during && tstzrange(p_starts_at, v_ends, '[)')) then
    raise exception 'The student already has a lesson at that time' using errcode = 'P0001', hint = 'STUDENT_BUSY';
  end if;

  v_package := app_private.pick_package(p_student_id, p_programme_id, p_location_id, p_starts_at, null);
  if v_package is null then
    select coalesce(pl.price_myr, v_prog.base_price_myr) into v_price
    from public.programme_locations pl where pl.programme_id = p_programme_id and pl.location_id = p_location_id;
  end if;

  if p_status = 'confirmed' and v_session is null then
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, created_by)
    values (p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, v_prog.max_participants, auth.uid())
    returning id into v_session;
  end if;

  insert into public.bookings (
    session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
    status, method, package_purchase_id, price_myr, student_note, requested_by,
    decided_by, decided_at, rescheduled_from_id)
  values (
    case when p_status = 'confirmed' then v_session end,
    p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends,
    p_status, p_method, v_package, v_price, nullif(trim(coalesce(p_note, '')), ''), auth.uid(),
    case when p_status = 'confirmed' then auth.uid() end,
    case when p_status = 'confirmed' then now() end,
    p_rescheduled_from)
  returning id into v_id;
  return v_id;
end;
$$;

-- Cancels one booking row and frees its session when nobody else is in it.
create or replace function app_private.cancel_booking_row(p_booking_id uuid, p_reason text, p_late boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
begin
  update public.bookings
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancellation_reason = p_reason, is_late_cancellation = p_late
   where id = p_booking_id
  returning session_id into v_session;
  if v_session is not null and not exists (
      select 1 from public.bookings b where b.session_id = v_session and b.status = 'confirmed') then
    update public.lesson_sessions set status = 'cancelled', cancelled_at = now()
     where id = v_session and status = 'scheduled';
  end if;
end;
$$;

create or replace function app_private.can_decide_booking(p_coach_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.has_permission('bookings.approve')
      or app_private.has_permission('bookings.manage')
      or (app_private.has_permission('bookings.approve_own') and coalesce(p_coach_id = app_private.my_coach_id(), false));
$$;

-- -----------------------------------------------------------------------------
-- Public booking API
-- -----------------------------------------------------------------------------

-- Student / guardian (or staff on their behalf) books a time: confirmed at
-- once when automatic booking is allowed, otherwise sent for approval.
create or replace function public.book_lesson(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auto boolean;
  v_id uuid;
  v_label text;
begin
  if not (coalesce(p_student_id = any (app_private.bookable_student_ids()), false) or app_private.has_permission('bookings.manage')) then
    raise exception 'You cannot book lessons for this student' using errcode = '42501';
  end if;
  v_auto := public.booking_mode(p_coach_id, p_location_id, p_programme_id) = 'automatic';
  v_id := app_private.place_booking(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at,
    case when v_auto then 'confirmed' else 'requested' end::public.booking_status,
    case when v_auto then 'automatic' else 'manual_request' end::public.booking_method,
    p_note, false, null, null);
  v_label := app_private.booking_label(v_id);
  if v_auto then
    perform app_private.notify_coach(p_coach_id, 'booking_confirmed', 'New lesson booked', v_label, v_id);
    perform app_private.notify_student_side(p_student_id, 'booking_confirmed', 'Lesson confirmed', v_label, v_id);
  else
    perform app_private.notify_coach(p_coach_id, 'booking_requested', 'New booking request', v_label, v_id);
  end if;
  return jsonb_build_object('booking_id', v_id, 'status', case when v_auto then 'confirmed' else 'requested' end);
end;
$$;

-- Staff create a confirmed lesson directly (phone or walk-in bookings). Lead
-- time, horizon and coach availability do not apply; hours, closures, time
-- off and every double-booking guard still do.
create or replace function public.staff_book(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_minutes integer default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app_private.has_permission('bookings.manage') then
    raise exception 'You do not have permission to create bookings' using errcode = '42501';
  end if;
  if p_minutes is not null and (p_minutes < 15 or p_minutes > 480) then
    raise exception 'Lesson length must be 15 to 480 minutes' using errcode = '22023';
  end if;
  v_id := app_private.place_booking(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at,
    'confirmed', 'staff_created', p_note, true, p_minutes, null);
  perform app_private.notify_coach(p_coach_id, 'booking_confirmed', 'New lesson booked', app_private.booking_label(v_id), v_id);
  perform app_private.notify_student_side(p_student_id, 'booking_confirmed', 'Lesson confirmed', app_private.booking_label(v_id), v_id);
  return v_id;
end;
$$;

create or replace function public.approve_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_problem text;
  v_session uuid;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null or not app_private.can_decide_booking(b.coach_id) then
    raise exception 'You cannot decide this booking' using errcode = '42501';
  end if;
  if b.status <> 'requested' then
    raise exception 'This booking is no longer waiting for approval' using errcode = 'P0001', hint = 'BOOKING_NOT_PENDING';
  end if;

  perform pg_advisory_xact_lock(hashtext('coach:' || b.coach_id::text));

  -- A reschedule request replaces the lesson it came from once approved.
  if b.rescheduled_from_id is not null and exists (
      select 1 from public.bookings o where o.id = b.rescheduled_from_id and o.status in ('requested', 'confirmed')) then
    perform app_private.cancel_booking_row(b.rescheduled_from_id, 'Rescheduled', false);
  end if;

  -- The approver may accept a time outside the published windows, but not one
  -- that is closed, in the past or already taken.
  v_problem := app_private.slot_problem(b.coach_id, b.location_id, b.programme_id, b.starts_at, b.ends_at, true);
  if v_problem is not null then
    raise exception 'That time cannot be booked (%)', v_problem using errcode = 'P0001', hint = v_problem;
  end if;
  v_session := app_private.joinable_session(b.coach_id, b.location_id, b.programme_id, b.starts_at, b.ends_at);
  if v_session is null then
    if exists (select 1 from public.lesson_sessions s
               where s.coach_id = b.coach_id and s.status <> 'cancelled' and s.during && b.during) then
      raise exception 'That time was just taken' using errcode = 'P0001', hint = 'SLOT_TAKEN';
    end if;
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, created_by)
    select b.coach_id, b.location_id, b.programme_id, b.starts_at, b.ends_at, p.max_participants, auth.uid()
    from public.programmes p where p.id = b.programme_id
    returning id into v_session;
  end if;

  update public.bookings
     set session_id = v_session, status = 'confirmed', decided_by = auth.uid(), decided_at = now()
   where id = b.id;
  perform app_private.notify_student_side(b.student_id, 'booking_confirmed', 'Lesson confirmed',
    app_private.booking_label(b.id), b.id);
end;
$$;

create or replace function public.reject_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null or not app_private.can_decide_booking(b.coach_id) then
    raise exception 'You cannot decide this booking' using errcode = '42501';
  end if;
  if b.status <> 'requested' then
    raise exception 'This booking is no longer waiting for approval' using errcode = 'P0001', hint = 'BOOKING_NOT_PENDING';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give the student a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  update public.bookings
     set status = 'rejected', rejection_reason = left(trim(p_reason), 500), decided_by = auth.uid(), decided_at = now()
   where id = b.id;
  perform app_private.notify_student_side(b.student_id, 'booking_rejected', 'Booking request declined',
    app_private.booking_label(b.id) || ' — ' || left(trim(p_reason), 300), b.id);
end;
$$;

-- Cancel. The student side may cancel until the lesson starts; inside the
-- cancellation window it is recorded as a late cancellation (credit policy
-- applies at attendance, Phase 4). Coaches cancel their own lessons; staff
-- with bookings.manage cancel any. Cancellations by the academy are never late.
create or replace function public.cancel_booking(p_booking_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_student_side boolean;
  v_staff boolean;
  v_late boolean := false;
  v_label text;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  v_staff := app_private.has_permission('bookings.manage') or coalesce(b.coach_id = app_private.my_coach_id(), false);
  v_student_side := coalesce(b.student_id = any (app_private.bookable_student_ids()), false);
  if not (v_staff or v_student_side) then
    raise exception 'You cannot cancel this booking' using errcode = '42501';
  end if;
  if b.status not in ('requested', 'confirmed') then
    raise exception 'This booking cannot be cancelled' using errcode = 'P0001', hint = 'BOOKING_CLOSED';
  end if;
  if b.starts_at <= now() then
    raise exception 'This lesson has already started' using errcode = 'P0001', hint = 'BOOKING_CLOSED';
  end if;
  if v_staff and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give the student a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  if not v_staff and b.status = 'confirmed' then
    v_late := b.starts_at < now() + make_interval(hours => app_private.setting_int('booking.cancel_window_hours', 24));
  end if;

  v_label := app_private.booking_label(b.id);
  perform app_private.cancel_booking_row(b.id, nullif(left(trim(coalesce(p_reason, '')), 500), ''), v_late);
  if v_staff then
    perform app_private.notify_student_side(b.student_id, 'booking_cancelled', 'Lesson cancelled',
      v_label || ' — ' || left(trim(p_reason), 300), b.id);
  end if;
  if b.coach_id is distinct from app_private.my_coach_id() then
    perform app_private.notify_coach(b.coach_id, 'booking_cancelled',
      case when v_late then 'Late cancellation' else 'Lesson cancelled' end, v_label, b.id);
  end if;
  return jsonb_build_object('late', v_late);
end;
$$;

-- Move a booking. Student side: until the reschedule window; the new time
-- follows the same rules as a new booking (automatic, or a request that
-- replaces the old lesson only once approved). Staff: confirmed at once.
create or replace function public.reschedule_booking(p_booking_id uuid, p_starts_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_staff boolean;
  v_auto boolean;
  v_id uuid;
  v_minutes integer;
  v_label text;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  v_staff := app_private.has_permission('bookings.manage');
  if not (v_staff or coalesce(b.student_id = any (app_private.bookable_student_ids()), false)) then
    raise exception 'You cannot move this booking' using errcode = '42501';
  end if;
  if b.status not in ('requested', 'confirmed') or b.starts_at <= now() then
    raise exception 'This booking cannot be moved' using errcode = 'P0001', hint = 'BOOKING_CLOSED';
  end if;
  if not v_staff and b.starts_at < now() + make_interval(hours => app_private.setting_int('booking.reschedule_window_hours', 24)) then
    raise exception 'Too late to reschedule' using errcode = 'P0001', hint = 'RESCHEDULE_TOO_LATE';
  end if;
  if exists (select 1 from public.bookings n where n.rescheduled_from_id = b.id and n.status = 'requested') then
    raise exception 'A new time is already waiting for approval' using errcode = 'P0001', hint = 'RESCHEDULE_PENDING';
  end if;

  v_minutes := extract(epoch from (b.ends_at - b.starts_at))::integer / 60;
  v_auto := v_staff or public.booking_mode(b.coach_id, b.location_id, b.programme_id) = 'automatic';

  if v_auto or b.status = 'requested' then
    -- The old booking goes first so the coach's time is free for the new one;
    -- if the new time fails, the whole call rolls back and nothing changes.
    perform app_private.cancel_booking_row(b.id, 'Rescheduled', false);
  end if;
  v_id := app_private.place_booking(b.student_id, b.coach_id, b.location_id, b.programme_id, p_starts_at,
    case when v_auto then 'confirmed' else 'requested' end::public.booking_status,
    case when v_staff then 'staff_created' when v_auto then 'automatic' else 'manual_request' end::public.booking_method,
    b.student_note, v_staff, case when v_staff then v_minutes end,
    case when v_auto or b.status = 'requested' then null else b.id end);
  update public.bookings set rescheduled_from_id = b.id where id = v_id;

  v_label := app_private.booking_label(v_id);
  if v_auto then
    perform app_private.notify_coach(b.coach_id, 'booking_confirmed', 'Lesson moved', v_label, v_id);
    if v_staff then
      perform app_private.notify_student_side(b.student_id, 'booking_confirmed', 'Lesson moved', v_label, v_id);
    end if;
  else
    perform app_private.notify_coach(b.coach_id, 'booking_requested', 'Reschedule request', v_label, v_id);
  end if;
  return jsonb_build_object('booking_id', v_id, 'status', case when v_auto then 'confirmed' else 'requested' end);
end;
$$;

-- -----------------------------------------------------------------------------
-- Audit (bookings and sessions are already audited in 0011)
-- -----------------------------------------------------------------------------
create trigger coach_availability_audit after insert or update or delete on public.coach_availability
  for each row execute function app_private.audit_row();
create trigger coach_time_off_audit after insert or update or delete on public.coach_time_off
  for each row execute function app_private.audit_row();

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function public.set_coach_availability(uuid, uuid, jsonb) from public, anon;
revoke all on function public.booking_mode(uuid, uuid, uuid) from public, anon;
revoke all on function public.get_available_slots(uuid, uuid, uuid, date, date) from public, anon;
revoke all on function public.book_lesson(uuid, uuid, uuid, uuid, timestamptz, text) from public, anon;
revoke all on function public.staff_book(uuid, uuid, uuid, uuid, timestamptz, integer, text) from public, anon;
revoke all on function public.approve_booking(uuid) from public, anon;
revoke all on function public.reject_booking(uuid, text) from public, anon;
revoke all on function public.cancel_booking(uuid, text) from public, anon;
revoke all on function public.reschedule_booking(uuid, timestamptz) from public, anon;
grant execute on function public.set_coach_availability(uuid, uuid, jsonb) to authenticated;
grant execute on function public.booking_mode(uuid, uuid, uuid) to authenticated;
grant execute on function public.get_available_slots(uuid, uuid, uuid, date, date) to authenticated;
grant execute on function public.book_lesson(uuid, uuid, uuid, uuid, timestamptz, text) to authenticated;
grant execute on function public.staff_book(uuid, uuid, uuid, uuid, timestamptz, integer, text) to authenticated;
grant execute on function public.approve_booking(uuid) to authenticated;
grant execute on function public.reject_booking(uuid, text) to authenticated;
grant execute on function public.cancel_booking(uuid, text) to authenticated;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
revoke all on function app_private.bootstrap_super_admin(text) from authenticated;
