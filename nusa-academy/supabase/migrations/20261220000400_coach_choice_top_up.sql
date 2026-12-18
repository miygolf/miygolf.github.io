-- =============================================================================
-- Choosing a coach.
--   * A package works with every coach for private lessons. A package bought for
--     ONE coach (the only coach ticked on it) is still used when the student
--     picks another coach; if that coach charges more, the student pays the
--     difference for that lesson (bookings.coach_top_up_myr, paid like a
--     pay-per-lesson amount). A cheaper coach gives no refund. Packages ticked
--     for several coaches, or none, never add a top-up.
--   * The package for the booked coach is used first when a student has several.
--   * Group lessons (more than one golfer: adult, junior, corporate) always use
--     the academy price; coach prices apply to private (1-to-1) lessons only.
-- =============================================================================
alter table public.bookings add column coach_top_up_myr numeric(10, 2) not null default 0 check (coach_top_up_myr >= 0);

create or replace function app_private.lesson_price(p_coach_id uuid, p_programme_id uuid, p_location_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select cp.price_myr from public.coach_prices cp join public.programmes g on g.id = cp.programme_id
      where cp.coach_id = p_coach_id and cp.programme_id = p_programme_id and g.max_participants = 1),
    (select pl.price_myr from public.programme_locations pl where pl.programme_id = p_programme_id and pl.location_id = p_location_id),
    (select p.base_price_myr from public.programmes p where p.id = p_programme_id));
