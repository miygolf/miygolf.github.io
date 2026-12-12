-- =============================================================================
-- NUSA Golf Academy · Migration 0002 · Identity, roles, permissions, consent,
-- audit log and system settings.
-- =============================================================================

-- Profiles: one per auth user.
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  full_name          text not null default '' check (char_length(full_name) <= 120),
  email              text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone              text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  avatar_path        text,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'ms')),
  status             public.profile_status not null default 'active',
  last_seen_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index profiles_email_idx on public.profiles (lower(email));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function app_private.set_updated_at();

-- Roles: system roles are seeded; Super Admin may add custom roles later.
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name        text not null,
  description text,
  is_system   boolean not null default false,
  sort_order  smallint not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger roles_updated_at before update on public.roles
  for each row execute function app_private.set_updated_at();

-- Permission catalogue.
create table public.permissions (
  key         text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module      text not null,
  name        text not null,
  description text,
  sort_order  smallint not null default 100,
  created_at  timestamptz not null default now()
);

create table public.role_permissions (
  role_id        uuid not null references public.roles (id) on delete cascade,
  permission_key text not null references public.permissions (key) on delete cascade,
  granted_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (role_id, permission_key)
);
create index role_permissions_permission_idx on public.role_permissions (permission_key);

create table public.user_roles (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role_id    uuid not null references public.roles (id) on delete restrict,
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);
create index user_roles_role_idx on public.user_roles (role_id);

-- Consent (PDPA). student_id is added in 0003 once students exists.
create table public.consent_records (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.profiles (id) on delete cascade,
  consent_type   public.consent_type not null,
  policy_version text not null check (char_length(policy_version) between 1 and 20),
  granted_at     timestamptz not null default now(),
  withdrawn_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (withdrawn_at is null or withdrawn_at >= granted_at)
);
create index consent_records_profile_idx on public.consent_records (profile_id, consent_type);
create trigger consent_records_updated_at before update on public.consent_records
  for each row execute function app_private.set_updated_at();

