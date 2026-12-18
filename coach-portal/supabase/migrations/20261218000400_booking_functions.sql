-- Phase 2c: availability, bookings and the credit ledger. Every state change is one transaction.

-- =========================================================== credit ledger
-- The ONLY way credit counters change. Locks the package row, applies the deltas
-- (table CHECKs reject negative or over-booked results) and writes the ledger line.
create or replace function app_private.apply_credit(
  p_package uuid, p_booking uuid, p_type public.credit_txn_type,
  p_d_total integer, p_d_reserved integer, p_d_used integer, p_note text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v public.client_packages%rowtype;
begin
  select * into v from public.client_packages where id = p_package for update;
  if not found then raise exception 'package not found' using errcode = 'P0002'; end if;
  update public.client_packages
     set total_credits = total_credits + p_d_total,
         reserved_credits = reserved_credits + p_d_reserved,
         used_credits = used_credits + p_d_used
   where id = p_package
   returning * into v;
  insert into public.credit_transactions
    (client_package_id, client_id, booking_id, type, delta_total, delta_reserved, delta_used, available_after, note, created_by)
  values (p_package, v.client_id, p_booking, p_type, p_d_total, p_d_reserved, p_d_used,
          v.total_credits - v.reserved_credits - v.used_credits, p_note, auth.uid());
end $$;
revoke all on function app_private.apply_credit(uuid, uuid, public.credit_txn_type, integer, integer, integer, text) from public;

-- Package to charge: active, not expired at the end of the lesson, credit available.
-- First-to-expire first; the row is locked so two bookings cannot grab the same last credit.
create or replace function app_private.pick_package(p_client uuid, p_lesson_end timestamptz) returns uuid
language sql security definer set search_path = '' as $$
  select id from public.client_packages
   where client_id = p_client and status = 'active'
     and (expires_at is null or expires_at >= p_lesson_end)
     and total_credits - reserved_credits - used_credits > 0
   order by expires_at nulls last, purchased_at
   limit 1 for update
$$;
revoke all on function app_private.pick_package(uuid, timestamptz) from public;

-- Reserve one credit for a booking. Idempotent: a second call does nothing.
create or replace function app_private.reserve_for_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype; v_pkg uuid;
begin
  select * into b from public.bookings where id = p_booking for update;
  if exists (select 1 from public.credit_transactions where booking_id = p_booking and type = 'reserve') then return; end if;
  v_pkg := b.client_package_id;
  if v_pkg is null then v_pkg := app_private.pick_package(b.client_id, b.ends_at); end if;
  if v_pkg is null then raise exception 'no_credit: this client has no available package credit' using errcode = 'P0001'; end if;
  perform app_private.apply_credit(v_pkg, p_booking, 'reserve', 0, 1, 0, 'Reserved for booking');
  update public.bookings set client_package_id = v_pkg where id = p_booking;
end $$;
revoke all on function app_private.reserve_for_booking(uuid) from public;

-- Give a reserved credit back (release) or spend it (consume). Both are final and mutually exclusive.
create or replace function app_private.settle_reservation(p_booking uuid, p_outcome public.credit_txn_type, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype;
begin
  if p_outcome not in ('release', 'consume') then raise exception 'invalid settle outcome'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if b.client_package_id is null then return; end if;
  if not exists (select 1 from public.credit_transactions where booking_id = p_booking and type = 'reserve') then return; end if;
  if exists (select 1 from public.credit_transactions where booking_id = p_booking and type in ('release', 'consume')) then return; end if;
  if p_outcome = 'release' then
    perform app_private.apply_credit(b.client_package_id, p_booking, 'release', 0, -1, 0, p_note);
  else
    perform app_private.apply_credit(b.client_package_id, p_booking, 'consume', 0, -1, 1, p_note);
  end if;
end $$;
revoke all on function app_private.settle_reservation(uuid, public.credit_txn_type, text) from public;

-- =========================================================== availability
-- Every bookable start time in a local-date range, for one location and lesson length.
-- This is the single definition of "bookable"; create_booking re-checks against it.
create or replace function app_private.generate_slots(p_location uuid, p_lesson_type uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, booking_mode public.booking_mode)
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.coach_settings%rowtype;
  lt public.lesson_types%rowtype;
  d date; r record;
  v_start timestamptz; v_win_end timestamptz; v_dur interval; v_step interval;
begin
  select * into s from public.coach_settings;
  select * into lt from public.lesson_types where id = p_lesson_type and active;
  if not found then return; end if;
  if not exists (select 1 from public.locations where id = p_location and active) then return; end if;
  v_dur := make_interval(mins => lt.duration_minutes);
  v_step := make_interval(mins => lt.duration_minutes + s.buffer_minutes);

  -- weekly rules + one-off extra openings, each walked in lesson+buffer steps
  for d in select g::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g loop
    for r in
      select ar.start_time as t0, ar.end_time as t1, ar.booking_mode as mode
        from public.availability_rules ar
       where ar.active and ar.location_id = p_location and ar.weekday = extract(dow from d)::int
         and (ar.effective_from is null or d >= ar.effective_from)
         and (ar.effective_until is null or d <= ar.effective_until)
    loop
      v_start := (d + r.t0) at time zone s.timezone;
      v_win_end := (d + r.t1) at time zone s.timezone;
      while v_start + v_dur <= v_win_end loop
        starts_at := v_start; ends_at := v_start + v_dur; booking_mode := r.mode;
        return next;
        v_start := v_start + v_step;
      end loop;
    end loop;
  end loop;

  for r in
    select ae.starts_at as t0, ae.ends_at as t1, ae.booking_mode as mode
      from public.availability_exceptions ae
     where ae.kind = 'extra' and (ae.location_id = p_location)
       and ae.ends_at > (p_from::timestamp at time zone s.timezone)
       and ae.starts_at < ((p_to + 1)::timestamp at time zone s.timezone)
  loop
    v_start := r.t0;
    while v_start + v_dur <= r.t1 loop
      if v_start >= (p_from::timestamp at time zone s.timezone) and v_start < ((p_to + 1)::timestamp at time zone s.timezone) then
        starts_at := v_start; ends_at := v_start + v_dur; booking_mode := r.mode;
        return next;
      end if;
      v_start := v_start + v_step;
    end loop;
  end loop;
end $$;
revoke all on function app_private.generate_slots(uuid, uuid, date, date) from public;

-- Is a candidate slot actually free (not blocked, not overlapping a held booking incl. buffer)?
create or replace function app_private.slot_is_free(p_location uuid, p_start timestamptz, p_end timestamptz, p_buffer integer, p_ignore_booking uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.availability_exceptions ae
     where ae.kind = 'blocked' and (ae.location_id is null or ae.location_id = p_location)
       and tstzrange(ae.starts_at, ae.ends_at) && tstzrange(p_start, p_end)
  ) and not exists (
    select 1 from public.bookings b
     where b.status in ('confirmed', 'completed', 'no_show')
       and b.id is distinct from p_ignore_booking
       and b.blocked_range && tstzrange(p_start, p_end + make_interval(mins => p_buffer), '[)')
  )
$$;
revoke all on function app_private.slot_is_free(uuid, timestamptz, timestamptz, integer, uuid) from public;

create or replace function public.get_available_slots(p_location uuid, p_lesson_type uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, booking_mode public.booking_mode)
language plpgsql stable security definer set search_path = '' as $$
declare s public.coach_settings%rowtype;
begin
  if not (app_private.is_coach() or app_private.is_active_client()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then raise exception 'date range must be 0-62 days' using errcode = '22023'; end if;
  select * into s from public.coach_settings;
  return query
    select distinct on (g.starts_at) g.starts_at, g.ends_at, g.booking_mode
      from app_private.generate_slots(p_location, p_lesson_type, p_from, p_to) g
     where app_private.slot_is_free(p_location, g.starts_at, g.ends_at, s.buffer_minutes)
       and (app_private.is_coach() or g.starts_at >= now() + make_interval(hours => s.min_advance_hours))
     order by g.starts_at, g.booking_mode;
end $$;
revoke all on function public.get_available_slots(uuid, uuid, date, date) from public, anon;
grant execute on function public.get_available_slots(uuid, uuid, date, date) to authenticated;

-- =========================================================== helpers
create or replace function app_private.fmt_time(p_ts timestamptz) returns text
language sql stable set search_path = '' as $$
  select to_char(p_ts at time zone (select timezone from public.coach_settings), 'Dy DD Mon YYYY, HH12:MI AM')
$$;

-- =========================================================== create
-- Clients book for themselves (instant or request, depending on the slot's mode).
-- The coach can book for any client; those bookings are confirmed immediately and may fall
-- outside the published availability (but can never overlap another held booking).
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
    when exclusion_violation then raise exception 'slot_unavailable: that time was just taken' using errcode = 'P0001';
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

-- =========================================================== confirm / reject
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
  exception when exclusion_violation then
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

create or replace function public.reject_booking(p_booking uuid, p_reason text default null)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status = 'rejected' then return b; end if;
  if b.status <> 'pending' then raise exception 'not allowed: only pending bookings can be rejected' using errcode = '22023'; end if;
  update public.bookings set status = 'rejected', decision_reason = nullif(btrim(p_reason), '') where id = p_booking returning * into b;
  perform app_private.log_activity('booking.rejected', 'booking', b.id, '{}'::jsonb);
  perform app_private.notify(b.client_id, 'booking_rejected', 'Booking not accepted',
    coalesce(nullif(btrim(p_reason), ''), 'Your coach could not accept this request.'), 'booking', b.id);
  return b;
end $$;
revoke all on function public.reject_booking(uuid, text) from public, anon;
grant execute on function public.reject_booking(uuid, text) to authenticated;

-- =========================================================== cancel
-- Coach: cancels any pending/confirmed booking. A reserved credit is released, unless the coach
-- chooses to forfeit it (late cancellation by the client, per cancellation_notice_hours).
-- Client: may only withdraw their OWN pending request; for a confirmed lesson they use request_booking_change.
create or replace function public.cancel_booking(p_booking uuid, p_reason text default null, p_forfeit_credit boolean default false)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype; v_coach boolean := app_private.is_coach();
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if not v_coach then
    if not (app_private.is_active_client() and b.client_id = auth.uid() and (b.status = 'pending' or b.status = 'cancelled')) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;
  if b.status = 'cancelled' then return b; end if;           -- idempotent
  if b.status not in ('pending', 'confirmed') then raise exception 'not allowed: a % booking cannot be cancelled', b.status using errcode = '22023'; end if;

  perform app_private.settle_reservation(p_booking,
    case when v_coach and p_forfeit_credit then 'consume' else 'release' end::public.credit_txn_type,
    case when v_coach and p_forfeit_credit then 'Late cancellation: credit forfeited' else 'Cancelled: credit released' end);

  update public.bookings
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), decision_reason = nullif(btrim(p_reason), ''),
         change_request = null, change_request_note = null, change_requested_start = null, change_requested_at = null
   where id = p_booking returning * into b;

  perform app_private.log_activity('booking.cancelled', 'booking', b.id, jsonb_build_object('forfeit', v_coach and p_forfeit_credit));
  if v_coach then
    perform app_private.notify(b.client_id, 'booking_cancelled', 'Lesson cancelled', 'Your lesson on ' || app_private.fmt_time(b.starts_at) || ' was cancelled.', 'booking', b.id);
  else
    perform app_private.notify(app_private.coach_id(), 'booking_cancelled', 'Request withdrawn', 'A client withdrew their request for ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  end if;
  return b;
end $$;
revoke all on function public.cancel_booking(uuid, text, boolean) from public, anon;
grant execute on function public.cancel_booking(uuid, text, boolean) to authenticated;

-- =========================================================== client change requests
create or replace function public.request_booking_change(p_booking uuid, p_kind public.change_request_kind, p_note text default null, p_requested_start timestamptz default null)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype;
begin
  if not app_private.is_active_client() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.bookings where id = p_booking and client_id = auth.uid() for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status <> 'confirmed' then raise exception 'not allowed: only confirmed lessons can be changed' using errcode = '22023'; end if;
  if b.starts_at <= now() then raise exception 'not allowed: this lesson has already started' using errcode = '22023'; end if;
  if p_kind = 'reschedule' and (p_requested_start is null or p_requested_start <= now()) then
    raise exception 'invalid_request: choose a future time to move to' using errcode = '22023';
  end if;
  update public.bookings
     set change_request = p_kind, change_request_note = nullif(btrim(p_note), ''),
         change_requested_start = case when p_kind = 'reschedule' then p_requested_start end, change_requested_at = now()
   where id = p_booking returning * into b;
  perform app_private.log_activity('booking.change_requested', 'booking', b.id, jsonb_build_object('kind', p_kind));
  perform app_private.notify(app_private.coach_id(), 'booking_change_request',
    case p_kind when 'cancel' then 'Cancellation requested' else 'Reschedule requested' end,
    'A client asked to change the lesson on ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  return b;
end $$;
revoke all on function public.request_booking_change(uuid, public.change_request_kind, text, timestamptz) from public, anon;
grant execute on function public.request_booking_change(uuid, public.change_request_kind, text, timestamptz) to authenticated;

create or replace function public.decline_booking_change(p_booking uuid, p_note text default null)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.change_request is null then return b; end if;
  update public.bookings set change_request = null, change_request_note = null, change_requested_start = null, change_requested_at = null
   where id = p_booking returning * into b;
  perform app_private.log_activity('booking.change_declined', 'booking', b.id, '{}'::jsonb);
  perform app_private.notify(b.client_id, 'booking_change_declined', 'Change request declined',
    coalesce(nullif(btrim(p_note), ''), 'Your lesson stays as booked.'), 'booking', b.id);
  return b;
end $$;
revoke all on function public.decline_booking_change(uuid, text) from public, anon;
grant execute on function public.decline_booking_change(uuid, text) to authenticated;

-- =========================================================== reschedule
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
  exception when exclusion_violation then
    raise exception 'slot_unavailable: that time is already taken' using errcode = 'P0001';
  end;
  perform app_private.log_activity('booking.rescheduled', 'booking', b.id, jsonb_build_object('from', v_old, 'to', p_new_start));
  perform app_private.notify(b.client_id, 'booking_rescheduled', 'Lesson moved', 'Your lesson moved to ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  return b;
end $$;
revoke all on function public.reschedule_booking(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_booking(uuid, timestamptz) to authenticated;

-- =========================================================== complete
-- 'completed' or 'no_show': either way the reserved credit is consumed exactly once.
-- Completing also creates the (unpublished) lesson report draft.
create or replace function public.complete_booking(p_booking uuid, p_outcome public.booking_status default 'completed')
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_outcome not in ('completed', 'no_show') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status = p_outcome then return b; end if;             -- idempotent
  if b.status <> 'confirmed' then raise exception 'not allowed: only confirmed bookings can be completed' using errcode = '22023'; end if;
  if b.starts_at > now() then raise exception 'not allowed: the lesson has not started yet' using errcode = '22023'; end if;

  if b.payment_mode = 'package' then
    perform app_private.settle_reservation(p_booking, 'consume',
      case p_outcome when 'completed' then 'Lesson completed' else 'No-show: credit consumed' end);
  end if;
  update public.bookings set status = p_outcome, completed_at = now(),
         change_request = null, change_request_note = null, change_requested_start = null, change_requested_at = null
   where id = p_booking returning * into b;

  if p_outcome = 'completed' then
    insert into public.lessons (client_id, booking_id, lesson_at, location_id, duration_minutes, created_by)
    values (b.client_id, b.id, b.starts_at, b.location_id, b.duration_minutes, auth.uid())
    on conflict (booking_id) do nothing;
  end if;
  perform app_private.log_activity('booking.' || p_outcome::text, 'booking', b.id, '{}'::jsonb);
  perform app_private.notify(b.client_id, 'booking_' || p_outcome::text,
    case p_outcome when 'completed' then 'Lesson completed' else 'Missed lesson' end,
    'Lesson on ' || app_private.fmt_time(b.starts_at) || '.', 'booking', b.id);
  return b;
end $$;
revoke all on function public.complete_booking(uuid, public.booking_status) from public, anon;
grant execute on function public.complete_booking(uuid, public.booking_status) to authenticated;
