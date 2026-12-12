-- =============================================================================
-- NUSA Golf Academy · Migration 0006 · Payments and refunds (MYR).
-- A submitted receipt is NOT a payment: status starts at 'submitted' and only
-- staff with payments.verify (or a verified gateway webhook) can move it on.
-- =============================================================================

create table public.payment_methods (
  id                 uuid primary key default gen_random_uuid(),
  key                text not null unique check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name               text not null,
  instructions       text,                    -- e.g. bank account details shown to payers
  requires_reference boolean not null default false,
  requires_receipt   boolean not null default false,
  is_online          boolean not null default false,  -- gateway-backed
  is_active          boolean not null default true,
  sort_order         smallint not null default 100,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger payment_methods_updated_at before update on public.payment_methods
  for each row execute function app_private.set_updated_at();

insert into public.payment_methods (key, name, requires_reference, requires_receipt, is_online, sort_order) values
  ('cash',          'Cash',                         false, false, false, 1),
  ('bank_transfer', 'Bank transfer / DuitNow',      true,  true,  false, 2),
  ('online',        'Online payment (FPX / card)',  true,  false, true,  3),
  ('other',         'Other',                        false, false, false, 9);

create sequence public.receipt_number_seq start 1001;

create table public.payments (
  id                     uuid primary key default gen_random_uuid(),
  student_id             uuid not null references public.students (id) on delete restrict,
  package_purchase_id    uuid references public.package_purchases (id) on delete restrict,
  booking_id             uuid references public.bookings (id) on delete restrict,  -- pay-per-lesson
  method_id              uuid not null references public.payment_methods (id) on delete restrict,
  amount_myr             numeric(10, 2) not null check (amount_myr > 0 and amount_myr < 1000000),
  currency               text not null default 'MYR' check (currency = 'MYR'),
  status                 public.payment_status not null default 'submitted',
  reference              text check (char_length(reference) <= 120),
  receipt_path           text,              -- uploaded proof, private bucket
  paid_at                timestamptz,       -- when the payer says they paid
  submitted_by           uuid references public.profiles (id) on delete set null,
  verified_by            uuid references public.profiles (id) on delete set null,
  verified_at            timestamptz,
  rejection_reason       text,
  receipt_number         text unique,       -- issued only on verification
  gateway                text,              -- future: billplz / toyyibpay / ipay88 …
  gateway_transaction_id text,
  gateway_payload        jsonb,
  notes                  text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (status not in ('verified', 'refunded', 'partially_refunded') or (verified_at is not null and receipt_number is not null)),
  check (status <> 'rejected' or rejection_reason is not null),
  unique (gateway, gateway_transaction_id)
);
create index payments_student_idx on public.payments (student_id, created_at desc);
create index payments_purchase_idx on public.payments (package_purchase_id);
create index payments_status_idx on public.payments (status, created_at desc);
create index payments_verified_idx on public.payments (verified_at) where status in ('verified', 'partially_refunded');
create trigger payments_updated_at before update on public.payments
  for each row execute function app_private.set_updated_at();

create table public.refunds (
  id               uuid primary key default gen_random_uuid(),
  payment_id       uuid not null references public.payments (id) on delete restrict,
  amount_myr       numeric(10, 2) not null check (amount_myr > 0),
  reason           text not null,
  status           public.refund_status not null default 'requested',
  credits_reversed integer not null default 0 check (credits_reversed >= 0),
  method_id        uuid references public.payment_methods (id) on delete restrict,
  reference        text,
  requested_by     uuid references public.profiles (id) on delete set null,
  approved_by      uuid references public.profiles (id) on delete set null,
  processed_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index refunds_payment_idx on public.refunds (payment_id);
create trigger refunds_updated_at before update on public.refunds
  for each row execute function app_private.set_updated_at();

-- Refunds may never exceed the payment.
create or replace function app_private.check_refund_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid numeric(10, 2);
  v_refunded numeric(10, 2);
begin
  select amount_myr into v_paid from public.payments where id = new.payment_id for update;
  select coalesce(sum(amount_myr), 0) into v_refunded
  from public.refunds
  where payment_id = new.payment_id and status in ('requested', 'approved', 'processed') and id <> new.id;
  if new.status in ('requested', 'approved', 'processed') and v_refunded + new.amount_myr > v_paid then
    raise exception 'Refund exceeds the amount paid' using errcode = 'P0001', hint = 'REFUND_EXCEEDS_PAYMENT';
  end if;
  return new;
end;
$$;
create trigger refunds_check_total before insert or update of amount_myr, status on public.refunds
  for each row execute function app_private.check_refund_total();

-- Outstanding balance per purchase (security_invoker → RLS of the caller applies).
create view public.purchase_balances
with (security_invoker = true) as
select
  pp.id         as package_purchase_id,
  pp.student_id,
  pp.price_myr,
  coalesce(sum(p.amount_myr) filter (where p.status in ('verified', 'partially_refunded', 'refunded')), 0) as paid_myr,
  coalesce((select sum(r.amount_myr) from public.refunds r
            join public.payments p2 on p2.id = r.payment_id
            where p2.package_purchase_id = pp.id and r.status = 'processed'), 0)                      as refunded_myr,
  pp.price_myr - coalesce(sum(p.amount_myr) filter (where p.status in ('verified', 'partially_refunded', 'refunded')), 0) as outstanding_myr
from public.package_purchases pp
left join public.payments p on p.package_purchase_id = pp.id
group by pp.id;