-- Audit log: append-only, written by triggers.
create table public.audit_logs (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references public.profiles (id) on delete set null,
  action     text not null,
  table_name text not null,
  record_id  uuid,
  old_data   jsonb,
  new_data   jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_table_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

-- System settings: key/value configuration editable by Super Admin.
create table public.system_settings (
  key         text primary key check (key ~ '^[a-z][a-z0-9_.]{1,60}$'),
  value       jsonb not null,
  description text,
  is_public   boolean not null default false,  -- readable by every signed-in user
  updated_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger system_settings_updated_at before update on public.system_settings
  for each row execute function app_private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Reference data (required in every environment, not sample data).
-- -----------------------------------------------------------------------------
insert into public.roles (key, name, description, is_system, sort_order) values
  ('super_admin', 'Super Admin', 'Full system access, including roles, permissions and configuration.', true, 1),
  ('manager',     'Manager',     'Runs day-to-day academy operations. Permissions configurable by Super Admin.', true, 2),
  ('coach',       'Coach',       'Teaches assigned students, records coaching and manages own schedule.', true, 3),
  ('student',     'Student',     'Books lessons, follows coaching feedback and practice.', true, 4),
  ('parent',      'Parent / Guardian', 'Manages linked junior students.', true, 5);

insert into public.permissions (key, module, name, description, sort_order) values
  ('users.view',            'Users',       'View users',                 'See all user accounts and their roles.', 10),
  ('users.manage',          'Users',       'Manage users',               'Invite users, grant/revoke Coach, Student and Parent roles, suspend accounts.', 11),
  ('audit.view',            'Users',       'View audit log',             'Read the audit trail.', 12),
  ('settings.manage',       'System',      'Manage settings',            'Change academy-wide configuration.', 20),
  ('students.view',         'Students',    'View all students',          'See every student profile.', 30),
  ('students.manage',       'Students',    'Manage students',            'Create, edit, archive students and link parents/coaches.', 31),
  ('coaches.view',          'Coaches',     'View all coaches',           'See coach records and assignments.', 40),
  ('coaches.manage',        'Coaches',     'Manage coaches',             'Edit coach records and locations.', 41),
  ('locations.manage',      'Locations',   'Manage locations',           'Create and edit locations, hours, facilities and closures.', 50),
  ('programmes.manage',     'Programmes',  'Manage programmes',          'Create and edit programmes and location pricing.', 60),
  ('schedules.manage',      'Schedules',   'Manage schedules',           'Edit any coach availability, time off and sessions.', 70),
  ('availability.manage_own','Schedules',  'Manage own availability',    'Coach edits their own availability and time off.', 71),
  ('bookings.view_all',     'Bookings',    'View all bookings',          'See every booking at every location.', 80),
  ('bookings.approve',      'Bookings',    'Approve bookings',           'Approve or reject any booking request.', 81),
  ('bookings.approve_own',  'Bookings',    'Approve own bookings',       'Coach approves or rejects requests for their own lessons.', 82),
  ('bookings.manage',       'Bookings',    'Manage bookings',            'Create, move and cancel any booking, overriding policy.', 83),
  ('attendance.manage',     'Bookings',    'Manage attendance',          'Mark or correct attendance for any lesson.', 84),
  ('packages.view',         'Packages',    'View packages & balances',   'See every package purchase and credit balance.', 90),
  ('packages.manage',       'Packages',    'Manage packages',            'Create packages, sell packages, extend expiry.', 91),
  ('credits.adjust',        'Packages',    'Adjust credits',             'Add or remove lesson credits with a reason.', 92),
  ('payments.view',         'Payments',    'View payments',              'See all payment records.', 100),
  ('payments.verify',       'Payments',    'Verify payments',            'Verify or reject submitted payments and issue receipts.', 101),
  ('payments.manage',       'Payments',    'Manage payments',            'Record payments and manage payment methods.', 102),
  ('refunds.manage',        'Payments',    'Manage refunds',             'Approve and record refunds.', 103),
  ('finance.view',          'Finance',     'View financial reports',     'Academy revenue, outstanding balances, revenue by coach/location.', 110),
  ('reports.generate',      'Finance',     'Generate reports',           'Generate and export academy reports.', 111),
  ('coach_pay.manage',      'Finance',     'Manage coach remuneration',  'Edit pay rules, approve earnings and statements.', 112),
  ('coaching.view_all',     'Coaching',    'View all coaching records',  'Read every lesson note, assessment and video.', 120),
  ('coaching.manage',       'Coaching',    'Manage coaching records',    'Edit any coaching record.', 121),
  ('drills.manage',         'Coaching',    'Manage drill library',       'Edit or retire any drill in the academy library.', 122),
  ('notifications.send',    'System',      'Send announcements',         'Send in-app announcements to users.', 130);

-- Default role permissions. Super Admin has every permission implicitly.
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key = any (array[
  'users.view', 'students.view', 'students.manage', 'coaches.view', 'coaches.manage',
  'locations.manage', 'schedules.manage', 'bookings.view_all', 'bookings.approve',
  'bookings.manage', 'attendance.manage', 'packages.view', 'packages.manage',
  'payments.view', 'payments.verify', 'payments.manage', 'finance.view',
  'reports.generate', 'coaching.view_all', 'drills.manage', 'notifications.send'])
where r.key = 'manager';

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key = any (array['availability.manage_own', 'bookings.approve_own'])
where r.key = 'coach';

insert into public.system_settings (key, value, description, is_public) values
  ('academy.name',                 '"NUSA Golf Academy"', 'Academy display name', true),
  ('academy.timezone',             '"Asia/Kuala_Lumpur"', 'Time zone for schedules and reports', true),
  ('academy.currency',             '"MYR"', 'Currency for all prices', true),
  ('privacy.policy_version',       '"2026-12"', 'Current privacy notice / PDPA consent version', true),
  ('booking.auto_enabled',         'true', 'Master switch for automatic booking (coach, location and programme switches also apply)', true),
  ('booking.min_lead_hours',       '12', 'Minimum hours between booking and lesson start', true),
  ('booking.max_advance_days',     '60', 'How far ahead students can book', true),
  ('booking.slot_interval_minutes','30', 'Start-time grid for available slots', true),
  ('booking.cancel_window_hours',  '24', 'Cancellations with less notice are late cancellations', true),
  ('booking.reschedule_window_hours','24', 'Reschedules allowed until this many hours before the lesson', true),
  ('credits.deduct_on_no_show',    'true', 'Deduct a credit when a student does not attend', true),
  ('credits.deduct_on_late_cancel','true', 'Deduct a credit for late cancellations', true),
  ('credits.low_threshold',        '2', 'Warn students when remaining credits fall to this number', true),
  ('packages.expiry_warning_days', '14', 'Warn students this many days before a package expires', true),
  ('videos.max_upload_mb',         '500', 'Maximum swing video upload size (MB)', true),
  ('data.retention_months',        '24', 'Months to keep archived student data before anonymising', false);
