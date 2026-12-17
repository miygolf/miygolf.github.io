-- Phase 2a: business tables. All money is integer sen (MYR 1.00 = 100 sen); never floating point.

create type public.booking_status as enum ('pending', 'confirmed', 'completed', 'cancelled', 'rejected', 'no_show');
create type public.booking_mode as enum ('instant', 'approval');            -- order matters: instant sorts first
create type public.lesson_payment_mode as enum ('package', 'pay_per_lesson');
create type public.change_request_kind as enum ('cancel', 'reschedule');
create type public.exception_kind as enum ('blocked', 'extra');
create type public.package_status as enum ('active', 'cancelled');
create type public.credit_txn_type as enum ('grant', 'reserve', 'release', 'consume', 'adjust');
create type public.payment_method as enum ('cash', 'bank_transfer', 'other');
create type public.payment_status as enum ('pending', 'paid', 'partially_paid', 'refunded');
create type public.drill_status as enum ('assigned', 'completed');
create type public.media_kind as enum ('video', 'photo');
create type public.media_view as enum ('front', 'down_the_line', 'other');

-- Append-only guard (ledger, audit log). The only allowed change is nulling the
-- actor column when a user is deleted (ON DELETE SET NULL).
create or replace function app_private.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and tg_argv[0] is not null
     and (to_jsonb(new) - tg_argv[0]) = (to_jsonb(old) - tg_argv[0])
     and to_jsonb(new) -> tg_argv[0] = 'null'::jsonb then
    return new;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
create trigger activity_logs_append_only before update or delete on public.activity_logs
  for each row execute function app_private.forbid_mutation('actor_id');

create or replace function app_private.coach_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where role = 'coach' limit 1
$$;

-- ------------------------------------------------------------ coach settings (singleton)
create table public.coach_settings (
  singleton boolean primary key default true check (singleton),
  display_name text not null default 'Iqbal Yusoff' check (char_length(display_name) between 1 and 120),
  bio text check (char_length(bio) <= 2000),
  contact_phone text check (char_length(contact_phone) <= 30),
  timezone text not null default 'Asia/Kuala_Lumpur',
  default_duration_minutes integer not null default 60 check (default_duration_minutes between 15 and 480),
  buffer_minutes integer not null default 30 check (buffer_minutes between 0 and 240),
  min_advance_hours integer not null default 12 check (min_advance_hours between 0 and 720),
  cancellation_notice_hours integer not null default 24 check (cancellation_notice_hours between 0 and 720),
  default_booking_mode public.booking_mode not null default 'approval',
  updated_at timestamptz not null default now()
);
insert into public.coach_settings (singleton) values (true);
create or replace function app_private.coach_settings_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'unknown time zone %', new.timezone using errcode = '22023';
  end if;
  return new;
end $$;
create trigger coach_settings_check before insert or update on public.coach_settings
  for each row execute function app_private.coach_settings_check();
create trigger coach_settings_updated_at before update on public.coach_settings
  for each row execute function app_private.set_updated_at();

-- ------------------------------------------------------------ locations and lesson types
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  address text check (char_length(address) <= 400),
  notes text check (char_length(notes) <= 1000),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index locations_name_uq on public.locations (lower(name));
create trigger locations_updated_at before update on public.locations for each row execute function app_private.set_updated_at();

create table public.lesson_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  duration_minutes integer not null check (duration_minutes between 15 and 480),
  price_sen integer not null default 0 check (price_sen >= 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index lesson_types_name_uq on public.lesson_types (lower(name));
create trigger lesson_types_updated_at before update on public.lesson_types for each row execute function app_private.set_updated_at();

-- ------------------------------------------------------------ availability
-- Weekly rule, local time in coach_settings.timezone. weekday: 0 = Sunday ... 6 = Saturday.
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  booking_mode public.booking_mode not null default 'approval',
  effective_from date,
  effective_until date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time),
  check (effective_until is null or effective_from is null or effective_until >= effective_from)
);
create index availability_rules_lookup on public.availability_rules (location_id, weekday) where active;
create trigger availability_rules_updated_at before update on public.availability_rules for each row execute function app_private.set_updated_at();

-- One-off changes: 'blocked' removes time (holiday, tournament), 'extra' opens time outside the weekly rules.
create table public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  kind public.exception_kind not null,
  location_id uuid references public.locations (id) on delete cascade,  -- null = all locations
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  booking_mode public.booking_mode not null default 'approval',
  reason text check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (kind = 'blocked' or location_id is not null)
);
create index availability_exceptions_range on public.availability_exceptions using gist (tstzrange(starts_at, ends_at));

