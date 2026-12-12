-- =============================================================================
-- NUSA Golf Academy · Migration 0015 · Phase 4: packages, payments, refunds,
-- attendance with credit deduction, coach pay (earnings and statements).
--
-- Money and credits change only through the functions below. Each one checks
-- the caller's permission inside the function and raises a hint code the app
-- turns into a clear message. Direct table writes are revoked for purchases,
-- payments, refunds, attendance, earnings and statements.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Lock down direct writes (RPC only from here on)
-- -----------------------------------------------------------------------------
revoke insert, update, delete on public.package_purchases from authenticated;
revoke insert, update, delete on public.payments from authenticated;
revoke insert, update, delete on public.refunds from authenticated;
revoke insert, update, delete on public.booking_attendance from authenticated;
revoke insert, update, delete on public.coach_earnings from authenticated;
revoke insert, update, delete on public.coach_statements from authenticated;
drop policy if exists payments_insert_payer on public.payments;
drop policy if exists payments_insert_staff on public.payments;
drop policy if exists payments_update_staff on public.payments;

-- A purchase that was never paid can be cancelled without a start date.
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint
  where conrelid = 'public.package_purchases'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%pending_payment%starts_at%';
  if v_name is not null then
    execute format('alter table public.package_purchases drop constraint %I', v_name);
  end if;
end $$;
alter table public.package_purchases add constraint package_purchases_started_check
  check (status in ('pending_payment', 'cancelled') or starts_at is not null);

-- Earning lines changed by hand are kept when lessons are recalculated.
alter table public.coach_earnings add column adjusted_by uuid references public.profiles (id) on delete set null;
alter table public.coach_earnings add column adjusted_reason text check (char_length(adjusted_reason) <= 300);

create index payments_booking_idx on public.payments (booking_id) where booking_id is not null;
create index coach_earnings_session_idx on public.coach_earnings (session_id);

-- -----------------------------------------------------------------------------
-- 2. Credit ledger guards
-- A lesson is charged at most once at a time: deduction, reversal, deduction…
-- (replaces the Phase 1 unique index so a corrected register can charge again).
-- No entry may take a package below zero credits.
-- -----------------------------------------------------------------------------
drop index if exists public.credit_ledger_one_deduction_per_booking;

create or replace function app_private.guard_credit_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance integer;
  v_net integer;
begin
  perform 1 from public.package_purchases where id = new.package_purchase_id for update;
  if new.credits < 0 then
    select coalesce(sum(credits), 0) into v_balance
    from public.credit_ledger where package_purchase_id = new.package_purchase_id;
    if v_balance + new.credits < 0 then
      raise exception 'Not enough credits left in this package' using errcode = 'P0001', hint = 'CREDITS_NEGATIVE';
    end if;
  end if;
  if new.entry_type in ('lesson_deduction', 'lesson_reversal') then
    if new.booking_id is null then
      raise exception 'Lesson entries need a booking' using errcode = '23514';
    end if;
    select coalesce(sum(case when entry_type = 'lesson_deduction' then 1 else -1 end), 0) into v_net
    from public.credit_ledger
    where booking_id = new.booking_id and entry_type in ('lesson_deduction', 'lesson_reversal');
    v_net := v_net + case when new.entry_type = 'lesson_deduction' then 1 else -1 end;
    if v_net not in (0, 1) then
      raise exception 'This lesson is already charged' using errcode = 'P0001', hint = 'LEDGER_BOOKING_CONFLICT';
    end if;
  end if;
  return new;
end;
$$;
create trigger credit_ledger_guard before insert on public.credit_ledger
  for each row execute function app_private.guard_credit_ledger();

-- Active ↔ exhausted follows the balance (expired / refunded are set explicitly).
create or replace function app_private.sync_purchase_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance integer;
  v_status public.purchase_status;
begin
  select coalesce(sum(credits), 0) into v_balance
  from public.credit_ledger where package_purchase_id = new.package_purchase_id;
  v_status := case when v_balance > 0 then 'active' else 'exhausted' end;
  update public.package_purchases set status = v_status
   where id = new.package_purchase_id and status in ('active', 'exhausted') and status <> v_status;
  return null;
end;
$$;
create trigger credit_ledger_sync_status after insert on public.credit_ledger
  for each row execute function app_private.sync_purchase_status();

-- Net charge of a booking (true = one credit currently taken for it).
create or replace function app_private.booking_charged(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when entry_type = 'lesson_deduction' then 1 else -1 end), 0) > 0
  from public.credit_ledger
  where booking_id = p_booking_id and entry_type in ('lesson_deduction', 'lesson_reversal');
$$;

create or replace function app_private.purchase_balance(p_purchase_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(credits), 0)::integer from public.credit_ledger where package_purchase_id = p_purchase_id;
$$;

-- Money still to pay on a purchase: price minus payments that are verified or
-- waiting for verification (p_pending = true) or verified only (false).
create or replace function app_private.purchase_due(p_purchase_id uuid, p_pending boolean)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select pp.price_myr - coalesce((
    select sum(p.amount_myr) from public.payments p
    where p.package_purchase_id = pp.id
      and (p.status in ('verified', 'partially_refunded', 'refunded') or (p_pending and p.status = 'submitted'))), 0)
  from public.package_purchases pp where pp.id = p_purchase_id;
$$;

create or replace function app_private.booking_due(p_booking_id uuid, p_pending boolean)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(b.price_myr, 0) - coalesce((
    select sum(p.amount_myr) from public.payments p
    where p.booking_id = b.id
      and (p.status in ('verified', 'partially_refunded', 'refunded') or (p_pending and p.status = 'submitted'))), 0)
  from public.bookings b where b.id = p_booking_id;
