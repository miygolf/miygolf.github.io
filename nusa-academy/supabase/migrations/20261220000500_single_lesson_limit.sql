-- =============================================================================
-- One single lesson a month. A student may book only booking.single_lessons_per_month
-- (default 1) pay-per-lesson private lessons in a calendar month; more lessons
-- need a package. Staff bookings are not limited. 0 turns the limit off.
-- With booking.single_over_limit_request on, a further single lesson is not
-- refused: it becomes a request that the coach approves or rejects.
-- =============================================================================
insert into public.system_settings (key, value, description, is_public) values
  ('booking.single_lessons_per_month', '1', 'Single (pay-per-lesson) private lessons a student may book per month; more needs a package (0 = no limit)', true)
on conflict (key) do nothing;
insert into public.system_settings (key, value, description, is_public) values
  ('booking.single_over_limit_request', 'false', 'When a student has used the monthly single-lesson limit, send further single lessons to the coach as a request instead of refusing', true)
on conflict (key) do nothing;

-- True when this single lesson would be over the monthly limit (no package covers it).
create or replace function app_private.single_limit_hit(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_starts_at timestamptz, p_rescheduled_from uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_limit integer := app_private.setting_int('booking.single_lessons_per_month', 1);
begin
  if v_limit <= 0
     or not exists (select 1 from public.programmes g where g.id = p_programme_id and g.max_participants = 1)
     or app_private.pick_package(p_student_id, p_programme_id, p_location_id, p_starts_at, null, p_coach_id) is not null then
    return false;
  end if;
  select l.timezone into v_tz from public.locations l where l.id = p_location_id;
  return (
    select count(*) from public.bookings b
    join public.programmes pg on pg.id = b.programme_id
    where b.student_id = p_student_id and b.package_purchase_id is null and pg.max_participants = 1
      and b.status in ('requested', 'confirmed', 'completed', 'no_show')
      and b.id is distinct from p_rescheduled_from
      and date_trunc('month', b.starts_at at time zone v_tz) = date_trunc('month', p_starts_at at time zone v_tz)) >= v_limit;
end;
$$;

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
  v_bought numeric;
  v_topup numeric := 0;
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

  v_package := app_private.pick_package(p_student_id, p_programme_id, p_location_id, p_starts_at, null, p_coach_id);
  -- One single (pay-per-lesson) private lesson per student per month; more needs a package,
  -- or (if the academy allows) a coach's approval.
  if v_package is null and not p_staff
     and app_private.single_limit_hit(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, p_rescheduled_from)
     and not (p_status = 'requested' and app_private.setting_bool('booking.single_over_limit_request', false)) then
    raise exception 'Only % single lesson(s) a month without a package', app_private.setting_int('booking.single_lessons_per_month', 1)
      using errcode = 'P0001', hint = 'SINGLE_LESSON_LIMIT';
  end if;

  if v_package is null then
    v_price := app_private.lesson_price(p_coach_id, p_programme_id, p_location_id);
  elsif v_prog.max_participants = 1 then
    -- The package was bought for one coach and the student chose another who
    -- charges more: the student pays the difference for this lesson.
    select app_private.lesson_price(t.only_coach, p_programme_id, p_location_id) into v_bought
    from (select (array_agg(x.coach_id))[1] as only_coach, count(*) as n
          from public.package_purchases pu join public.package_coaches x on x.package_id = pu.package_id
          where pu.id = v_package) t
    where t.n = 1;
    if v_bought is not null then
      v_topup := greatest(0, coalesce(app_private.lesson_price(p_coach_id, p_programme_id, p_location_id), 0) - v_bought);
      if v_topup > 0 then
        v_price := v_topup;
      end if;
    end if;
  end if;

  if p_status = 'confirmed' and v_session is null then
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, created_by)
    values (p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, v_prog.max_participants, auth.uid())
    returning id into v_session;
  end if;

  insert into public.bookings (
    session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
    status, method, package_purchase_id, price_myr, coach_top_up_myr, student_note, requested_by,
    decided_by, decided_at, rescheduled_from_id)
  values (
    case when p_status = 'confirmed' then v_session end,
    p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends,
    p_status, p_method, v_package, v_price, v_topup, nullif(trim(coalesce(p_note, '')), ''), auth.uid(),
    case when p_status = 'confirmed' then auth.uid() end,
    case when p_status = 'confirmed' then now() end,
    p_rescheduled_from)
  returning id into v_id;
  return v_id;
end;
$$;
create or replace function public.book_lesson(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_note text default null, p_terms_version_id uuid default null)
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
  if coalesce(p_student_id = any (app_private.bookable_student_ids()), false) and p_terms_version_id is distinct from app_private.current_terms_id() then
    perform app_private.record_terms(p_student_id, p_terms_version_id, 'booking', null, null);  -- raises
  end if;
  v_auto := public.booking_mode(p_coach_id, p_location_id, p_programme_id) = 'automatic';
  -- Over the monthly single-lesson limit: a request for the coach to approve (when the academy allows it).
  if v_auto and app_private.setting_bool('booking.single_over_limit_request', false)
     and app_private.single_limit_hit(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, null) then
    v_auto := false;
  end if;
  v_id := app_private.place_booking(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at,
    case when v_auto then 'confirmed' else 'requested' end::public.booking_status,
    case when v_auto then 'automatic' else 'manual_request' end::public.booking_method,
    p_note, false, null, null);
  perform app_private.record_terms(p_student_id, p_terms_version_id, 'booking', v_id, null);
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
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
