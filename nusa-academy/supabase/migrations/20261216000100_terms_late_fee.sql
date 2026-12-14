-- =============================================================================
-- Terms & conditions and the late-cancellation fee.
--   * terms_versions: the academy's T&C, one row per published version
--     (readable by every signed-in person; signed-out visitors read nothing).
--   * terms_acceptances: every tick of "I agree" when a student or guardian
--     books a lesson or buys a package, with the fee rules shown at the time.
--   * book_lesson / purchase_package refuse a student-side call without the
--     current version (staff booking on someone's behalf is not asked).
--   * A late cancellation of a single (pay-per-lesson) lesson charges
--     booking.late_cancel_fee_percent of its price (50 by default), payable
--     like any lesson; staff with payments.manage can waive it with a reason.
-- =============================================================================

insert into public.system_settings (key, value, description, is_public) values
  ('booking.late_cancel_fee_percent', '50',
   'Share of a single (pay-per-lesson) lesson price charged for a late cancellation. 0 turns the fee off.', true)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 1. Terms versions
-- -----------------------------------------------------------------------------
create table public.terms_versions (
  id           uuid primary key default gen_random_uuid(),
  version      integer not null unique check (version > 0),
  body         text not null check (char_length(body) between 50 and 30000),
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles (id) on delete set null
);
create index terms_versions_published_by_idx on public.terms_versions (published_by);
alter table public.terms_versions enable row level security;
create policy terms_versions_read on public.terms_versions for select to authenticated using (true);
grant select on public.terms_versions to authenticated;

create or replace function app_private.current_terms_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.terms_versions order by version desc limit 1;
$$;

-- Placeholders in braces are filled from the settings when the terms are shown:
-- {academy} {cancel_window_hours} {reschedule_window_hours} {late_fee_percent}
-- {package_late_cancel} {package_no_show}
insert into public.terms_versions (version, body) values (1, $terms$
These terms apply to every lesson you book and every package you buy with {academy}. A parent or guardian accepts them on behalf of a junior golfer.

## Booking a lesson
- A lesson is booked when the app shows it as Confirmed. A request that needs the coach's approval is not booked until it is approved.
- Please arrive 10 minutes before your lesson. A lesson that starts late because you arrived late still ends at the booked time.
- Tell your coach before the lesson about any injury or medical condition.

## Cancelling and changing a lesson
- You can cancel or move a lesson in the app free of charge up to {cancel_window_hours} hours before it starts. Moving a lesson is possible up to {reschedule_window_hours} hours before it starts.
- Late cancellation (less than {cancel_window_hours} hours before the lesson): for a single lesson (pay per lesson), {late_fee_percent}% of the lesson price is charged; for a lesson from a package, {package_late_cancel}
- Not turning up without cancelling (no-show): a single lesson is charged in full; for a package lesson, {package_no_show}
- If the academy or the coach cancels a lesson (for example bad weather, lightning or illness), nothing is charged and we will help you find a new time.

## Packages
- A package starts once the academy has verified your payment.
- Lesson credits can be used until the last day shown on the package. Credits not used by then expire.
- Packages are personal to the student and cannot be transferred. Refunds are at the academy's discretion.

## Payments
- Prices are in Malaysian Ringgit (MYR).
- Bank transfer and DuitNow payments count once the academy has checked them. You get a receipt in the app.
- Fees for late cancellations are shown under Packages & payments in the app and are paid the same way as a lesson.

## Photos and videos
- Swing videos are only recorded with your consent (a guardian's consent for juniors) and are kept private to you, your coach and the academy.

## Changes to these terms
- The academy may update these terms. The version you accepted when you booked a lesson or bought a package applies to that lesson or package.
$terms$);

-- Staff with settings.manage publish a new version (the old ones stay, because
-- earlier acceptances point at them).
create or replace function public.publish_terms(p_body text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v_version integer;
begin
  if not app_private.has_permission('settings.manage') then
    raise exception 'You cannot change the terms and conditions' using errcode = '42501';
  end if;
  if char_length(v_body) < 50 or char_length(v_body) > 30000 then
    raise exception 'The terms must be between 50 and 30,000 characters' using errcode = 'P0001', hint = 'TERMS_LENGTH';
  end if;
  if v_body = (select body from public.terms_versions order by version desc limit 1) then
    raise exception 'Nothing has changed' using errcode = 'P0001', hint = 'TERMS_UNCHANGED';
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.terms_versions;
  insert into public.terms_versions (version, body, published_by) values (v_version, v_body, auth.uid());
  return v_version;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Acceptances (written only by the booking and package functions)
-- -----------------------------------------------------------------------------
create table public.terms_acceptances (
  id                      uuid primary key default gen_random_uuid(),
  terms_version_id        uuid not null references public.terms_versions (id) on delete restrict,
  student_id              uuid not null references public.students (id) on delete cascade,
  accepted_by             uuid references public.profiles (id) on delete set null,
  context                 text not null check (context in ('booking', 'package')),
  booking_id              uuid references public.bookings (id) on delete cascade,
  package_purchase_id     uuid references public.package_purchases (id) on delete cascade,
  late_fee_percent        smallint not null check (late_fee_percent between 0 and 100),
  cancel_window_hours     smallint not null check (cancel_window_hours >= 0),
  accepted_at             timestamptz not null default now(),
  check ((context = 'booking') = (booking_id is not null)),
  check ((context = 'package') = (package_purchase_id is not null))
);
create index terms_acceptances_student_idx on public.terms_acceptances (student_id, accepted_at desc);
create index terms_acceptances_booking_idx on public.terms_acceptances (booking_id);
create index terms_acceptances_purchase_idx on public.terms_acceptances (package_purchase_id);
create index terms_acceptances_version_idx on public.terms_acceptances (terms_version_id);
create index terms_acceptances_by_idx on public.terms_acceptances (accepted_by);
alter table public.terms_acceptances enable row level security;
create policy terms_acceptances_read on public.terms_acceptances for select to authenticated
  using (
    student_id = any (app_private.my_student_ids())
    or app_private.has_permission('bookings.view_all')
    or app_private.has_permission('packages.view')
  );
grant select on public.terms_acceptances to authenticated;

-- Checks the tick and records it. Staff acting for a student who is not their
-- own (bookings.manage / packages.manage) are not asked.
create or replace function app_private.record_terms(
  p_student_id uuid, p_terms_version_id uuid, p_context text, p_booking_id uuid, p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current uuid := app_private.current_terms_id();
begin
  if not coalesce(p_student_id = any (app_private.bookable_student_ids()), false) then
    return;
  end if;
  if p_terms_version_id is null then
    raise exception 'Tick the box to accept the terms and conditions' using errcode = 'P0001', hint = 'TERMS_REQUIRED';
  end if;
  if p_terms_version_id is distinct from v_current then
    raise exception 'The terms and conditions have been updated' using errcode = 'P0001', hint = 'TERMS_CHANGED';
  end if;
  insert into public.terms_acceptances (terms_version_id, student_id, accepted_by, context, booking_id,
                                        package_purchase_id, late_fee_percent, cancel_window_hours)
  values (v_current, p_student_id, auth.uid(), p_context, p_booking_id, p_purchase_id,
          least(greatest(app_private.setting_int('booking.late_cancel_fee_percent', 50), 0), 100),
          greatest(app_private.setting_int('booking.cancel_window_hours', 24), 0));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Booking and buying ask for the terms
-- -----------------------------------------------------------------------------
drop function public.book_lesson(uuid, uuid, uuid, uuid, timestamptz, text);
create function public.book_lesson(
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
revoke all on function public.book_lesson(uuid, uuid, uuid, uuid, timestamptz, text, uuid) from public, anon;
grant execute on function public.book_lesson(uuid, uuid, uuid, uuid, timestamptz, text, uuid) to authenticated;

drop function public.purchase_package(uuid, uuid);
create function public.purchase_package(p_student_id uuid, p_package_id uuid, p_terms_version_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not coalesce(p_student_id = any (app_private.bookable_student_ids()), false) then
    raise exception 'You cannot buy packages for this student' using errcode = '42501';
  end if;
  if p_terms_version_id is distinct from app_private.current_terms_id() then
    perform app_private.record_terms(p_student_id, p_terms_version_id, 'package', null, null);  -- raises
  end if;
  v_id := app_private.create_purchase(p_student_id, p_package_id, null, false, null);
  perform app_private.record_terms(p_student_id, p_terms_version_id, 'package', null, v_id);
  return v_id;
end;
$$;
revoke all on function public.purchase_package(uuid, uuid, uuid) from public, anon;
grant execute on function public.purchase_package(uuid, uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Late-cancellation fee for single lessons
-- -----------------------------------------------------------------------------
alter table public.bookings
  add column late_fee_percent smallint check (late_fee_percent between 1 and 100),
  add column late_fee_waived_by uuid references public.profiles (id) on delete set null,
  add column late_fee_waived_reason text check (char_length(late_fee_waived_reason) <= 500);
create index bookings_late_fee_waived_by_idx on public.bookings (late_fee_waived_by);

-- Package lessons: one credit, when the academy setting says so (as before).
-- Single lessons (no package covers them): the fee share of the lesson price,
-- at the rate the student agreed to when booking (else the current setting).
create or replace function app_private.charge_late_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pkg uuid;
  v_pct integer;
  b public.bookings%rowtype;
begin
  if not (old.status = 'confirmed' and new.status = 'cancelled' and new.is_late_cancellation) then
    return null;
  end if;
  if app_private.booking_charged(new.id) then
    return null;
  end if;
  if app_private.setting_bool('credits.deduct_on_late_cancel', true) then
    v_pkg := app_private.charge_booking(new.id, 'Late cancellation', false);
  end if;
  select * into b from public.bookings where id = new.id;
  if v_pkg is not null or b.package_purchase_id is not null or coalesce(b.price_myr, 0) <= 0 or b.late_fee_percent is not null then
    return null;
  end if;
  select ta.late_fee_percent into v_pct from public.terms_acceptances ta
   where ta.booking_id = b.id order by ta.accepted_at desc limit 1;
  v_pct := least(greatest(coalesce(v_pct, app_private.setting_int('booking.late_cancel_fee_percent', 50)), 0), 100);
  if v_pct = 0 then
    return null;
  end if;
  update public.bookings
     set price_myr = round(b.price_myr * v_pct / 100.0, 2), late_fee_percent = v_pct
   where id = b.id;
  perform app_private.notify_student_side(b.student_id, 'booking_cancelled', 'Late cancellation fee',
    'RM' || to_char(round(b.price_myr * v_pct / 100.0, 2), 'FM999990.00') || ' (' || v_pct
      || '% of the lesson price) is due for ' || app_private.booking_label(b.id) || '. Pay it under Packages & payments.', b.id);
  return null;
end;
$$;

-- Staff waive a fee that nothing has been paid towards yet.
create or replace function public.waive_late_fee(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not app_private.has_permission('payments.manage') then
    raise exception 'You cannot waive fees' using errcode = '42501';
  end if;
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null or b.late_fee_percent is null or b.late_fee_waived_reason is not null then
    raise exception 'This lesson has no late cancellation fee' using errcode = 'P0001', hint = 'PAYMENT_TARGET';
  end if;
  if char_length(coalesce(v_reason, '')) < 3 then
    raise exception 'Give a short reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  if exists (select 1 from public.payments p where p.booking_id = b.id
             and p.status in ('submitted', 'verified', 'partially_refunded')) then
    raise exception 'A payment is already recorded for this fee' using errcode = 'P0001', hint = 'FEE_HAS_PAYMENTS';
  end if;
  update public.bookings
     set price_myr = 0, late_fee_waived_by = auth.uid(), late_fee_waived_reason = v_reason
   where id = b.id;
  perform app_private.notify_student_side(b.student_id, 'booking_cancelled', 'Late cancellation fee waived',
    'Nothing is due for ' || app_private.booking_label(b.id) || '.', b.id);
end;
$$;
revoke all on function public.waive_late_fee(uuid, text) from public, anon;
grant execute on function public.waive_late_fee(uuid, text) to authenticated;
revoke all on function public.publish_terms(text) from public, anon;
grant execute on function public.publish_terms(text) to authenticated;

-- Fees are paid like a lesson: submit_payment also accepts a late-cancelled
-- single lesson that carries a fee.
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
    if b.package_purchase_id is not null or b.price_myr is null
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

revoke all on function app_private.current_terms_id() from public, anon, authenticated;
revoke all on function app_private.record_terms(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