$$;

-- -----------------------------------------------------------------------------
-- 3. Notifications to the student and every linked guardian
-- -----------------------------------------------------------------------------
create or replace function app_private.notify_family(
  p_student_id uuid, p_type public.notification_type, p_title text, p_body text, p_page text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select s.profile_id as pid, '/student/' || p_page as link from public.students s
    where s.id = p_student_id and s.profile_id is not null
    union
    select pa.profile_id, '/parent/' || p_page from public.parent_students ps
    join public.parents pa on pa.id = ps.parent_id where ps.student_id = p_student_id
  loop
    insert into public.notifications (recipient_id, type, title, body, link, data)
    select r.pid, p_type, left(p_title, 160), left(p_body, 1000), r.link, coalesce(p_data, '{}'::jsonb)
    where r.pid is distinct from auth.uid();
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Packages: eligibility (programmes / locations) replaced in one call
-- -----------------------------------------------------------------------------
create or replace function public.set_package_scope(p_package_id uuid, p_programme_ids uuid[], p_location_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to manage packages' using errcode = '42501';
  end if;
  if not exists (select 1 from public.packages where id = p_package_id) then
    raise exception 'Package not found' using errcode = 'P0001', hint = 'PACKAGE_UNAVAILABLE';
  end if;
  delete from public.package_programmes where package_id = p_package_id;
  delete from public.package_locations where package_id = p_package_id;
  insert into public.package_programmes (package_id, programme_id)
  select p_package_id, x from unnest(coalesce(p_programme_ids, '{}')) x
  where exists (select 1 from public.programmes p where p.id = x)
  on conflict do nothing;
  insert into public.package_locations (package_id, location_id)
  select p_package_id, x from unnest(coalesce(p_location_ids, '{}')) x
  where exists (select 1 from public.locations l where l.id = x)
  on conflict do nothing;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Purchases
-- -----------------------------------------------------------------------------

-- Starts the package: credits added, validity counted from today.
create or replace function app_private.activate_purchase(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp public.package_purchases%rowtype;
  v_days integer;
begin
  select * into pp from public.package_purchases where id = p_purchase_id for update;
  if pp.status <> 'pending_payment' then
    return;
  end if;
  select validity_days into v_days from public.packages where id = pp.package_id;
  update public.package_purchases
     set status = 'active', starts_at = now(), expires_at = now() + make_interval(days => coalesce(v_days, 365))
   where id = pp.id;
  insert into public.credit_ledger (package_purchase_id, entry_type, credits, performed_by)
  values (pp.id, 'purchase', pp.credits_total, auth.uid());
  perform app_private.notify_family(pp.student_id, 'system', 'Package ready: ' || pp.package_name,
    pp.credits_total || ' lesson credit' || case when pp.credits_total = 1 then '' else 's' end || ' added.',
    'packages', jsonb_build_object('package_purchase_id', pp.id));
end;
$$;

-- Packages past their expiry date lose the credits that are not already
-- promised to a lesson booked before the expiry (those are charged later).
create or replace function app_private.expire_purchases(p_student_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_n integer := 0;
  v_balance integer;
  v_reserved integer;
begin
  for r in
    select id, expires_at from public.package_purchases
    where status in ('active', 'exhausted') and expires_at <= now()
      and (p_student_id is null or student_id = p_student_id)
    for update
  loop
    update public.package_purchases set status = 'expired' where id = r.id;
    v_balance := app_private.purchase_balance(r.id);
    select count(*) into v_reserved from public.bookings b
    where b.package_purchase_id = r.id and b.status = 'confirmed' and b.starts_at < r.expires_at
      and not app_private.booking_charged(b.id);
    if v_balance - v_reserved > 0 then
      insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason)
      values (r.id, 'expiry', -(v_balance - v_reserved), 'Package expired');
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function public.run_package_expiry()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to manage packages' using errcode = '42501';
  end if;
  return app_private.expire_purchases(null);
end;
$$;

create or replace function app_private.create_purchase(
  p_student_id uuid, p_package_id uuid, p_price numeric, p_staff boolean, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pkg public.packages%rowtype;
  v_student public.students%rowtype;
  v_id uuid;
begin
  select * into v_pkg from public.packages where id = p_package_id;
  if v_pkg.id is null or not v_pkg.is_active
     or (v_pkg.sale_ends_on is not null and v_pkg.sale_ends_on < (now() at time zone 'Asia/Kuala_Lumpur')::date) then
    raise exception 'This package is not on sale' using errcode = 'P0001', hint = 'PACKAGE_UNAVAILABLE';
  end if;
  select * into v_student from public.students where id = p_student_id;
  if v_student.id is null then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_student.status <> 'active' then
    raise exception 'This student is not active' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  if (v_pkg.audience = 'junior' and not v_student.is_junior) or (v_pkg.audience = 'adult' and v_student.is_junior) then
    raise exception 'This package is not for this student''s age group' using errcode = 'P0001', hint = 'STUDENT_AUDIENCE';
  end if;
  if not p_staff and exists (
      select 1 from public.package_purchases
      where student_id = p_student_id and package_id = p_package_id and status = 'pending_payment') then
    raise exception 'This package is already waiting for payment' using errcode = 'P0001', hint = 'PURCHASE_PENDING';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Note is too long' using errcode = '22001';
  end if;

  insert into public.package_purchases (student_id, package_id, package_name, price_myr, credits_total, notes, created_by)
  values (p_student_id, p_package_id, v_pkg.name, coalesce(p_price, v_pkg.price_myr), v_pkg.credits,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  if coalesce(p_price, v_pkg.price_myr) = 0 then
    perform app_private.activate_purchase(v_id);
  end if;
  return v_id;
end;
$$;

-- Student / guardian buys a package: it waits for payment.
create or replace function public.purchase_package(p_student_id uuid, p_package_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(p_student_id = any (app_private.bookable_student_ids()), false) then
    raise exception 'You cannot buy packages for this student' using errcode = '42501';
  end if;
  return app_private.create_purchase(p_student_id, p_package_id, null, false, null);
end;
$$;

-- Staff sell a package, optionally at another price (with a note) and
-- optionally starting it at once (pay later).
create or replace function public.sell_package(
  p_student_id uuid, p_package_id uuid, p_price_myr numeric default null,
  p_activate boolean default false, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_list numeric;
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to sell packages' using errcode = '42501';
  end if;
  select price_myr into v_list from public.packages where id = p_package_id;
  if p_price_myr is not null then
    if p_price_myr < 0 or p_price_myr >= 1000000 or round(p_price_myr, 2) <> p_price_myr then
      raise exception 'Price is not valid' using errcode = '22023';
    end if;
    if p_price_myr <> v_list and char_length(trim(coalesce(p_note, ''))) < 3 then
      raise exception 'Say why the price is different' using errcode = 'P0001', hint = 'REASON_REQUIRED';
    end if;
  end if;
  v_id := app_private.create_purchase(p_student_id, p_package_id, p_price_myr, true, p_note);
  if p_activate then
    perform app_private.activate_purchase(v_id);
  end if;
  return v_id;
end;
$$;

-- An unpaid purchase can be withdrawn (by the family or staff) while no
-- payment is waiting or verified.
create or replace function public.cancel_purchase(p_purchase_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp public.package_purchases%rowtype;
begin
  select * into pp from public.package_purchases where id = p_purchase_id for update;
  if pp.id is null or not (app_private.has_permission('packages.manage')
                           or coalesce(pp.student_id = any (app_private.bookable_student_ids()), false)) then
    raise exception 'You cannot change this purchase' using errcode = '42501';
  end if;
  if pp.status <> 'pending_payment' then
    raise exception 'Only an unpaid purchase can be cancelled' using errcode = 'P0001', hint = 'PURCHASE_NOT_PENDING';
  end if;
  if exists (select 1 from public.payments where package_purchase_id = pp.id and status <> 'rejected') then
    raise exception 'A payment is already recorded for this purchase' using errcode = 'P0001', hint = 'PURCHASE_HAS_PAYMENTS';
  end if;
  update public.package_purchases
     set status = 'cancelled',
         notes = left(concat_ws(' · ', notes, 'Cancelled: ' || nullif(trim(coalesce(p_reason, '')), '')), 1000)
   where id = pp.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Payments
-- -----------------------------------------------------------------------------
create or replace function app_private.verify_payment_row(p_payment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments%rowtype;
  v_receipt text;
begin
  select * into p from public.payments where id = p_payment_id for update;
  v_receipt := 'NUSA-' || to_char(now() at time zone 'Asia/Kuala_Lumpur', 'YYYY') || '-' || nextval('public.receipt_number_seq');
  update public.payments
     set status = 'verified', verified_by = auth.uid(), verified_at = now(), receipt_number = v_receipt,
         paid_at = coalesce(paid_at, now())
   where id = p.id;
  if p.package_purchase_id is not null and app_private.purchase_due(p.package_purchase_id, false) <= 0 then
    perform app_private.activate_purchase(p.package_purchase_id);
  end if;
  perform app_private.notify_family(p.student_id, 'payment_verified', 'Payment received',
    'RM ' || to_char(p.amount_myr, 'FM999G999G990D00') || ' · receipt ' || v_receipt, 'packages',
    jsonb_build_object('payment_id', p.id));
  return v_receipt;
end;
$$;

-- Payer (student / guardian) sends proof of a payment, or staff record one.
-- Always lands as 'submitted'; only staff with payments.verify confirm it
-- (staff may confirm in the same step with p_verify_now).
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
    if b.package_purchase_id is not null or b.price_myr is null or b.status not in ('confirmed', 'completed', 'no_show') then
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

create or replace function public.verify_payment(p_payment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.payment_status;
begin
  if not app_private.has_permission('payments.verify') then
    raise exception 'You do not have permission to verify payments' using errcode = '42501';
  end if;
  select status into v_status from public.payments where id = p_payment_id for update;
  if v_status is null or v_status <> 'submitted' then
    raise exception 'This payment is not waiting for verification' using errcode = 'P0001', hint = 'PAYMENT_NOT_PENDING';
  end if;
  return app_private.verify_payment_row(p_payment_id);
end;
$$;

create or replace function public.reject_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments%rowtype;
begin
  if not app_private.has_permission('payments.verify') then
    raise exception 'You do not have permission to verify payments' using errcode = '42501';
  end if;
  select * into p from public.payments where id = p_payment_id for update;
  if p.id is null or p.status <> 'submitted' then
    raise exception 'This payment is not waiting for verification' using errcode = 'P0001', hint = 'PAYMENT_NOT_PENDING';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  update public.payments
     set status = 'rejected', rejection_reason = left(trim(p_reason), 500), verified_by = auth.uid()
   where id = p.id;
  perform app_private.notify_family(p.student_id, 'payment_rejected', 'Payment not accepted',
    'RM ' || to_char(p.amount_myr, 'FM999G999G990D00') || ' — ' || left(trim(p_reason), 300), 'packages',
    jsonb_build_object('payment_id', p.id));
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Refunds (recorded as processed by staff with refunds.manage)
-- -----------------------------------------------------------------------------
create or replace function public.record_refund(
  p_payment_id uuid, p_amount numeric, p_reason text, p_credits integer default 0,
  p_method_id uuid default null, p_reference text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments%rowtype;
  v_id uuid;
  v_refunded numeric;
begin
  if not app_private.has_permission('refunds.manage') then
    raise exception 'You do not have permission to record refunds' using errcode = '42501';
  end if;
  select * into p from public.payments where id = p_payment_id for update;
  if p.id is null or p.status not in ('verified', 'partially_refunded') then
    raise exception 'Only a verified payment can be refunded' using errcode = 'P0001', hint = 'PAYMENT_NOT_REFUNDABLE';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception 'Enter the refund amount' using errcode = '22023';
  end if;
  if coalesce(p_credits, 0) < 0 or coalesce(p_credits, 0) > 500 then
    raise exception 'Credits to remove must be 0 to 500' using errcode = '22023';
  end if;
  if coalesce(p_credits, 0) > 0 and p.package_purchase_id is null then
    raise exception 'This payment is not for a package' using errcode = 'P0001', hint = 'PAYMENT_TARGET';
  end if;

  insert into public.refunds (payment_id, amount_myr, reason, status, credits_reversed, method_id, reference,
                              requested_by, approved_by, processed_at)
  values (p.id, p_amount, left(trim(p_reason), 500), 'processed', coalesce(p_credits, 0), p_method_id,
          nullif(trim(coalesce(p_reference, '')), ''), auth.uid(), auth.uid(), now())
  returning id into v_id;

  select coalesce(sum(amount_myr), 0) into v_refunded from public.refunds where payment_id = p.id and status = 'processed';
  update public.payments set status = case when v_refunded >= p.amount_myr then 'refunded' else 'partially_refunded' end::public.payment_status
   where id = p.id;

  if coalesce(p_credits, 0) > 0 then
    insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason, performed_by)
    values (p.package_purchase_id, 'refund', -p_credits, left(trim(p_reason), 500), auth.uid());
  end if;
  -- Every payment refunded in full and no credits left: the purchase is refunded.
  if p.package_purchase_id is not null
     and app_private.purchase_balance(p.package_purchase_id) = 0
     and not exists (select 1 from public.payments x where x.package_purchase_id = p.package_purchase_id
                     and x.status in ('verified', 'partially_refunded', 'submitted')) then
    update public.package_purchases set status = 'refunded' where id = p.package_purchase_id;
  end if;

  perform app_private.notify_family(p.student_id, 'system', 'Refund processed',
    'RM ' || to_char(p_amount, 'FM999G999G990D00') || ' refunded for receipt ' || coalesce(p.receipt_number, '—') || '.',
    'packages', jsonb_build_object('payment_id', p.id, 'refund_id', v_id));
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Credits: adjustments and expiry extensions
-- -----------------------------------------------------------------------------
create or replace function public.adjust_credits(p_purchase_id uuid, p_credits integer, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.purchase_status;
begin
  if not app_private.has_permission('credits.adjust') then
    raise exception 'You do not have permission to adjust credits' using errcode = '42501';
  end if;
  select status into v_status from public.package_purchases where id = p_purchase_id for update;
  if v_status is null or v_status not in ('active', 'exhausted') then
    raise exception 'Only an active package can be adjusted' using errcode = 'P0001', hint = 'PURCHASE_CLOSED';
  end if;
  if p_credits is null or p_credits = 0 or abs(p_credits) > 500 then
    raise exception 'Credits must be between -500 and 500 (not 0)' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason, performed_by)
  values (p_purchase_id, 'adjustment', p_credits, left(trim(p_reason), 500), auth.uid());
  return app_private.purchase_balance(p_purchase_id);
end;
$$;

-- New last day (academy time). An expired package comes back with the
-- credits that expired.
create or replace function public.extend_package(p_purchase_id uuid, p_last_day date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp public.package_purchases%rowtype;
  v_new timestamptz;
  v_restore integer;
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to extend packages' using errcode = '42501';
  end if;
  select * into pp from public.package_purchases where id = p_purchase_id for update;
  if pp.id is null or pp.status not in ('active', 'exhausted', 'expired') then
    raise exception 'Only a started package can be extended' using errcode = 'P0001', hint = 'PURCHASE_CLOSED';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  v_new := ((p_last_day + 1)::timestamp) at time zone 'Asia/Kuala_Lumpur';
  if p_last_day is null or v_new <= coalesce(pp.expires_at, now()) or v_new <= now() or p_last_day > current_date + 1095 then
    raise exception 'The new last day must be later than the current one' using errcode = 'P0001', hint = 'EXPIRY_NOT_LATER';
  end if;
  update public.package_purchases
     set expires_at = v_new,
         status = case when status = 'expired' then 'active' else status end,
         notes = left(concat_ws(' · ', notes, 'Extended: ' || trim(p_reason)), 1000)
   where id = pp.id;
  if pp.status = 'expired' then
    select -coalesce(sum(credits) filter (where entry_type = 'expiry'), 0)
           - coalesce(sum(credits) filter (where entry_type = 'extension'), 0)
      into v_restore
    from public.credit_ledger where package_purchase_id = pp.id;
    if v_restore > 0 then
      insert into public.credit_ledger (package_purchase_id, entry_type, credits, reason, performed_by)
      values (pp.id, 'extension', v_restore, left(trim(p_reason), 500), auth.uid());
    elsif app_private.purchase_balance(pp.id) <= 0 then
      update public.package_purchases set status = 'exhausted' where id = pp.id;
    end if;
  end if;
end;
$$;

-- Credit counts for students the caller may see (coaches: their students;
-- never prices). Students not visible to the caller are left out.
create or replace function public.student_credits(p_student_ids uuid[])
returns table (student_id uuid, credits_left integer, next_expiry timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select pp.student_id,
         coalesce(sum(app_private.purchase_balance(pp.id)), 0)::integer,
         min(pp.expires_at)
  from public.package_purchases pp
  where pp.student_id = any (p_student_ids)
    and pp.status = 'active' and pp.expires_at > now()
    and (app_private.has_permission('packages.view')
         or pp.student_id = any (app_private.my_student_ids())
         or pp.student_id = any (app_private.coach_student_ids()))
  group by pp.student_id;
$$;

-- -----------------------------------------------------------------------------
-- 9. Attendance and credit deduction
-- -----------------------------------------------------------------------------

-- Takes one credit for a lesson: from the package it reserved (also an expired
-- one when the lesson was before the expiry), else any other package that
-- covers it. Without a package the lesson is pay-per-lesson (p_bill keeps or
-- sets its price). Returns the package used, or null.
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
    v_pkg := app_private.pick_package(b.student_id, b.programme_id, b.location_id, b.starts_at, b.id);
  end if;
  if v_pkg is null then
    if p_bill and b.price_myr is null then
      update public.bookings
         set package_purchase_id = null,
             price_myr = (select coalesce(pl.price_myr, p.base_price_myr, 0)
                          from public.programmes p
                          left join public.programme_locations pl on pl.programme_id = p.id and pl.location_id = b.location_id
                          where p.id = b.programme_id)
       where id = b.id;
    end if;
    return null;
  end if;
  if v_pkg is distinct from b.package_purchase_id then
    update public.bookings set package_purchase_id = v_pkg, price_myr = null where id = b.id;
  end if;
  insert into public.credit_ledger (package_purchase_id, booking_id, entry_type, credits, reason, performed_by)
  values (v_pkg, b.id, 'lesson_deduction', -1, p_reason, auth.uid());
  return v_pkg;
end;
$$;

-- Gives back the credit taken for a lesson (to the package it came from).
create or replace function app_private.uncharge_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pkg uuid;
begin
  select package_purchase_id into v_pkg from public.credit_ledger
  where booking_id = p_booking_id and entry_type = 'lesson_deduction'
  order by created_at desc limit 1;
  insert into public.credit_ledger (package_purchase_id, booking_id, entry_type, credits, reason, performed_by)
  values (v_pkg, p_booking_id, 'lesson_reversal', 1, p_reason, auth.uid());
  -- A package that ran out (or expired) gets the credit back as usable.
  update public.package_purchases set status = 'active'
   where id = v_pkg and status = 'exhausted' and app_private.purchase_balance(v_pkg) > 0;
end;
$$;

-- Late cancellations use a credit when the academy setting says so (only the
-- package credit; a pay-per-lesson booking is not billed).
create or replace function app_private.charge_late_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'confirmed' and new.status = 'cancelled' and new.is_late_cancellation
     and app_private.setting_bool('credits.deduct_on_late_cancel', true)
     and not app_private.booking_charged(new.id) then
    perform app_private.charge_booking(new.id, 'Late cancellation', false);
  end if;
  return null;
end;
$$;
create trigger bookings_late_cancel_charge after update of status on public.bookings
  for each row when (new.status = 'cancelled' and new.is_late_cancellation)
  execute function app_private.charge_late_cancellation();

-- Marking a finished session as completed is not a new booking: skip the
-- placement checks (the coach may since have left that location).
create or replace function app_private.validate_lesson_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
  v_overlapping integer;
begin
  if new.status = 'cancelled' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status = 'completed'
     and new.coach_id = old.coach_id and new.location_id = old.location_id
     and new.facility_id is not distinct from old.facility_id
     and new.starts_at = old.starts_at and new.ends_at = old.ends_at then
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

-- -----------------------------------------------------------------------------
-- 10. Coach pay
-- -----------------------------------------------------------------------------

-- Rules are approved when someone with coach_pay.manage saves them.
create or replace function app_private.stamp_pay_rule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.approved_by := auth.uid();
  new.approved_at := now();
  return new;
end;
$$;
create trigger coach_pay_rules_stamp before insert or update on public.coach_pay_rules
  for each row execute function app_private.stamp_pay_rule();

-- The rule for a lesson: lowest priority number first, then the most
-- specific (coach, programme, location), then the newest.
create or replace function app_private.pay_rule_for(p_coach_id uuid, p_programme_id uuid, p_location_id uuid, p_on date)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id from public.coach_pay_rules r
  where r.is_active and r.approved_at is not null
    and (r.coach_id is null or r.coach_id = p_coach_id)
    and (r.programme_id is null or r.programme_id = p_programme_id)
    and (r.location_id is null or r.location_id = p_location_id)
    and r.effective_from <= p_on and (r.effective_to is null or r.effective_to >= p_on)
  order by r.priority, (r.coach_id is not null) desc, (r.programme_id is not null) desc,
           (r.location_id is not null) desc, r.effective_from desc, r.created_at desc
  limit 1;
$$;

create or replace function app_private.refresh_statement(p_statement_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.coach_statements st
     set total_myr = coalesce((select sum(e.amount_myr) from public.coach_earnings e
                               where e.statement_id = st.id and e.status <> 'void'), 0),
         lesson_count = (select count(distinct e.session_id) from public.coach_earnings e
                         where e.statement_id = st.id and e.status <> 'void')
   where st.id = p_statement_id;
$$;

-- Bookings of a session the coach is paid for, with the lesson value used by
-- percentage rules (package price per credit, or the pay-per-lesson price).
create or replace function app_private.session_payable(p_session_id uuid)
returns table (booking_id uuid, value numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id,
         case when b.package_purchase_id is not null and app_private.booking_charged(b.id)
              then round(pp.price_myr / pp.credits_total, 2)
              else coalesce(b.price_myr, 0) end
  from public.bookings b
  join public.booking_attendance a on a.booking_id = b.id
  left join public.package_purchases pp on pp.id = b.package_purchase_id
  where b.session_id = p_session_id and b.status in ('completed', 'no_show')
    and (a.status in ('present', 'late') or (a.status = 'absent' and app_private.booking_charged(b.id)));
$$;

-- (Re)calculates the pending pay lines of one session. A lesson is payable
-- when a student attended, or was charged for a no-show. Approved or paid
-- lines, and lines changed by hand, are never touched.
create or replace function app_private.calc_session_earnings(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.lesson_sessions%rowtype;
  r public.coach_pay_rules%rowtype;
  v_tz text;
  v_day date;
  v_month date;
  v_rule uuid;
  v_n integer;
  v_basis numeric(10, 2);
  v_hours numeric;
  v_statement uuid;
  bk record;
begin
  select * into s from public.lesson_sessions where id = p_session_id;
  if s.id is null then
    return;
  end if;
  if exists (select 1 from public.coach_earnings e where e.session_id = s.id
             and (e.status in ('approved', 'paid') or e.adjusted_by is not null)) then
    return;
  end if;
  delete from public.coach_earnings where session_id = s.id and status = 'pending';
  if s.status = 'cancelled' then
    return;
  end if;

  select timezone into v_tz from public.locations where id = s.location_id;
  v_day := (s.starts_at at time zone coalesce(v_tz, 'Asia/Kuala_Lumpur'))::date;
  v_month := date_trunc('month', v_day)::date;

  select count(*), coalesce(sum(value), 0) into v_n, v_basis from app_private.session_payable(s.id);
  if v_n = 0 then
    return;
  end if;

  select id into v_statement from public.coach_statements
  where coach_id = s.coach_id and period_month = v_month and status = 'draft';

  v_rule := app_private.pay_rule_for(s.coach_id, s.programme_id, s.location_id, v_day);
  if v_rule is null then
    insert into public.coach_earnings (coach_id, session_id, statement_id, period_month, basis_myr, amount_myr, calculation)
    values (s.coach_id, s.id, v_statement, v_month, v_basis, 0, 'No pay rule matches this lesson — add one, then recalculate');
  else
    select * into r from public.coach_pay_rules where id = v_rule;
    v_hours := round(extract(epoch from (s.ends_at - s.starts_at)) / 3600.0, 2);
    if r.rule_type = 'group_per_student' then
      for bk in select * from app_private.session_payable(s.id) loop
        insert into public.coach_earnings (coach_id, session_id, booking_id, rule_id, statement_id, period_month, basis_myr, amount_myr, calculation)
        values (s.coach_id, s.id, bk.booking_id, r.id, v_statement, v_month, bk.value, r.amount_myr,
                'RM ' || to_char(r.amount_myr, 'FM999G990D00') || ' per student');
      end loop;
    else
      insert into public.coach_earnings (coach_id, session_id, rule_id, statement_id, period_month, basis_myr, amount_myr, calculation)
      values (s.coach_id, s.id, r.id, v_statement, v_month, v_basis,
        case r.rule_type
          when 'percentage' then round(v_basis * r.percentage / 100, 2)
          when 'hourly' then round(r.amount_myr * v_hours, 2)
          when 'custom' then 0
          else r.amount_myr end,
        case r.rule_type
          when 'percentage' then trim_scale(r.percentage)::text || '% × RM ' || to_char(v_basis, 'FM999G990D00')
          when 'hourly' then 'RM ' || to_char(r.amount_myr, 'FM999G990D00') || '/hour × ' || trim_scale(v_hours)::text || ' h'
          when 'custom' then 'Custom rule: ' || left(r.description, 200) || ' — set the amount'
          when 'group_per_session' then 'RM ' || to_char(r.amount_myr, 'FM999G990D00') || ' per group session'
          else 'RM ' || to_char(r.amount_myr, 'FM999G990D00') || ' per lesson' end);
    end if;
  end if;
  if v_statement is not null then
    perform app_private.refresh_statement(v_statement);
  end if;
end;
$$;

-- Coach (own lessons) or staff with attendance.manage take the register.
-- present / late → completed, credit used; absent → no-show, credit used if
-- the academy charges no-shows; excused → no-show, no credit. Changing the
-- mark later gives back or takes the credit accordingly.
create or replace function public.mark_attendance(p_booking_id uuid, p_status public.attendance_status, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_charge boolean;
  v_charged boolean;
  v_pkg uuid;
  v_left integer;
  v_low integer;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if b.id is null or not (app_private.has_permission('attendance.manage')
                          or coalesce(b.coach_id = app_private.my_coach_id(), false)) then
    raise exception 'You cannot take attendance for this lesson' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose present, late, absent or excused' using errcode = '22023';
  end if;
  if b.status not in ('confirmed', 'completed', 'no_show') then
    raise exception 'Attendance is only for confirmed lessons' using errcode = 'P0001', hint = 'ATTENDANCE_CLOSED';
  end if;
  if b.starts_at > now() + interval '15 minutes' then
    raise exception 'This lesson has not started yet' using errcode = 'P0001', hint = 'ATTENDANCE_TOO_EARLY';
  end if;
  if exists (select 1 from public.coach_earnings e where e.session_id = b.session_id and e.status in ('approved', 'paid')) then
    raise exception 'Pay for this lesson is already approved' using errcode = 'P0001', hint = 'ATTENDANCE_LOCKED';
  end if;
  if char_length(coalesce(p_notes, '')) > 1000 then
    raise exception 'Note is too long' using errcode = '22001';
  end if;

  perform app_private.expire_purchases(b.student_id);

  v_charge := p_status in ('present', 'late')
              or (p_status = 'absent' and app_private.setting_bool('credits.deduct_on_no_show', true));
  v_charged := app_private.booking_charged(b.id);
  if v_charge and not v_charged then
    v_pkg := app_private.charge_booking(b.id, case when p_status = 'absent' then 'No-show' else 'Lesson attended' end, true);
    v_charged := v_pkg is not null;
  elsif not v_charge and v_charged then
    perform app_private.uncharge_booking(b.id, 'Attendance changed to ' || p_status::text);
    v_charged := false;
  end if;

  insert into public.booking_attendance (booking_id, status, checked_in_at, credit_deducted, notes, marked_by)
  values (b.id, p_status, case when p_status in ('present', 'late') then now() end, v_charged,
          nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  on conflict (booking_id) do update
     set status = excluded.status,
         checked_in_at = case when excluded.status in ('present', 'late')
                              then coalesce(public.booking_attendance.checked_in_at, now()) end,
         credit_deducted = excluded.credit_deducted,
         notes = excluded.notes,
         marked_by = excluded.marked_by;

  update public.bookings
     set status = case when p_status in ('present', 'late') then 'completed' else 'no_show' end::public.booking_status
   where id = b.id;

  if not exists (select 1 from public.bookings x where x.session_id = b.session_id and x.status = 'confirmed') then
    update public.lesson_sessions set status = 'completed', completed_at = coalesce(completed_at, now())
     where id = b.session_id and status = 'scheduled';
  end if;
  perform app_private.calc_session_earnings(b.session_id);

  select package_purchase_id into v_pkg from public.bookings where id = b.id;
  if v_charged and v_pkg is not null then
    v_left := app_private.purchase_balance(v_pkg);
    v_low := app_private.setting_int('credits.low_threshold', 2);
    if v_left <= v_low then
      perform app_private.notify_family(b.student_id, 'credits_low',
        case when v_left = 0 then 'No lesson credits left' else v_left || ' lesson credit' || case when v_left = 1 then '' else 's' end || ' left' end,
        'Top up your package to keep booking lessons.', 'packages', jsonb_build_object('package_purchase_id', v_pkg));
    end if;
  end if;
  return jsonb_build_object('charged', v_charged, 'credits_left', v_left);
end;
$$;

-- Recalculate every pending line for a coach and month (after rule changes).
create or replace function public.calculate_coach_earnings(p_coach_id uuid, p_month date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_n integer := 0;
  r record;
begin
  if not app_private.has_permission('coach_pay.manage') then
    raise exception 'You do not have permission to manage coach pay' using errcode = '42501';
  end if;
  for r in
    select s.id from public.lesson_sessions s
    join public.locations l on l.id = s.location_id
    where s.coach_id = p_coach_id and s.status <> 'cancelled'
      and date_trunc('month', (s.starts_at at time zone l.timezone))::date = v_month
  loop
    perform app_private.calc_session_earnings(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Builds (or rebuilds) the coach's draft statement for a month.
create or replace function public.generate_coach_statement(p_coach_id uuid, p_month date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_id uuid;
  v_status public.statement_status;
begin
  if not app_private.has_permission('coach_pay.manage') then
    raise exception 'You do not have permission to manage coach pay' using errcode = '42501';
  end if;
  if not exists (select 1 from public.coaches where id = p_coach_id) then
    raise exception 'Coach not found' using errcode = 'P0001', hint = 'COACH_INACTIVE';
  end if;
  if v_month > date_trunc('month', now() at time zone 'Asia/Kuala_Lumpur')::date then
    raise exception 'That month has not started' using errcode = 'P0001', hint = 'STATEMENT_FUTURE';
  end if;
  select id, status into v_id, v_status from public.coach_statements where coach_id = p_coach_id and period_month = v_month for update;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'This statement is already approved' using errcode = 'P0001', hint = 'STATEMENT_LOCKED';
  end if;
  if v_id is null then
    insert into public.coach_statements (coach_id, period_month) values (p_coach_id, v_month) returning id into v_id;
  end if;
  perform public.calculate_coach_earnings(p_coach_id, v_month);
  update public.coach_earnings set statement_id = v_id
   where coach_id = p_coach_id and period_month = v_month and status = 'pending' and statement_id is distinct from v_id;
  perform app_private.refresh_statement(v_id);
  return v_id;
end;
$$;

create or replace function public.adjust_earning(p_earning_id uuid, p_amount numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.coach_earnings%rowtype;
begin
  if not app_private.has_permission('coach_pay.manage') then
    raise exception 'You do not have permission to manage coach pay' using errcode = '42501';
  end if;
  select * into e from public.coach_earnings where id = p_earning_id for update;
  if e.id is null or e.status <> 'pending' then
    raise exception 'Only a pending line can be changed' using errcode = 'P0001', hint = 'STATEMENT_LOCKED';
  end if;
  if p_amount is null or p_amount < 0 or p_amount >= 100000 or round(p_amount, 2) <> p_amount then
    raise exception 'Amount is not valid' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  update public.coach_earnings
     set amount_myr = p_amount, adjusted_by = auth.uid(), adjusted_reason = left(trim(p_reason), 300)
   where id = e.id;
  if e.statement_id is not null then
    perform app_private.refresh_statement(e.statement_id);
  end if;
end;
$$;

create or replace function public.approve_coach_statement(p_statement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.coach_statements%rowtype;
begin
  if not app_private.has_permission('coach_pay.manage') then
    raise exception 'You do not have permission to manage coach pay' using errcode = '42501';
  end if;
  select * into st from public.coach_statements where id = p_statement_id for update;
  if st.id is null or st.status <> 'draft' then
    raise exception 'This statement is already approved' using errcode = 'P0001', hint = 'STATEMENT_LOCKED';
  end if;
  perform app_private.refresh_statement(st.id);
  if not exists (select 1 from public.coach_earnings where statement_id = st.id and status = 'pending') then
    raise exception 'This statement has no lessons' using errcode = 'P0001', hint = 'STATEMENT_EMPTY';
  end if;
  update public.coach_earnings set status = 'approved' where statement_id = st.id and status = 'pending';
  update public.coach_statements set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = st.id;
  perform app_private.notify(c.profile_id, 'system', 'Pay statement approved',
    to_char(st.period_month, 'FMMonth YYYY'), '/coach/earnings', null)
  from public.coaches c where c.id = st.coach_id;
end;
$$;

create or replace function public.mark_statement_paid(p_statement_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.coach_statements%rowtype;
begin
  if not app_private.has_permission('coach_pay.manage') then
    raise exception 'You do not have permission to manage coach pay' using errcode = '42501';
  end if;
  select * into st from public.coach_statements where id = p_statement_id for update;
  if st.id is null or st.status <> 'approved' then
    raise exception 'Approve the statement first' using errcode = 'P0001', hint = 'STATEMENT_NOT_APPROVED';
  end if;
  update public.coach_earnings set status = 'paid' where statement_id = st.id and status = 'approved';
  update public.coach_statements
     set status = 'paid', paid_at = now(), notes = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where id = st.id;
  perform app_private.notify(c.profile_id, 'system', 'Pay statement paid',
    to_char(st.period_month, 'FMMonth YYYY') || ' · RM ' || to_char(st.total_myr, 'FM999G999G990D00'), '/coach/earnings', null)
  from public.coaches c where c.id = st.coach_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 11. Grants
-- -----------------------------------------------------------------------------
revoke all on function public.set_package_scope(uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.run_package_expiry() from public, anon;
revoke all on function public.purchase_package(uuid, uuid) from public, anon;
revoke all on function public.sell_package(uuid, uuid, numeric, boolean, text) from public, anon;
revoke all on function public.cancel_purchase(uuid, text) from public, anon;
revoke all on function public.submit_payment(uuid, uuid, uuid, numeric, text, text, date, text, boolean) from public, anon;
revoke all on function public.verify_payment(uuid) from public, anon;
revoke all on function public.reject_payment(uuid, text) from public, anon;
revoke all on function public.record_refund(uuid, numeric, text, integer, uuid, text) from public, anon;
revoke all on function public.adjust_credits(uuid, integer, text) from public, anon;
revoke all on function public.extend_package(uuid, date, text) from public, anon;
revoke all on function public.student_credits(uuid[]) from public, anon;
revoke all on function public.mark_attendance(uuid, public.attendance_status, text) from public, anon;
revoke all on function public.calculate_coach_earnings(uuid, date) from public, anon;
revoke all on function public.generate_coach_statement(uuid, date) from public, anon;
revoke all on function public.adjust_earning(uuid, numeric, text) from public, anon;
revoke all on function public.approve_coach_statement(uuid) from public, anon;
revoke all on function public.mark_statement_paid(uuid, text) from public, anon;
grant execute on function public.set_package_scope(uuid, uuid[], uuid[]) to authenticated;
grant execute on function public.run_package_expiry() to authenticated;
grant execute on function public.purchase_package(uuid, uuid) to authenticated;
grant execute on function public.sell_package(uuid, uuid, numeric, boolean, text) to authenticated;
grant execute on function public.cancel_purchase(uuid, text) to authenticated;
grant execute on function public.submit_payment(uuid, uuid, uuid, numeric, text, text, date, text, boolean) to authenticated;
grant execute on function public.verify_payment(uuid) to authenticated;
grant execute on function public.reject_payment(uuid, text) to authenticated;
grant execute on function public.record_refund(uuid, numeric, text, integer, uuid, text) to authenticated;
grant execute on function public.adjust_credits(uuid, integer, text) to authenticated;
grant execute on function public.extend_package(uuid, date, text) to authenticated;
grant execute on function public.student_credits(uuid[]) to authenticated;
grant execute on function public.mark_attendance(uuid, public.attendance_status, text) to authenticated;
grant execute on function public.calculate_coach_earnings(uuid, date) to authenticated;
grant execute on function public.generate_coach_statement(uuid, date) to authenticated;
grant execute on function public.adjust_earning(uuid, numeric, text) to authenticated;
grant execute on function public.approve_coach_statement(uuid) to authenticated;
grant execute on function public.mark_statement_paid(uuid, text) to authenticated;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
revoke all on function app_private.bootstrap_super_admin(text) from authenticated;