-- ------------------------------------------------------------ packages and credits
create table public.packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  price_sen integer not null check (price_sen >= 0),
  total_credits integer not null check (total_credits between 1 and 1000),
  validity_days integer not null check (validity_days between 1 and 3650),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger packages_updated_at before update on public.packages for each row execute function app_private.set_updated_at();

-- A package bought by a client. Counters are maintained ONLY by app_private.apply_credit()
-- (which also writes the ledger); nobody can update this table directly.
create table public.client_packages (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete restrict,
  package_id uuid references public.packages (id) on delete set null,
  name text not null,                       -- snapshots: later edits to the catalogue never change history
  price_sen integer not null check (price_sen >= 0),
  total_credits integer not null default 0,
  reserved_credits integer not null default 0,
  used_credits integer not null default 0,
  purchased_at timestamptz not null default now(),
  expires_at timestamptz,
  status public.package_status not null default 'active',
  cancelled_reason text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint credits_never_negative check (total_credits >= 0 and reserved_credits >= 0 and used_credits >= 0),
  constraint credits_never_overbooked check (reserved_credits + used_credits <= total_credits)
);
create index client_packages_client_idx on public.client_packages (client_id, status);
create trigger client_packages_updated_at before update on public.client_packages for each row execute function app_private.set_updated_at();

