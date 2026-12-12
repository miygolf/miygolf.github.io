-- =============================================================================
-- NUSA Golf Academy · Migration 0008 · Coach remuneration and notifications.
-- No commission rate is hard-coded: every rate lives in coach_pay_rules.
-- =============================================================================

create table public.coach_pay_rules (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid references public.coaches (id) on delete cascade,        -- null = academy default
  programme_id   uuid references public.programmes (id) on delete cascade,     -- null = any programme
  location_id    uuid references public.locations (id) on delete cascade,      -- null = any location
  rule_type      public.pay_rule_type not null,
  amount_myr     numeric(10, 2) check (amount_myr is null or amount_myr >= 0),
  percentage     numeric(5, 2) check (percentage is null or percentage between 0 and 100),
  description    text,
  priority       smallint not null default 100,  -- lower wins when several rules match
  effective_from date not null default current_date,
  effective_to   date,
  approved_by    uuid references public.profiles (id) on delete set null,
  approved_at    timestamptz,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from),
  check (
    (rule_type = 'percentage' and percentage is not null)
    or (rule_type in ('per_lesson_fixed', 'hourly', 'group_per_session', 'group_per_student') and amount_myr is not null)
    or (rule_type = 'custom' and description is not null)
  )
);
create index coach_pay_rules_lookup_idx on public.coach_pay_rules (coach_id, programme_id, location_id) where is_active;
create trigger coach_pay_rules_updated_at before update on public.coach_pay_rules
  for each row execute function app_private.set_updated_at();

create table public.coach_statements (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches (id) on delete restrict,
  period_month date not null check (extract(day from period_month) = 1),
  total_myr    numeric(12, 2) not null default 0,
  lesson_count integer not null default 0,
  status       public.statement_status not null default 'draft',
  approved_by  uuid references public.profiles (id) on delete set null,
  approved_at  timestamptz,
  paid_at      timestamptz,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (coach_id, period_month)
);
create trigger coach_statements_updated_at before update on public.coach_statements
  for each row execute function app_private.set_updated_at();

create table public.coach_earnings (
  id            uuid primary key default gen_random_uuid(),
  coach_id      uuid not null references public.coaches (id) on delete restrict,
  session_id    uuid not null references public.lesson_sessions (id) on delete restrict,
  booking_id    uuid references public.bookings (id) on delete restrict,   -- per-student rules
  rule_id       uuid references public.coach_pay_rules (id) on delete set null,
  statement_id  uuid references public.coach_statements (id) on delete set null,
  period_month  date not null check (extract(day from period_month) = 1),
  basis_myr     numeric(10, 2),            -- lesson value the % was applied to
  amount_myr    numeric(10, 2) not null check (amount_myr >= 0),
  calculation   text,                      -- human-readable, e.g. "70% × RM 250"
  status        public.earning_status not null default 'pending',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- One earning line per session (or per booking for per-student rules).
create unique index coach_earnings_unique_line
  on public.coach_earnings (coach_id, session_id, coalesce(booking_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status <> 'void';
create index coach_earnings_period_idx on public.coach_earnings (coach_id, period_month);
create trigger coach_earnings_updated_at before update on public.coach_earnings
  for each row execute function app_private.set_updated_at();

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  type         public.notification_type not null,
  title        text not null check (char_length(title) <= 160),
  body         text check (char_length(body) <= 1000),
  link         text check (link is null or link ~ '^/'),   -- in-app path only
  data         jsonb not null default '{}'::jsonb,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;

-- Delivery queue for email / WhatsApp / push. Only the service role touches it.
create table public.notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id) on delete cascade,
  channel         public.delivery_channel not null,
  status          public.delivery_status not null default 'pending',
  attempts        smallint not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (notification_id, channel)
);
create index notification_outbox_pending_idx on public.notification_outbox (next_attempt_at) where status = 'pending';
create trigger notification_outbox_updated_at before update on public.notification_outbox
  for each row execute function app_private.set_updated_at();

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://'),
  p256dh     text not null,
  auth_key   text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index push_subscriptions_profile_idx on public.push_subscriptions (profile_id);
create trigger push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function app_private.set_updated_at();
