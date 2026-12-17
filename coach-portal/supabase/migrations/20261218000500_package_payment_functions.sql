-- Phase 2d: packages, credits, manual payments, drills. Coach-only unless stated; all audited.

-- Assign a purchased package to a client: snapshot the catalogue entry, grant the credits (ledger line).
create or replace function public.assign_package(p_client uuid, p_package uuid, p_purchased_at timestamptz default now())
returns public.client_packages language plpgsql security definer set search_path = '' as $$
declare pk public.packages%rowtype; cp public.client_packages%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_client and role = 'client' and status = 'active') then
    raise exception 'invalid_client: choose an active client' using errcode = '22023';
  end if;
  select * into pk from public.packages where id = p_package and active;
  if not found then raise exception 'invalid_package' using errcode = '22023'; end if;

  insert into public.client_packages (client_id, package_id, name, price_sen, purchased_at, expires_at, created_by)
  values (p_client, pk.id, pk.name, pk.price_sen, p_purchased_at, p_purchased_at + make_interval(days => pk.validity_days), auth.uid())
  returning * into cp;
  perform app_private.apply_credit(cp.id, null, 'grant', pk.total_credits, 0, 0, 'Package assigned: ' || pk.name);
  perform app_private.log_activity('package.assigned', 'client_package', cp.id, jsonb_build_object('client', p_client, 'credits', pk.total_credits, 'price_sen', pk.price_sen));
  perform app_private.notify(p_client, 'package_assigned', 'New package', pk.total_credits || ' lesson credits were added to your account.', 'client_package', cp.id);
  select * into cp from public.client_packages where id = cp.id;
  return cp;
end $$;
revoke all on function public.assign_package(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.assign_package(uuid, uuid, timestamptz) to authenticated;

-- Manual correction of a package's credits (e.g. goodwill lesson, error fix). Cannot go below what is held/used.
create or replace function public.adjust_credits(p_client_package uuid, p_delta integer, p_reason text)
returns public.client_packages language plpgsql security definer set search_path = '' as $$
declare cp public.client_packages%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_delta = 0 or abs(p_delta) > 1000 then raise exception 'invalid_adjustment' using errcode = '22023'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'reason_required: explain the adjustment' using errcode = '22023'; end if;
  perform app_private.apply_credit(p_client_package, null, 'adjust', p_delta, 0, 0, btrim(p_reason));
  perform app_private.log_activity('package.credits_adjusted', 'client_package', p_client_package, jsonb_build_object('delta', p_delta, 'reason', btrim(p_reason)));
  select * into cp from public.client_packages where id = p_client_package;
  return cp;
end $$;
revoke all on function public.adjust_credits(uuid, integer, text) from public, anon;
grant execute on function public.adjust_credits(uuid, integer, text) to authenticated;

-- Cancel a package. Refused while credits are reserved for upcoming lessons (cancel or move those first).
create or replace function public.cancel_client_package(p_client_package uuid, p_reason text default null)
returns public.client_packages language plpgsql security definer set search_path = '' as $$
declare cp public.client_packages%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into cp from public.client_packages where id = p_client_package for update;
  if not found then raise exception 'package not found' using errcode = 'P0002'; end if;
  if cp.status = 'cancelled' then return cp; end if;
  if cp.reserved_credits > 0 then raise exception 'has_reservations: cancel or move the upcoming lessons using this package first' using errcode = 'P0001'; end if;
  update public.client_packages set status = 'cancelled', cancelled_reason = nullif(btrim(p_reason), '') where id = p_client_package returning * into cp;
  perform app_private.log_activity('package.cancelled', 'client_package', cp.id, '{}'::jsonb);
  return cp;
end $$;
revoke all on function public.cancel_client_package(uuid, text) from public, anon;
grant execute on function public.cancel_client_package(uuid, text) to authenticated;

-- =========================================================== payments (manual records, never bank-verified)
-- status follows the amounts: nothing received = pending, some = partially_paid, all = paid.
create or replace function public.record_payment(
  p_client uuid, p_amount_sen integer, p_paid_sen integer, p_method public.payment_method,
  p_paid_at date default null, p_reference text default null, p_notes text default null,
  p_client_package uuid default null, p_booking uuid default null
) returns public.payments language plpgsql security definer set search_path = '' as $$
declare v_status public.payment_status; p public.payments%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_client and role = 'client') then raise exception 'invalid_client' using errcode = '22023'; end if;
  if p_amount_sen is null or p_amount_sen <= 0 then raise exception 'invalid_amount: amount must be greater than zero' using errcode = '22023'; end if;
  if p_paid_sen is null or p_paid_sen < 0 or p_paid_sen > p_amount_sen then raise exception 'invalid_amount: received amount must be between 0 and the amount due' using errcode = '22023'; end if;
  if p_client_package is not null and not exists (select 1 from public.client_packages where id = p_client_package and client_id = p_client) then
    raise exception 'invalid_package: package belongs to another client' using errcode = '22023';
  end if;
  if p_booking is not null and not exists (select 1 from public.bookings where id = p_booking and client_id = p_client) then
    raise exception 'invalid_booking: booking belongs to another client' using errcode = '22023';
  end if;
  v_status := case when p_paid_sen = 0 then 'pending' when p_paid_sen = p_amount_sen then 'paid' else 'partially_paid' end;
  insert into public.payments (client_id, client_package_id, booking_id, amount_sen, paid_sen, method, status, reference, paid_at, notes, recorded_by)
  values (p_client, p_client_package, p_booking, p_amount_sen, p_paid_sen, p_method, v_status, nullif(btrim(p_reference), ''),
          case when p_paid_sen > 0 then coalesce(p_paid_at, (now() at time zone (select timezone from public.coach_settings))::date) end,
          nullif(btrim(p_notes), ''), auth.uid())
  returning * into p;
  perform app_private.log_activity('payment.recorded', 'payment', p.id, jsonb_build_object('client', p_client, 'amount_sen', p_amount_sen, 'paid_sen', p_paid_sen, 'method', p_method));
  return p;
