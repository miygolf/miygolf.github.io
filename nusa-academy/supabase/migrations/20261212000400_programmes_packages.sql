-- =============================================================================
-- NUSA Golf Academy · Migration 0004 · Programmes, packages, purchases and the
-- lesson-credit ledger.
-- =============================================================================

create table public.programmes (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (char_length(name) between 2 and 120),
  slug                     text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description              text,
  category                 public.programme_category not null,
  audience                 public.audience not null default 'all',
  nusa_focus               public.nusa_stage,          -- optional: stage this programme centres on
  default_duration_minutes integer not null default 60 check (default_duration_minutes between 15 and 480),
  max_participants         integer not null default 1 check (max_participants between 1 and 50),
  base_price_myr           numeric(10, 2) check (base_price_myr is null or base_price_myr >= 0),
  auto_booking_enabled     boolean not null default true,
  is_active                boolean not null default true,
  sort_order               smallint not null default 100,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create trigger programmes_updated_at before update on public.programmes
  for each row execute function app_private.set_updated_at();

-- Programme availability and pricing per location.
create table public.programme_locations (
  programme_id uuid not null references public.programmes (id) on delete cascade,
  location_id  uuid not null references public.locations (id) on delete cascade,
  price_myr    numeric(10, 2) check (price_myr is null or price_myr >= 0),  -- null = programme base price
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (programme_id, location_id)
);
create index programme_locations_location_idx on public.programme_locations (location_id);
create trigger programme_locations_updated_at before update on public.programme_locations
  for each row execute function app_private.set_updated_at();

create table public.packages (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 2 and 120),
  description     text,
  audience        public.audience not null default 'all',
  price_myr       numeric(10, 2) not null check (price_myr >= 0),
  credits         integer not null check (credits between 1 and 500),
  validity_days   integer not null check (validity_days between 1 and 1095),  -- package duration
  sale_ends_on    date,                                                       -- optional last day it can be sold
  is_transferable boolean not null default false,
  transfer_rules  text,
  is_active       boolean not null default true,
  sort_order      smallint not null default 100,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger packages_updated_at before update on public.packages
  for each row execute function app_private.set_updated_at();

-- Eligibility. No rows = valid for every programme / location.
create table public.package_programmes (
  package_id   uuid not null references public.packages (id) on delete cascade,
  programme_id uuid not null references public.programmes (id) on delete cascade,
  primary key (package_id, programme_id)
);
create table public.package_locations (
  package_id  uuid not null references public.packages (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  primary key (package_id, location_id)
);
create index package_programmes_programme_idx on public.package_programmes (programme_id);
create index package_locations_location_idx on public.package_locations (location_id);

create table public.package_purchases (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.students (id) on delete restrict,
  package_id    uuid not null references public.packages (id) on delete restrict,
  package_name  text not null,                                    -- snapshot
  price_myr     numeric(10, 2) not null check (price_myr >= 0),   -- snapshot (after discounts)
  credits_total integer not null check (credits_total > 0),       -- snapshot
  starts_at     timestamptz,                                      -- set on activation
  expires_at    timestamptz,
  status        public.purchase_status not null default 'pending_payment',
  notes         text,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (expires_at is null or starts_at is null or expires_at > starts_at),
  check (status = 'pending_payment' or starts_at is not null)
);
create index package_purchases_student_idx on public.package_purchases (student_id, status);
create index package_purchases_expiry_idx on public.package_purchases (expires_at) where status = 'active';
create trigger package_purchases_updated_at before update on public.package_purchases
  for each row execute function app_private.set_updated_at();

-- Append-only credit ledger. Balance = SUM(credits). Never edited in place.
create table public.credit_ledger (
  id                  uuid primary key default gen_random_uuid(),
  package_purchase_id uuid not null references public.package_purchases (id) on delete restrict,
  booking_id          uuid,   -- FK added in 0005
  entry_type          public.credit_entry_type not null,
  credits             integer not null check (credits <> 0),
  reason              text,
  performed_by        uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (
    (entry_type in ('purchase', 'extension', 'transfer_in', 'lesson_reversal') and credits > 0)
    or (entry_type in ('lesson_deduction', 'refund', 'expiry', 'transfer_out') and credits < 0)
    or entry_type = 'adjustment'
  ),
  check (entry_type not in ('adjustment', 'refund', 'transfer_in', 'transfer_out') or reason is not null)
);
create index credit_ledger_purchase_idx on public.credit_ledger (package_purchase_id, created_at);
-- A booking can only be deducted once (reversal entries are separate rows).
create unique index credit_ledger_one_deduction_per_booking
  on public.credit_ledger (booking_id) where entry_type = 'lesson_deduction';

-- Derived balances. security_invoker: callers only see rows RLS allows them to see.
create view public.package_balances
with (security_invoker = true) as
select
  pp.id                       as package_purchase_id,
  pp.student_id,
  pp.package_id,
  pp.package_name,
  pp.status,
  pp.starts_at,
  pp.expires_at,
  pp.credits_total,
  coalesce(sum(-cl.credits) filter (where cl.entry_type = 'lesson_deduction'), 0)
    - coalesce(sum(cl.credits) filter (where cl.entry_type = 'lesson_reversal'), 0) as credits_used,
  coalesce(sum(-cl.credits) filter (where cl.entry_type = 'expiry'), 0)            as credits_expired,
  coalesce(sum(cl.credits) filter (where cl.entry_type in ('adjustment', 'extension', 'transfer_in', 'transfer_out', 'refund')), 0) as credits_adjusted,
  coalesce(sum(cl.credits), 0)                                                     as credits_remaining
from public.package_purchases pp
left join public.credit_ledger cl on cl.package_purchase_id = pp.id
group by pp.id;