$$;
create or replace function app_private.pick_package(
  p_student_id uuid, p_programme_id uuid, p_location_id uuid, p_starts_at timestamptz, p_ignore_booking uuid,
  p_coach_id uuid default null)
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
  order by case when exists (select 1 from public.package_coaches x where x.package_id = pp.package_id and x.coach_id = p_coach_id) then 0
                when not exists (select 1 from public.package_coaches x where x.package_id = pp.package_id) then 1
                else 2 end,
           pp.expires_at nulls last, pp.created_at
  limit 1;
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
create or replace function app_private.charge_booking(p_booking_id uuid, p_reason text, p_bill boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_pkg uuid;
  pp public.package_purchases%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id;
  if b.package_purchase_id is not null then
    select * into pp from public.package_purchases where id = b.package_purchase_id for update;
    if app_private.purchase_balance(pp.id) > 0
       and (pp.status = 'active' or (pp.status in ('expired', 'exhausted') and b.starts_at < pp.expires_at)) then
      v_pkg := pp.id;
    end if;
  end if;
  if v_pkg is null then
    v_pkg := app_private.pick_package(b.student_id, b.programme_id, b.location_id, b.starts_at, b.id, b.coach_id);
  end if;
  if v_pkg is null then
    if p_bill and b.price_myr is null then
      update public.bookings
         set package_purchase_id = null,
             price_myr = coalesce(app_private.lesson_price(b.coach_id, b.programme_id, b.location_id), 0)
       where id = b.id;
    end if;
    return null;
  end if;
  if v_pkg is distinct from b.package_purchase_id then
    update public.bookings set package_purchase_id = v_pkg, price_myr = nullif(coach_top_up_myr, 0) where id = b.id;
  end if;
  insert into public.credit_ledger (package_purchase_id, booking_id, entry_type, credits, reason, performed_by)
  values (v_pkg, b.id, 'lesson_deduction', -1, p_reason, auth.uid());
  return v_pkg;
end;
$$;
create or replace function public.submit_payment(
  p_purchase_id uuid, p_booking_id uuid, p_method_id uuid, p_amount numeric,
  p_reference text default null, p_receipt_path text default null, p_paid_on date default null,
  p_note text default null, p_verify_now boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid;
  v_staff boolean;
  v_method public.payment_methods%rowtype;
  v_due numeric;
  v_status public.purchase_status;
  b public.bookings%rowtype;
  v_id uuid;
begin
  if (p_purchase_id is null) = (p_booking_id is null) then
    raise exception 'Choose what this payment is for' using errcode = 'P0001', hint = 'PAYMENT_TARGET';
  end if;
  if p_purchase_id is not null then
    select student_id, status into v_student, v_status from public.package_purchases where id = p_purchase_id;
  else
    select * into b from public.bookings where id = p_booking_id;
    v_student := b.student_id;
  end if;
  v_staff := app_private.has_permission('payments.manage');
  if v_student is null or not (v_staff or coalesce(v_student = any (app_private.my_student_ids()), false)) then
    raise exception 'You cannot pay for this' using errcode = '42501';
  end if;
  if p_verify_now and not (v_staff and app_private.has_permission('payments.verify')) then
    raise exception 'You cannot verify payments' using errcode = '42501';
  end if;

  if p_purchase_id is not null then
    if v_status not in ('pending_payment', 'active', 'exhausted') then
      raise exception 'This purchase is closed' using errcode = 'P0001', hint = 'PURCHASE_CLOSED';
    end if;
    v_due := app_private.purchase_due(p_purchase_id, true);
  else
    if (b.package_purchase_id is not null and b.coach_top_up_myr = 0) or b.price_myr is null
       or not (b.status in ('confirmed', 'completed', 'no_show')
               or (b.status = 'cancelled' and b.late_fee_percent is not null and b.late_fee_waived_reason is null)) then
      raise exception 'This lesson has nothing to pay' using errcode = 'P0001', hint = 'PAYMENT_TARGET';
    end if;
    v_due := app_private.booking_due(p_booking_id, true);
  end if;

  select * into v_method from public.payment_methods where id = p_method_id;
  if v_method.id is null or not v_method.is_active or v_method.is_online then
    raise exception 'This payment method cannot be used here' using errcode = 'P0001', hint = 'METHOD_UNAVAILABLE';
  end if;
  if v_method.requires_reference and char_length(trim(coalesce(p_reference, ''))) < 3 then
    raise exception 'Enter the transfer reference' using errcode = 'P0001', hint = 'REFERENCE_REQUIRED';
  end if;
  if v_method.requires_receipt and p_receipt_path is null and not v_staff then
    raise exception 'Upload the receipt' using errcode = 'P0001', hint = 'RECEIPT_REQUIRED';
  end if;
  if p_receipt_path is not null and p_receipt_path !~ ('^' || v_student::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|pdf)$') then
    raise exception 'Receipt file is not valid' using errcode = 'P0001', hint = 'RECEIPT_INVALID';
  end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception 'Enter the amount paid' using errcode = '22023';
  end if;
  if v_due <= 0 then
    raise exception 'Nothing is left to pay' using errcode = 'P0001', hint = 'NOTHING_TO_PAY';
  end if;
  if p_amount > v_due then
    raise exception 'The amount is more than what is left to pay' using errcode = 'P0001', hint = 'PAYMENT_EXCEEDS_BALANCE';
  end if;
  if p_paid_on is not null and (p_paid_on > (now() at time zone 'Asia/Kuala_Lumpur')::date or p_paid_on < (now() at time zone 'Asia/Kuala_Lumpur')::date - 365) then
    raise exception 'Payment date is not valid' using errcode = 'P0001', hint = 'PAYMENT_DATE';
  end if;
  if char_length(coalesce(p_reference, '')) > 120 or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Text is too long' using errcode = '22001';
  end if;

  insert into public.payments (student_id, package_purchase_id, booking_id, method_id, amount_myr, reference,
                               receipt_path, paid_at, submitted_by, notes)
  values (v_student, p_purchase_id, p_booking_id, p_method_id, p_amount, nullif(trim(coalesce(p_reference, '')), ''),
          p_receipt_path, case when p_paid_on is not null then (p_paid_on + time '12:00') at time zone 'Asia/Kuala_Lumpur' end,
          auth.uid(), nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  if p_verify_now then
    perform app_private.verify_payment_row(v_id);
  end if;
  return v_id;
end;
$$;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