end $$;
revoke all on function public.record_payment(uuid, integer, integer, public.payment_method, date, text, text, uuid, uuid) from public, anon;
grant execute on function public.record_payment(uuid, integer, integer, public.payment_method, date, text, text, uuid, uuid) to authenticated;

-- Record an extra amount received against an existing payment.
create or replace function public.settle_payment(p_payment uuid, p_additional_sen integer, p_paid_at date default null)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare p public.payments%rowtype; v_new integer;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  if p.status = 'refunded' then raise exception 'not allowed: a refunded payment cannot be changed' using errcode = '22023'; end if;
  if p.status = 'paid' then raise exception 'not allowed: this payment is already fully paid' using errcode = '22023'; end if;
  if p_additional_sen is null or p_additional_sen <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  v_new := p.paid_sen + p_additional_sen;
  if v_new > p.amount_sen then raise exception 'invalid_amount: this would exceed the amount due' using errcode = '22023'; end if;
  update public.payments
     set paid_sen = v_new, status = case when v_new = amount_sen then 'paid' else 'partially_paid' end::public.payment_status,
         paid_at = coalesce(p_paid_at, (now() at time zone (select timezone from public.coach_settings))::date)
   where id = p_payment returning * into p;
  perform app_private.log_activity('payment.settled', 'payment', p.id, jsonb_build_object('added_sen', p_additional_sen, 'paid_sen', v_new));
  return p;
end $$;
revoke all on function public.settle_payment(uuid, integer, date) from public, anon;
grant execute on function public.settle_payment(uuid, integer, date) to authenticated;

-- Mark money as given back. Final: refunded payments never change again. Credits are NOT touched
-- automatically (adjust them explicitly if the refund cancels a package).
create or replace function public.refund_payment(p_payment uuid, p_note text default null)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare p public.payments%rowtype;
begin
  if not app_private.is_coach() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  if p.status = 'refunded' then return p; end if;
  if p.paid_sen = 0 then raise exception 'not allowed: nothing was received, so there is nothing to refund' using errcode = '22023'; end if;
  update public.payments set status = 'refunded',
         notes = left(concat_ws(E'\n', notes, 'Refund: ' || nullif(btrim(p_note), '')), 1000)
   where id = p_payment returning * into p;
  perform app_private.log_activity('payment.refunded', 'payment', p.id, jsonb_build_object('paid_sen', p.paid_sen));
  return p;
end $$;
revoke all on function public.refund_payment(uuid, text) from public, anon;
grant execute on function public.refund_payment(uuid, text) to authenticated;

-- =========================================================== drills
-- A client marks their OWN assigned drill complete (and may leave feedback). Nothing else is writable by them.
create or replace function public.complete_drill(p_client_drill uuid, p_feedback text default null)
returns public.client_drills language plpgsql security definer set search_path = '' as $$
declare d public.client_drills%rowtype;
begin
  if not app_private.is_active_client() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into d from public.client_drills where id = p_client_drill and client_id = auth.uid() for update;
  if not found then raise exception 'drill not found' using errcode = 'P0002'; end if;
  if d.status = 'completed' then return d; end if;          -- idempotent
  update public.client_drills set status = 'completed', completed_at = now(), client_feedback = nullif(btrim(p_feedback), '')
   where id = p_client_drill returning * into d;
  perform app_private.notify(app_private.coach_id(), 'drill_completed', 'Drill completed', 'A client completed an assigned drill.', 'client_drill', d.id);
  return d;
end $$;
revoke all on function public.complete_drill(uuid, text) from public, anon;
grant execute on function public.complete_drill(uuid, text) to authenticated;

-- Tell a client when a lesson report is published (audit + notification, once).
create or replace function app_private.lesson_published() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then
    perform app_private.notify(new.client_id, 'lesson_published', 'New lesson report', 'Your coach published a report for ' || app_private.fmt_time(new.lesson_at) || '.', 'lesson', new.id);
    perform app_private.log_activity('lesson.published', 'lesson', new.id, '{}'::jsonb);
  end if;
  return new;
end $$;
create trigger lessons_published after insert or update of published_at on public.lessons
  for each row execute function app_private.lesson_published();

-- Notify when a drill is assigned.
create or replace function app_private.drill_assigned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.notify(new.client_id, 'drill_assigned', 'New practice drill', 'Your coach assigned you a drill.', 'client_drill', new.id);
  return new;
end $$;
create trigger client_drills_assigned after insert on public.client_drills
  for each row execute function app_private.drill_assigned();
