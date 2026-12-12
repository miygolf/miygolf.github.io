-- =============================================================================
-- NUSA Golf Academy · Migration 0003 · Locations, coaches, students, parents,
-- availability.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Locations
-- -----------------------------------------------------------------------------
create table public.locations (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (char_length(name) between 2 and 120),
  slug                    text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description             text,
  address_line1           text not null,
  address_line2           text,
  postcode                text check (postcode is null or postcode ~ '^[0-9]{5}$'),
  city                    text not null,
  state                   text not null,
  country                 text not null default 'Malaysia',
  latitude                numeric(9, 6) check (latitude between -90 and 90),
  longitude               numeric(9, 6) check (longitude between -180 and 180),
  phone                   text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  email                   text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  whatsapp                text check (whatsapp is null or whatsapp ~ '^\+?[0-9]{8,15}$'),
  timezone                text not null default 'Asia/Kuala_Lumpur',
  max_concurrent_sessions integer check (max_concurrent_sessions is null or max_concurrent_sessions > 0),
  auto_booking_enabled    boolean not null default true,
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
comment on column public.locations.max_concurrent_sessions is
  'Location-specific lesson capacity: how many lessons may run at the same time. NULL = no limit.';
create index locations_active_idx on public.locations (is_active);
create trigger locations_updated_at before update on public.locations
  for each row execute function app_private.set_updated_at();

create table public.location_operating_hours (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),  -- 0 = Sunday
  opens_at    time not null,
  closes_at   time not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (closes_at > opens_at),
  unique (location_id, weekday, opens_at)
);
create trigger location_operating_hours_updated_at before update on public.location_operating_hours
  for each row execute function app_private.set_updated_at();

create table public.location_closures (
  id          uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id) on delete cascade,
  starts_on   date not null,
  ends_on     date not null,
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index location_closures_location_idx on public.location_closures (location_id, starts_on);
create trigger location_closures_updated_at before update on public.location_closures
  for each row execute function app_private.set_updated_at();

create table public.location_facilities (
  id            uuid primary key default gen_random_uuid(),
  location_id   uuid not null references public.locations (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  facility_type public.facility_type not null,
  capacity      integer not null default 1 check (capacity > 0),
  is_bookable   boolean not null default false,
  is_active     boolean not null default true,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (location_id, name)
);
comment on column public.location_facilities.is_bookable is
  'TRUE = exclusive resource (e.g. simulator bay). Only one lesson may use it at a time (enforced by exclusion constraint).';
create trigger location_facilities_updated_at before update on public.location_facilities
  for each row execute function app_private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Coaches
-- -----------------------------------------------------------------------------
create table public.coaches (
  id                      uuid primary key default gen_random_uuid(),
  profile_id              uuid not null unique references public.profiles (id) on delete restrict,
  display_name            text not null check (char_length(display_name) between 2 and 80),
  title                   text,                 -- e.g. "Head Coach"
  bio                     text check (char_length(bio) <= 2000),
  photo_path              text,
  specialties             text[] not null default '{}',
  certifications          text,
  default_lesson_minutes  integer not null default 60 check (default_lesson_minutes between 15 and 480),
  auto_booking_enabled    boolean not null default true,
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index coaches_active_idx on public.coaches (is_active);
create trigger coaches_updated_at before update on public.coaches
  for each row execute function app_private.set_updated_at();

create table public.coach_locations (
  coach_id    uuid not null references public.coaches (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  is_primary  boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (coach_id, location_id)
);
create index coach_locations_location_idx on public.coach_locations (location_id);

-- Weekly recurring availability, per location.
create table public.coach_availability (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid not null references public.coaches (id) on delete cascade,
  location_id    uuid not null references public.locations (id) on delete cascade,
  weekday        smallint not null check (weekday between 0 and 6),
  start_time     time not null,
  end_time       time not null,
  effective_from date not null default current_date,
  effective_to   date,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (end_time > start_time),
  check (effective_to is null or effective_to >= effective_from),
  foreign key (coach_id, location_id) references public.coach_locations (coach_id, location_id) on delete cascade
);
create index coach_availability_lookup_idx on public.coach_availability (coach_id, weekday) where is_active;
create index coach_availability_location_idx on public.coach_availability (location_id, weekday) where is_active;
create trigger coach_availability_updated_at before update on public.coach_availability
  for each row execute function app_private.set_updated_at();

-- One-off unavailability (leave, tournaments, sick days).
create table public.coach_time_off (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches (id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  period     tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  reason     text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index coach_time_off_period_idx on public.coach_time_off using gist (coach_id, period);
create trigger coach_time_off_updated_at before update on public.coach_time_off
  for each row execute function app_private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Students, parents, links
-- -----------------------------------------------------------------------------
create table public.students (
  id                      uuid primary key default gen_random_uuid(),
  profile_id              uuid unique references public.profiles (id) on delete set null, -- null for juniors without own login
  first_name              text not null check (char_length(first_name) between 1 and 60),
  last_name               text not null default '' check (char_length(last_name) <= 60),
  date_of_birth           date check (date_of_birth is null or date_of_birth between '1900-01-01' and current_date),
  gender                  text check (gender is null or gender in ('female', 'male', 'prefer_not_to_say')),
  is_junior               boolean not null default false,
  experience_level        public.experience_level not null default 'new_to_golf',
  handicap                numeric(4, 1) check (handicap is null or handicap between -10 and 54),
  goals                   text check (char_length(goals) <= 2000),
  learning_preferences    text check (char_length(learning_preferences) <= 2000),
  medical_notes           text check (char_length(medical_notes) <= 2000),
  emergency_contact_name  text,
  emergency_contact_phone text check (emergency_contact_phone is null or emergency_contact_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  home_location_id        uuid references public.locations (id) on delete set null,
  status                  public.student_status not null default 'active',
  created_by              uuid references public.profiles (id) on delete set null,
  archived_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index students_status_idx on public.students (status);
create index students_name_idx on public.students (lower(first_name), lower(last_name));
create index students_home_location_idx on public.students (home_location_id);
create trigger students_updated_at before update on public.students
  for each row execute function app_private.set_updated_at();

create table public.parents (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger parents_updated_at before update on public.parents
  for each row execute function app_private.set_updated_at();

create table public.parent_students (
  parent_id          uuid not null references public.parents (id) on delete cascade,
  student_id         uuid not null references public.students (id) on delete cascade,
  relationship       public.guardian_relationship not null default 'guardian',
  is_primary_contact boolean not null default true,
  can_book           boolean not null default true,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  primary key (parent_id, student_id)
);
create index parent_students_student_idx on public.parent_students (student_id);

create table public.student_coaches (
  student_id  uuid not null references public.students (id) on delete cascade,
  coach_id    uuid not null references public.coaches (id) on delete cascade,
  is_primary  boolean not null default true,
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (student_id, coach_id)
);
create index student_coaches_coach_idx on public.student_coaches (coach_id);
create unique index student_coaches_one_primary_idx on public.student_coaches (student_id) where is_primary;

-- Consent may concern a junior student (guardian consent).
alter table public.consent_records
  add column student_id uuid references public.students (id) on delete cascade;
create index consent_records_student_idx on public.consent_records (student_id, consent_type);
