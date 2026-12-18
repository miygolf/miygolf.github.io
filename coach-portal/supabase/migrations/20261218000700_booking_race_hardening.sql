-- Phase 4 hardening: when many people fight for the same slot at the same moment, PostgreSQL can
-- resolve the contention on the no-overlap constraint by aborting one transaction with a deadlock
-- (40P01) or serialization failure (40001). Nothing is ever double-booked either way, but the loser
-- used to see a raw database error. They now get the same "that time was just taken" answer.
-- (Same function bodies as 20261218000400, with only that exception clause widened.)

create or replace function public.create_booking(
  p_client uuid, p_lesson_type uuid, p_location uuid, p_starts_at timestamptz,
  p_payment_mode public.lesson_payment_mode default 'pay_per_lesson', p_notes text default null
) returns public.bookings language plpgsql security definer set search_path = '' as $$
declare
  v_is_coach boolean := app_private.is_coach();
  v_client uuid;
  s public.coach_settings%rowtype;
  lt public.lesson_types%rowtype;
  v_ends timestamptz; v_mode public.booking_mode; v_status public.booking_status;
  b public.bookings%rowtype;
begin
  if v_is_coach then
    v_client := p_client;
    if v_client is null or not exists (select 1 from public.profiles where id = v_client and role = 'client' and status = 'active') then
      raise exception 'invalid_client: choose an active client' using errcode = '22023';
    end if;
  elsif app_private.is_active_client() then
    v_client := auth.uid(); -- a client can only ever book for themselves
  else
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into s from public.coach_settings;
  select * into lt from public.lesson_types where id = p_lesson_type and active;
  if not found then raise exception 'invalid_lesson_type' using errcode = '22023'; end if;
  if not exists (select 1 from public.locations where id = p_location and active) then
    raise exception 'invalid_location' using errcode = '22023';
  end if;
  v_ends := p_starts_at + make_interval(mins => lt.duration_minutes);

  if v_is_coach then
    v_mode := 'instant';
  else
    if p_starts_at < now() + make_interval(hours => s.min_advance_hours) then
      raise exception 'too_soon: bookings need at least % hours notice', s.min_advance_hours using errcode = 'P0001';
    end if;
    -- The requested time must be exactly one of the slots we offer (re-checked now, at submission).
    select g.booking_mode into v_mode
      from app_private.generate_slots(p_location, p_lesson_type,
             (p_starts_at at time zone s.timezone)::date, (p_starts_at at time zone s.timezone)::date) g
     where g.starts_at = p_starts_at
     order by g.booking_mode limit 1;
    if v_mode is null then raise exception 'slot_unavailable: that time is not available' using errcode = 'P0001'; end if;
    if (select count(*) from public.bookings where client_id = v_client and status = 'pending') >= 5 then
      raise exception 'too_many_pending: please wait for your coach to answer your open requests' using errcode = 'P0001';
    end if;
  end if;

  if not app_private.slot_is_free(p_location, p_starts_at, v_ends, s.buffer_minutes) and not v_is_coach then
    raise exception 'slot_unavailable: that time was just taken' using errcode = 'P0001';
  end if;

  v_status := case when v_mode = 'instant' then 'confirmed' else 'pending' end;
  begin
    insert into public.bookings (client_id, lesson_type_id, location_id, starts_at, ends_at, duration_minutes, buffer_minutes,
                                 status, booking_mode, payment_mode, client_notes, confirmed_at, created_by)
    values (v_client, p_lesson_type, p_location, p_starts_at, v_ends, lt.duration_minutes, s.buffer_minutes,
            v_status, v_mode, p_payment_mode, nullif(btrim(p_notes), ''),
            case when v_status = 'confirmed' then now() end, auth.uid())
    returning * into b;
  exception
    when exclusion_violation or deadlock_detected or serialization_failure then
      raise exception 'slot_unavailable: that time was just taken' using errcode = 'P0001';
    when unique_violation then raise exception 'duplicate_booking: you already have a booking at that time' using errcode = 'P0001';
  end;

  if b.status = 'confirmed' and b.payment_mode = 'package' then
    perform app_private.reserve_for_booking(b.id);
    select * into b from public.bookings where id = b.id;
  end if;

  perform app_private.log_activity('booking.created', 'booking', b.id,
    jsonb_build_object('status', b.status, 'mode', b.booking_mode, 'by_coach', v_is_coach));
  if v_is_coach then
    perform app_private.notify(v_client, 'booking_confirmed', 'Lesson booked', 'Your lesson is booked for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  elsif b.status = 'confirmed' then
    perform app_private.notify(v_client, 'booking_confirmed', 'Lesson confirmed', 'Your lesson is confirmed for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
    perform app_private.notify(app_private.coach_id(), 'booking_new', 'New booking', 'A lesson was booked for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  else
    perform app_private.notify(app_private.coach_id(), 'booking_request', 'Booking request', 'A lesson was requested for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  end if;
  return b;
end $$;
revoke all on function public.create_booking(uuid, uuid, uuid, timestamptz, public.lesson_payment_mode, text) from public, anon;
grant execute on function public.create_booking(uuid, uuid, uuid, timestamptz, public.lesson_payment_mode, text) to authenticated;

create or replace function public.confirm_booking(p_booking uuid, p_payment_mode public.lesson_payment_mode default null)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype; r record;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status = 'confirmed' then return b; end if;           -- idempotent
  if b.status <> 'pending' then raise exception 'not allowed: a % booking cannot be confirmed', b.status using errcode = '22023'; end if;

  begin
    update public.bookings
       set status = 'confirmed', confirmed_at = now(), payment_mode = coalesce(p_payment_mode, payment_mode)
     where id = p_booking returning * into b;
  exception when exclusion_violation or deadlock_detected or serialization_failure then
    raise exception 'slot_unavailable: another lesson already holds that time' using errcode = 'P0001';
  end;
  if b.payment_mode = 'package' then
    perform app_private.reserve_for_booking(b.id);
  end if;

  -- Other pending requests for the same time can no longer be honoured: reject them and tell those clients.
  for r in
    select id, client_id from public.bookings
     where status = 'pending' and id <> b.id and blocked_range && b.blocked_range
       for update
  loop
    update public.bookings set status = 'rejected', decision_reason = 'That time is no longer available.' where id = r.id;
    perform app_private.notify(r.client_id, 'booking_rejected', 'Booking not available', 'That time is no longer available. Please choose another slot.', 'booking', r.id);
    perform app_private.log_activity('booking.auto_rejected', 'booking', r.id, jsonb_build_object('because_of', b.id));
  end loop;

  perform app_private.log_activity('booking.confirmed', 'booking', b.id, '{}'::jsonb);
  perform app_private.notify(b.client_id, 'booking_confirmed', 'Lesson confirmed', 'Your lesson is confirmed for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  select * into b from public.bookings where id = p_booking;
  return b;
end $$;
revoke all on function public.confirm_booking(uuid, public.lesson_payment_mode) from public, anon;
grant execute on function public.confirm_booking(uuid, public.lesson_payment_mode) to authenticated;

create or replace function public.reschedule_booking(p_booking uuid, p_new_start timestamptz)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype; v_old timestamptz; v_new_end timestamptz; v_exp timestamptz;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'not allowed: a % booking cannot be rescheduled', b.status using errcode = '22023'; end if;
  if p_new_start <= now() then raise exception 'invalid_time: choose a future time' using errcode = '22023'; end if;
  v_old := b.starts_at;
  v_new_end := p_new_start + make_interval(mins => b.duration_minutes);

  if b.client_package_id is not null and exists (select 1 from public.credit_transactions where booking_id = b.id and type = 'reserve') then
    select expires_at into v_exp from public.client_packages where id = b.client_package_id;
    if v_exp is not null and v_exp < v_new_end then
      raise exception 'package_expires: the package expires before the new time' using errcode = 'P0001';
    end if;
  end if;

  begin
    update public.bookings
       set starts_at = p_new_start, ends_at = v_new_end,
           change_request = null, change_request_note = null, change_requested_start = null, change_requested_at = null
     where id = p_booking returning * into b;
  exception when exclusion_violation or deadlock_detected or serialization_failure then
    raise exception 'slot_unavailable: that time is already taken' using errcode = 'P0001';
  end;
  perform app_private.log_activity('booking.rescheduled', 'booking', b.id, jsonb_build_object('from', v_old, 'to', p_new_start));
  perform app_private.notify(b.client_id, 'booking_rescheduled', 'Lesson moved', 'Your lesson moved to ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  return b;
end $$;
revoke all on function public.reschedule_booking(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;