-- ------------------------------------------------------------ bookings
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete restrict,
  lesson_type_id uuid not null references public.lesson_types (id) on delete restrict,
  location_id uuid not null references public.locations (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_minutes integer not null,
  buffer_minutes integer not null default 0 check (buffer_minutes >= 0),
  status public.booking_status not null default 'pending',
  booking_mode public.booking_mode not null,
  payment_mode public.lesson_payment_mode not null default 'pay_per_lesson',
  client_package_id uuid references public.client_packages (id) on delete restrict,
  client_notes text check (char_length(client_notes) <= 1000),
  decision_reason text check (char_length(decision_reason) <= 500),   -- shown to the client (reject / cancel reason)
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  change_request public.change_request_kind,
  change_request_note text check (char_length(change_request_note) <= 500),
  change_requested_start timestamptz,
  change_requested_at timestamptz,
  blocked_range tstzrange not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create or replace function app_private.bookings_set_range() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.blocked_range := tstzrange(new.starts_at, new.ends_at + make_interval(mins => new.buffer_minutes), '[)');
  return new;
end $$;
create trigger bookings_set_range before insert or update of starts_at, ends_at, buffer_minutes on public.bookings
  for each row execute function app_private.bookings_set_range();
create trigger bookings_updated_at before update on public.bookings for each row execute function app_private.set_updated_at();

-- DATABASE-LEVEL double-booking protection: two held slots (confirmed / completed / no-show),
-- including their buffer, can never overlap, whatever the application does.
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (blocked_range with &&) where (status in ('confirmed', 'completed', 'no_show'));
create unique index bookings_client_slot_uq on public.bookings (client_id, starts_at) where status in ('pending', 'confirmed');
create index bookings_client_idx on public.bookings (client_id, starts_at desc);
create index bookings_status_idx on public.bookings (status, starts_at);
create index bookings_range_idx on public.bookings using gist (blocked_range);

-- ------------------------------------------------------------ credit ledger (append-only)
create table public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  client_package_id uuid not null references public.client_packages (id) on delete restrict,
  client_id uuid not null references public.profiles (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete restrict,
  type public.credit_txn_type not null,
  delta_total integer not null default 0,
  delta_reserved integer not null default 0,
  delta_used integer not null default 0,
  available_after integer not null check (available_after >= 0),
  note text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
-- Idempotency: a booking can be reserved, released and consumed at most once each,
-- so retries and double clicks can never deduct twice.
create unique index credit_txn_once_per_booking on public.credit_transactions (booking_id, type)
  where type in ('reserve', 'release', 'consume');
create index credit_txn_package_idx on public.credit_transactions (client_package_id, created_at);
create trigger credit_txn_append_only before update or delete on public.credit_transactions
  for each row execute function app_private.forbid_mutation('created_by');

-- ------------------------------------------------------------ payments (manual records)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete restrict,
  client_package_id uuid references public.client_packages (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete restrict,
  amount_sen integer not null check (amount_sen > 0),           -- amount due
  paid_sen integer not null default 0 check (paid_sen >= 0),     -- amount actually received
  method public.payment_method not null,
  status public.payment_status not null default 'pending',
  reference text check (char_length(reference) <= 120),
  paid_at date,
  notes text check (char_length(notes) <= 1000),
  -- Entered by hand by the coach. The portal never verifies against a bank.
  source text not null default 'manual_entry' check (source = 'manual_entry'),
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (paid_sen <= amount_sen),
  check ((status = 'pending' and paid_sen = 0)
      or (status = 'paid' and paid_sen = amount_sen)
      or (status = 'partially_paid' and paid_sen > 0 and paid_sen < amount_sen)
      or status = 'refunded')
);
create index payments_client_idx on public.payments (client_id, created_at desc);
create trigger payments_updated_at before update on public.payments for each row execute function app_private.set_updated_at();

-- ------------------------------------------------------------ lessons (reports)
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete restrict,
  booking_id uuid unique references public.bookings (id) on delete restrict,
  lesson_at timestamptz not null,
  location_id uuid references public.locations (id) on delete set null,
  duration_minutes integer check (duration_minutes between 1 and 600),
  -- Everything below is visible to the client once published_at is set.
  technical_observations text check (char_length(technical_observations) <= 5000),
  strengths text check (char_length(strengths) <= 3000),
  improvement_areas text check (char_length(improvement_areas) <= 3000),
  next_session_goals text check (char_length(next_session_goals) <= 3000),
  published_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lessons_client_idx on public.lessons (client_id, lesson_at desc);
create trigger lessons_updated_at before update on public.lessons for each row execute function app_private.set_updated_at();

create or replace function app_private.lessons_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.booking_id is not null and not exists (select 1 from public.bookings b where b.id = new.booking_id and b.client_id = new.client_id) then
    raise exception 'lesson client does not match its booking' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger lessons_check before insert or update of client_id, booking_id on public.lessons
  for each row execute function app_private.lessons_check();

-- Coach-only text lives in its own tables: row-level security cannot hide a single column,
-- so a client-readable row must never hold private notes.
create table public.lesson_private_notes (
  lesson_id uuid primary key references public.lessons (id) on delete cascade,
  notes text not null check (char_length(notes) <= 5000),
  updated_at timestamptz not null default now()
);
create trigger lesson_private_notes_updated_at before update on public.lesson_private_notes for each row execute function app_private.set_updated_at();

create table public.client_coach_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  note text not null check (char_length(note) between 1 and 5000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index client_coach_notes_idx on public.client_coach_notes (client_id, created_at desc);

create table public.lesson_media (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete restrict,
  kind public.media_kind not null,
  view_label public.media_view not null default 'other',
  storage_path text not null unique check (char_length(storage_path) <= 400),
  mime_type text not null check (mime_type in ('video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 524288000),
  caption text check (char_length(caption) <= 300),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'video' and mime_type like 'video/%') or (kind = 'photo' and mime_type like 'image/%'))
);
create index lesson_media_lesson_idx on public.lesson_media (lesson_id);
create or replace function app_private.lesson_media_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.lessons l where l.id = new.lesson_id and l.client_id = new.client_id) then
    raise exception 'media client does not match its lesson' using errcode = '23514';
  end if;
  -- Storage convention: <client_id>/<lesson_id>/<file>
  if split_part(new.storage_path, '/', 1) <> new.client_id::text or split_part(new.storage_path, '/', 2) <> new.lesson_id::text then
    raise exception 'storage path must be <client>/<lesson>/<file>' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger lesson_media_check before insert or update of lesson_id, client_id, storage_path on public.lesson_media
  for each row execute function app_private.lesson_media_check();

-- ------------------------------------------------------------ drills
create table public.drills (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  description text check (char_length(description) <= 2000),
  instructions text check (char_length(instructions) <= 5000),
  repetitions integer check (repetitions between 1 and 10000),
  duration_minutes integer check (duration_minutes between 1 and 600),
  video_path text check (char_length(video_path) <= 400),   -- private storage path, optional
  active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger drills_updated_at before update on public.drills for each row execute function app_private.set_updated_at();

create table public.client_drills (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  drill_id uuid not null references public.drills (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  due_date date,
  status public.drill_status not null default 'assigned',
  completed_at timestamptz,
  client_feedback text check (char_length(client_feedback) <= 1000),
  coach_note text check (char_length(coach_note) <= 1000),
  assigned_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null))
);
create index client_drills_client_idx on public.client_drills (client_id, status, due_date);
create trigger client_drills_updated_at before update on public.client_drills for each row execute function app_private.set_updated_at();

-- ------------------------------------------------------------ notifications
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (char_length(type) <= 60),
  title text not null check (char_length(title) <= 160),
  body text check (char_length(body) <= 500),
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create or replace function app_private.notify(p_user uuid, p_type text, p_title text, p_body text, p_entity_type text default null, p_entity_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, title, body, entity_type, entity_id)
  select p_user, p_type, p_title, p_body, p_entity_type, p_entity_id where p_user is not null
$$;
revoke all on function app_private.notify(uuid, text, text, text, text, uuid) from public;
