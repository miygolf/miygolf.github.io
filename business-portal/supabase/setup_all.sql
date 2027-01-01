-- Business portal: complete database (made by scripts/build-setup-sql.sh from supabase/migrations).
-- Supabase > SQL Editor > paste everything > Run. ONCE, on a NEW and empty project.

-- >>> 20261224000100_foundation.sql
-- Foundation: businesses, activities, people, permissions, audit trail, numbering, idempotency.
--
-- House rules for the whole schema
--  * Money is numeric(14,2). Never float.
--  * Every write that touches money goes through a SECURITY DEFINER function in "public" that takes
--    (p_business uuid, p jsonb, p_key uuid). Browser sessions have no INSERT/UPDATE/DELETE on those tables.
--  * Helper functions live in schema "app", which is not exposed by the API.

create schema if not exists app;
grant usage on schema app to authenticated, service_role;
create extension if not exists pgcrypto with schema extensions;

-- Function privileges are set explicitly in the last migration (nothing is callable unless listed there).

-- ------------------------------------------------------------------ business
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  legal_name text not null check (char_length(legal_name) between 2 and 200),
  trade_name text,
  registration_number text,
  business_type text not null default 'sole_proprietorship',
  tin text,
  sst_number text,
  msic_code text,
  address text, city text, postcode text, state text, country text not null default 'MYS',
  phone text, email text,
  currency char(3) not null default 'MYR',
  timezone text not null default 'Asia/Kuala_Lumpur',
  financial_year_start smallint not null default 1 check (financial_year_start between 1 and 12), -- month number
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_settings (
  business_id uuid primary key references public.businesses (id),
  coaching_recognition text not null default 'per_session' check (coaching_recognition in ('per_session', 'on_completion')),
  costing_method text not null default 'weighted_average' check (costing_method in ('weighted_average', 'fifo')),
  capitalise_refurbishment boolean not null default true,
  expense_approval_required boolean not null default true,
  sst_registered boolean not null default false,
  invoice_terms text not null default 'Payment is due by the date shown above.',
  invoice_footer text not null default 'Thank you for your business.',
  invoice_due_days smallint not null default 7 check (invoice_due_days between 0 and 365),
  payment_instructions text not null default '',
  document_accent text not null default '#14213d' check (document_accent ~ '^#[0-9a-fA-F]{6}$'),
  bank_match_days smallint not null default 5 check (bank_match_days between 0 and 60),
  retention_years smallint not null default 7 check (retention_years between 7 and 50),
  updated_at timestamptz not null default now()
);

create table public.business_activities (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  code text not null check (code ~ '^[A-Z]{2,12}$'),
  name text not null,
  description text not null default '',
  is_shared boolean not null default false, -- overheads that belong to no single activity
  sort smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, code),
  unique (business_id, id)
);

-- ------------------------------------------------------------------ people
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null default '',
  email text not null,
  phone text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  user_id uuid not null references public.profiles (id),
  role text not null check (role in ('owner', 'manager', 'coach', 'sales', 'accountant')),
  status text not null default 'active' check (status in ('active', 'inactive')),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index business_members_user_idx on public.business_members (user_id);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  module text not null,
  description text not null,
  sort smallint not null default 0
);
create table public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('manager', 'coach', 'sales', 'accountant')), -- the owner always has everything
  permission_id uuid not null references public.permissions (id) on delete cascade,
  unique (role, permission_id)
);
-- Per-person exceptions on top of the role: granted = true adds, false removes.
create table public.member_permissions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.business_members (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  granted boolean not null,
  updated_at timestamptz not null default now(),
  unique (member_id, permission_id)
);
create table public.user_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  email text not null check (email = lower(email) and email like '%_@_%'),
  full_name text not null default '',
  role text not null check (role in ('owner', 'manager', 'coach', 'sales', 'accountant')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid references public.profiles (id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index user_invitations_open_idx on public.user_invitations (business_id, email) where status = 'pending';

insert into public.permissions (code, module, description, sort) values
  ('dashboard.view', 'Dashboard', 'Open the dashboard', 10),
  ('finance.view', 'Dashboard', 'See revenue, profit and cash figures', 20),
  ('reports.view', 'Reports', 'Open financial statements and reports', 30),
  ('reports.export', 'Reports', 'Export reports to Excel, PDF and CSV', 40),
  ('accounting.view', 'Accounting', 'See the chart of accounts, journals and ledger', 50),
  ('accounts.manage', 'Accounting', 'Add and change accounts', 60),
  ('journals.create', 'Accounting', 'Prepare manual journals', 70),
  ('journals.approve', 'Accounting', 'Approve and post manual journals', 80),
  ('journals.reverse', 'Accounting', 'Reverse or void posted transactions', 90),
  ('periods.manage', 'Accounting', 'Close and reopen accounting periods', 100),
  ('transactions.create', 'Transactions', 'Record owner money, transfers and other income', 110),
  ('payments.record', 'Transactions', 'Receive and pay money', 120),
  ('payments.refund', 'Transactions', 'Refund customers', 130),
  ('coaching.view', 'Coaching', 'Open coaching (own students only)', 140),
  ('coaching.view_all', 'Coaching', 'See every coach''s students and lessons', 150),
  ('coaching.record', 'Coaching', 'Add students, book and complete lessons', 160),
  ('coaching.payments', 'Coaching', 'Record coaching payments for own students', 170),
  ('coaching.manage', 'Coaching', 'Manage packages, prices and coaches', 180),
  ('inventory.view', 'Inventory', 'See products and stock', 190),
  ('inventory.manage', 'Inventory', 'Add and change products', 200),
  ('inventory.adjust', 'Inventory', 'Adjust, count, transfer and write off stock', 210),
  ('sales.view', 'Sales', 'See sales and invoices', 220),
  ('sales.create', 'Sales', 'Create quotations, orders, sales and invoices', 230),
  ('sales.refund', 'Sales', 'Process returns and credit notes', 240),
  ('purchases.view', 'Purchases', 'See purchases', 250),
  ('purchases.create', 'Purchases', 'Create purchase orders and receive stock', 260),
  ('expenses.view', 'Expenses', 'See all expenses', 270),
  ('expenses.create', 'Expenses', 'Enter expenses', 280),
  ('expenses.approve', 'Expenses', 'Approve expenses', 290),
  ('customers.view', 'Customers', 'See customers', 300),
  ('customers.manage', 'Customers', 'Add and change customers', 310),
  ('suppliers.view', 'Suppliers', 'See suppliers', 320),
  ('suppliers.manage', 'Suppliers', 'Add and change suppliers', 330),
  ('banking.view', 'Banking', 'See bank accounts and balances', 340),
  ('banking.manage', 'Banking', 'Add bank accounts and import statements', 350),
  ('banking.reconcile', 'Banking', 'Match and reconcile bank statements', 360),
  ('tax.view', 'Tax & Compliance', 'See tax and e-Invoice records', 370),
  ('tax.manage', 'Tax & Compliance', 'Change tax codes, rules and assets', 380),
  ('audit.view', 'User Management', 'See the audit trail', 390),
  ('users.manage', 'User Management', 'Invite people and set permissions', 400),
  ('settings.manage', 'Business Settings', 'Change business and accounting settings', 410);

insert into public.role_permissions (role, permission_id)
select r.role, p.id from public.permissions p join (values
  ('manager', array['dashboard.view','finance.view','reports.view','reports.export','accounting.view','transactions.create','payments.record','payments.refund',
    'coaching.view','coaching.view_all','coaching.record','coaching.payments','coaching.manage','inventory.view','inventory.manage','inventory.adjust',
    'sales.view','sales.create','sales.refund','purchases.view','purchases.create','expenses.view','expenses.create','expenses.approve',
    'customers.view','customers.manage','suppliers.view','suppliers.manage','banking.view','tax.view']),
  ('coach', array['dashboard.view','coaching.view','coaching.record','coaching.payments']),
  ('sales', array['dashboard.view','inventory.view','inventory.manage','inventory.adjust','sales.view','sales.create','sales.refund','payments.record',
    'purchases.view','purchases.create','customers.view','customers.manage','suppliers.view','suppliers.manage','expenses.create']),
  ('accountant', array['dashboard.view','finance.view','reports.view','reports.export','accounting.view','journals.create','coaching.view','coaching.view_all',
    'inventory.view','sales.view','purchases.view','expenses.view','customers.view','suppliers.view','banking.view','banking.manage','banking.reconcile',
    'tax.view','tax.manage','audit.view'])
) as r(role, codes) on p.code = any (r.codes);

-- ------------------------------------------------------------------ permission checks
-- Every business in which the signed-in person holds a permission. Used by RLS as
--   business_id in (select app.my_biz('sales.view'))   -> evaluated once per query, not per row.
create or replace function app.my_biz(p_perm text) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select m.business_id
  from public.business_members m
  join public.profiles pr on pr.id = m.user_id and pr.status = 'active'
  where m.user_id = auth.uid() and m.status = 'active' and (
    m.role = 'owner'
    or p_perm = 'member'
    or coalesce(
      (select mp.granted from public.member_permissions mp join public.permissions p on p.id = mp.permission_id where mp.member_id = m.id and p.code = p_perm),
      exists (select 1 from public.role_permissions rp join public.permissions p on p.id = rp.permission_id where rp.role = m.role and p.code = p_perm)))
$$;
grant execute on function app.my_biz(text) to authenticated, service_role;

create or replace function app.can(p_business uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_business in (select app.my_biz(p_perm))
$$;
grant execute on function app.can(uuid, text) to authenticated, service_role;

create or replace function app.is_owner(p_business uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.business_members m join public.profiles pr on pr.id = m.user_id and pr.status = 'active'
                 where m.business_id = p_business and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
$$;
grant execute on function app.is_owner(uuid) to authenticated, service_role;

-- Raises unless the caller holds at least one of the permissions.
create or replace function app.need(p_business uuid, variadic p_perms text[]) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if not exists (select 1 from unnest(p_perms) x where app.can(p_business, x)) then
    raise exception 'You do not have permission to do this.' using errcode = '42501';
  end if;
end $$;

-- ------------------------------------------------------------------ input helpers (jsonb payloads)
create or replace function app.fail(p_message text) returns void language plpgsql as $$
begin raise exception '%', p_message using errcode = 'P0001'; end $$;

create or replace function app.txt(p jsonb, p_field text, p_required boolean default false) returns text language plpgsql immutable as $$
declare v text := nullif(btrim(coalesce(p ->> p_field, '')), '');
begin
  if v is null and p_required then raise exception 'Please fill in: %', replace(p_field, '_', ' ') using errcode = 'P0001'; end if;
  if char_length(v) > 5000 then raise exception 'Text is too long: %', replace(p_field, '_', ' ') using errcode = 'P0001'; end if;
  return v;
end $$;

create or replace function app.uid(p jsonb, p_field text, p_required boolean default false) returns uuid language plpgsql immutable as $$
begin return app.txt(p, p_field, p_required)::uuid;
exception when invalid_text_representation then raise exception 'Invalid value: %', replace(p_field, '_', ' ') using errcode = 'P0001'; end $$;

-- Money typed by a person: at most 2 decimals, never negative, never silently rounded.
create or replace function app.money(p jsonb, p_field text, p_default numeric default null) returns numeric language plpgsql immutable as $$
declare t text := app.txt(p, p_field); v numeric;
begin
  if t is null then
    if p_default is null then raise exception 'Please fill in: %', replace(p_field, '_', ' ') using errcode = 'P0001'; end if;
    return p_default;
  end if;
  if t !~ '^\d{1,11}(\.\d{1,2})?$' then raise exception 'Enter a valid amount (up to 2 decimals): %', replace(p_field, '_', ' ') using errcode = 'P0001'; end if;
  v := t::numeric; return v;
end $$;

create or replace function app.qty(p jsonb, p_field text, p_default numeric default null) returns numeric language plpgsql immutable as $$
declare t text := app.txt(p, p_field);
begin
  if t is null and p_default is not null then return p_default; end if;
  if t is null or t !~ '^\d{1,7}(\.\d{1,2})?$' or t::numeric <= 0 then raise exception 'Enter a quantity above zero.' using errcode = 'P0001'; end if;
  return t::numeric;
end $$;

create or replace function app.today(p_business uuid default null) returns date language sql stable as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date
$$;

create or replace function app.dt(p jsonb, p_field text, p_default date default null) returns date language plpgsql stable as $$
declare t text := app.txt(p, p_field);
begin
  if t is null then
    if p_default is null then raise exception 'Please fill in: %', replace(p_field, '_', ' ') using errcode = 'P0001'; end if;
    return p_default;
  end if;
  if t !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter a valid date.' using errcode = 'P0001'; end if;
  return t::date;
exception when datetime_field_overflow then raise exception 'Enter a valid date.' using errcode = 'P0001'; end $$;

create or replace function app.bool(p jsonb, p_field text, p_default boolean default false) returns boolean language sql immutable as $$
  select case lower(coalesce(p ->> p_field, '')) when 'true' then true when 'on' then true when 'false' then false when '' then p_default else false end
$$;

create or replace function app.rm(v numeric) returns text language sql immutable as $$ select 'RM ' || to_char(v, 'FM999,999,999,990.00') $$;

-- ------------------------------------------------------------------ idempotency
-- The same request key always gives the same answer and is applied once, even if the phone sends it twice at the same moment
-- (the second INSERT waits for the first transaction to finish).
create table public.idempotency_keys (
  business_id uuid not null references public.businesses (id),
  key uuid not null,
  function_name text not null,
  request_hash text not null,
  result jsonb,
  user_id uuid,
  created_at timestamptz not null default now(),
  primary key (business_id, key)
);

create or replace function app.idem_begin(p_business uuid, p_key uuid, p_fn text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.idempotency_keys;
begin
  if p_key is null then perform app.fail('This request has no safety key. Reload the page and try again.'); end if;
  insert into public.idempotency_keys (business_id, key, function_name, request_hash, user_id)
    values (p_business, p_key, p_fn, md5(p::text), auth.uid()) on conflict do nothing;
  if found then return null; end if;
  select * into r from public.idempotency_keys where business_id = p_business and key = p_key;
  if r.function_name <> p_fn or r.request_hash <> md5(p::text) or r.user_id is distinct from auth.uid() then
    perform app.fail('This form was already sent with different details. Reload the page and check before trying again.');
  end if;
  return r.result || '{"duplicate": true}'::jsonb;
end $$;

create or replace function app.idem_end(p_business uuid, p_key uuid, p_result jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  update public.idempotency_keys set result = p_result where business_id = p_business and key = p_key returning result
$$;

-- ------------------------------------------------------------------ document numbers (no gaps: taken inside the posting transaction)
create table public.document_sequences (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  doc_type text not null,
  prefix text not null check (prefix ~ '^[A-Z0-9]{1,8}$'),
  year smallint not null,
  next_number integer not null default 1 check (next_number > 0),
  padding smallint not null default 5 check (padding between 3 and 8),
  unique (business_id, doc_type, year)
);
create table public.document_prefixes (
  business_id uuid not null references public.businesses (id),
  doc_type text not null,
  prefix text not null check (prefix ~ '^[A-Z0-9]{1,8}$'),
  primary key (business_id, doc_type),
  unique (business_id, prefix)
);
create or replace function app.next_number(p_business uuid, p_type text, p_date date) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prefix text; v_no integer; v_pad smallint; v_year smallint := extract(year from p_date);
begin
  select prefix into v_prefix from public.document_prefixes where business_id = p_business and doc_type = p_type;
  if v_prefix is null then raise exception 'no number prefix for %', p_type; end if;
  insert into public.document_sequences (business_id, doc_type, prefix, year, next_number) values (p_business, p_type, v_prefix, v_year, 2)
    on conflict (business_id, doc_type, year) do update set next_number = public.document_sequences.next_number + 1, prefix = v_prefix
    returning next_number - 1, padding into v_no, v_pad;
  return v_prefix || '-' || v_year || '-' || lpad(v_no::text, greatest(v_pad, char_length(v_no::text)), '0');
end $$;

-- ------------------------------------------------------------------ audit trail
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id),
  user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index audit_logs_biz_idx on public.audit_logs (business_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

create or replace function app.forbid_change() returns trigger language plpgsql as $$
begin raise exception 'Records in % cannot be changed or deleted.', tg_table_name using errcode = 'P0001'; end $$;
create trigger audit_logs_immutable before update or delete on public.audit_logs for each row execute function app.forbid_change();
create trigger audit_logs_no_truncate before truncate on public.audit_logs for each statement execute function app.forbid_change();

create or replace function app.log(p_business uuid, p_action text, p_type text, p_id uuid, p_new jsonb default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id, new_values) values (p_business, auth.uid(), p_action, p_type, p_id, p_new)
$$;

-- Generic row audit: on update only the changed columns are stored.
create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
        v_biz uuid; v_id uuid; r jsonb := coalesce(n, o);
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into o, n from jsonb_object_keys(r) k where (to_jsonb(old) -> k) is distinct from (to_jsonb(new) -> k) and k <> 'updated_at';
    if n is null then return null; end if;
  end if;
  v_biz := case tg_table_name when 'businesses' then r ->> 'id' when 'member_permissions' then (select m.business_id::text from public.business_members m where m.id = (r ->> 'member_id')::uuid) else r ->> 'business_id' end;
  v_id := coalesce(r ->> 'id', r ->> 'business_id')::uuid;
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id, old_values, new_values)
    values (v_biz, auth.uid(), lower(tg_op), tg_table_name, v_id, o, n);
  return null;
end $$;

create or replace function app.touch() returns trigger language plpgsql as $$ begin new.updated_at := clock_timestamp(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['businesses', 'business_settings', 'business_members', 'member_permissions', 'user_invitations', 'business_activities'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
  foreach t in array array['businesses', 'business_settings', 'business_members', 'member_permissions', 'profiles'] loop
    execute format('create trigger %1$s_touch before update on public.%1$s for each row execute function app.touch()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ sign-up, invitations, members
create or replace function app.on_auth_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, full_name, email) values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), lower(new.email))
    on conflict (id) do update set email = excluded.email;
  return new;
end $$;
create trigger on_auth_user_created after insert or update of email on auth.users for each row execute function app.on_auth_user();

-- An account without a membership sees nothing. Membership comes only from an invitation to the person's own, confirmed e-mail address.
create or replace function public.claim_invitations() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text; n integer := 0; i record;
begin
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for i in select * from public.user_invitations where email = v_email and status = 'pending' and expires_at > now() for update loop
    insert into public.business_members (business_id, user_id, role) values (i.business_id, auth.uid(), i.role) on conflict (business_id, user_id) do nothing;
    update public.user_invitations set status = 'accepted', accepted_at = now() where id = i.id;
    update public.profiles set full_name = i.full_name where id = auth.uid() and full_name = '' and i.full_name <> '';
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.invite_member(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text := lower(app.txt(p, 'email', true)); v_role text := app.txt(p, 'role', true); v_id uuid;
begin
  perform app.need(p_business, 'users.manage');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform app.fail('Enter a valid email address.'); end if;
  if v_role not in ('owner', 'manager', 'coach', 'sales', 'accountant') then perform app.fail('Choose a role.'); end if;
  if v_role = 'owner' and not app.is_owner(p_business) then perform app.fail('Only an owner can invite another owner.'); end if;
  if not app.is_owner(p_business) and exists (select 1 from public.role_permissions rp join public.permissions pe on pe.id = rp.permission_id where rp.role = v_role and not app.can(p_business, pe.code)) then
    perform app.fail('You cannot invite someone into a role with more access than you have.');
  end if;
  if exists (select 1 from public.business_members m join public.profiles pr on pr.id = m.user_id where m.business_id = p_business and pr.email = v_email) then
    perform app.fail('This person is already in your team.');
  end if;
  update public.user_invitations set status = 'revoked' where business_id = p_business and email = v_email and status = 'pending';
  insert into public.user_invitations (business_id, email, full_name, role, invited_by) values (p_business, v_email, coalesce(app.txt(p, 'full_name'), ''), v_role, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_invitation(p_business uuid, p_invitation uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'users.manage');
  update public.user_invitations set status = 'revoked' where id = p_invitation and business_id = p_business and status = 'pending';
end $$;

-- p: {member_id, role?, status?, permissions?: {"code": true|false|null}}   null = follow the role
create or replace function public.update_member(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.business_members; v_role text; v_status text; k text; v jsonb; v_perm uuid; v_owner boolean := app.is_owner(p_business);
begin
  perform app.need(p_business, 'users.manage');
  perform 1 from public.businesses where id = p_business for update; -- one change at a time, so the last owner cannot be removed by two people at once
  select * into m from public.business_members where id = app.uid(p, 'member_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Team member not found.'); end if;
  v_role := coalesce(app.txt(p, 'role'), m.role); v_status := coalesce(app.txt(p, 'status'), m.status);
  if v_role not in ('owner', 'manager', 'coach', 'sales', 'accountant') or v_status not in ('active', 'inactive') then perform app.fail('Invalid role or status.'); end if;
  if not v_owner then
    if m.role = 'owner' or v_role = 'owner' then perform app.fail('Only an owner can change an owner.'); end if;
    if m.user_id = auth.uid() then perform app.fail('You cannot change your own access.'); end if;
    if v_role <> m.role and exists (select 1 from public.role_permissions rp join public.permissions pe on pe.id = rp.permission_id where rp.role = v_role and not app.can(p_business, pe.code)) then
      perform app.fail('You cannot give more access than you have.');
    end if;
  end if;
  if m.role = 'owner' and (v_role <> 'owner' or v_status <> 'active')
     and not exists (select 1 from public.business_members o where o.business_id = p_business and o.role = 'owner' and o.status = 'active' and o.id <> m.id) then
    perform app.fail('The business must keep at least one active owner.');
  end if;
  update public.business_members set role = v_role, status = v_status where id = m.id and (role, status) is distinct from (v_role, v_status);
  for k, v in select * from jsonb_each(coalesce(p -> 'permissions', '{}'::jsonb)) loop
    select id into v_perm from public.permissions where code = k;
    if v_perm is null then perform app.fail('Unknown permission: ' || k); end if;
    if jsonb_typeof(v) = 'null' then
      if not v_owner and not app.can(p_business, k) then perform app.fail('You cannot change a permission you do not have.'); end if;
      delete from public.member_permissions where member_id = m.id and permission_id = v_perm;
    else
      if not v_owner and not app.can(p_business, k) then perform app.fail('You cannot change a permission you do not have.'); end if;
      insert into public.member_permissions (member_id, permission_id, granted) values (m.id, v_perm, v::text::boolean)
        on conflict (member_id, permission_id) do update set granted = excluded.granted where public.member_permissions.granted is distinct from excluded.granted;
    end if;
  end loop;
end $$;

-- The signed-in person's businesses, role and effective permissions, in one call.
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'business_id', b.id, 'legal_name', b.legal_name, 'trade_name', b.trade_name, 'logo_path', b.logo_path, 'role', m.role, 'member_id', m.id,
    'permissions', (select coalesce(jsonb_agg(p.code order by p.sort), '[]') from public.permissions p where b.id in (select app.my_biz(p.code))))
    order by m.joined_at), '[]'::jsonb)
  from public.business_members m join public.businesses b on b.id = m.business_id join public.profiles pr on pr.id = m.user_id
  where m.user_id = auth.uid() and m.status = 'active' and pr.status = 'active'
$$;

create or replace function public.update_my_profile(p jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set full_name = app.txt(p, 'full_name', true), phone = app.txt(p, 'phone') where id = auth.uid()
$$;

-- Sign-in / sign-out history (the only audit entries a browser session can add itself).
create or replace function public.log_activity(p_action text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_action not in ('sign_in', 'sign_out') and p_action !~ '^export:[a-z-]{2,30}:(pdf|xlsx|csv)$' then perform app.fail('Unknown activity.'); end if;
  insert into public.audit_logs (business_id, user_id, action, entity_type, entity_id)
    select m.business_id, auth.uid(), p_action, 'session', auth.uid() from public.business_members m where m.user_id = auth.uid();
end $$;

-- ------------------------------------------------------------------ rate limits (service role only)
create table public.rate_limits (key text not null, window_start timestamptz not null, hits integer not null default 0, primary key (key, window_start));
create or replace function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds); v_hits integer;
begin
  insert into public.rate_limits values (p_key, v_start, 1) on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1 returning hits into v_hits;
  if random() < 0.02 then delete from public.rate_limits where window_start < now() - interval '1 day'; end if;
  return v_hits <= p_limit;
end $$;

-- >>> 20261224000200_accounting.sql
-- Double-entry engine: chart of accounts, periods, journals, posting, reversal.

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  account_code text not null check (account_code ~ '^[0-9]{4,6}$'),
  account_name text not null check (char_length(account_name) between 2 and 120),
  account_type text not null check (account_type in ('asset', 'liability', 'equity', 'revenue', 'cogs', 'expense')),
  normal_balance text not null check (normal_balance in ('debit', 'credit')),
  report_group text not null check (report_group in ('current_asset', 'non_current_asset', 'current_liability', 'non_current_liability', 'equity', 'revenue', 'other_income', 'cogs', 'operating_expense')),
  cash_flow_group text not null default 'operating' check (cash_flow_group in ('operating', 'investing', 'financing')),
  parent_account_id uuid references public.accounts (id),
  system_key text,                             -- used by automatic postings; such accounts cannot be switched off
  is_control boolean not null default false,   -- balance is owned by a sub-ledger (stock, receivables...): no manual journals
  is_active boolean not null default true,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, account_code),
  unique (business_id, system_key),
  unique (business_id, id),
  check ((account_type, report_group) in (('asset','current_asset'),('asset','non_current_asset'),('liability','current_liability'),('liability','non_current_liability'),
    ('equity','equity'),('revenue','revenue'),('revenue','other_income'),('cogs','cogs'),('expense','operating_expense')))
);

create table public.fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  period_start date not null,
  period_end date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  unique (business_id, period_start),
  check (period_start = date_trunc('month', period_start)::date and period_end = (period_start + interval '1 month' - interval '1 day')::date)
);
create table public.accounting_period_locks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  period_id uuid not null references public.fiscal_periods (id),
  locked_by uuid references public.profiles (id),
  locked_at timestamptz not null default now(),
  unlocked_by uuid references public.profiles (id),
  unlocked_at timestamptz,
  reason text
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  journal_number text not null,
  transaction_date date not null,
  posting_date date not null,
  reference text,
  description text not null,
  source_type text not null,                   -- which module made it: invoice, payment, expense, manual...
  source_id uuid,
  business_activity_id uuid,
  status text not null default 'draft' check (status in ('draft', 'pending', 'rejected', 'posted', 'reversed')),
  total numeric(14,2) not null default 0,
  reversal_of uuid references public.journal_entries (id),
  reversed_by uuid references public.journal_entries (id),
  reversal_reason text,
  created_by uuid references public.profiles (id),
  approved_by uuid references public.profiles (id),
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, journal_number),
  foreign key (business_id, business_activity_id) references public.business_activities (business_id, id)
);
-- One source record can have one live posting, and an entry can be reversed once.
create unique index journal_entries_source_once on public.journal_entries (business_id, source_type, source_id) where source_id is not null and reversal_of is null and status not in ('reversed', 'rejected');
create unique index journal_entries_reversed_once on public.journal_entries (reversal_of) where reversal_of is not null;
create index journal_entries_date_idx on public.journal_entries (business_id, transaction_date desc, created_at desc);

create table public.journal_entry_lines (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references public.journal_entries (id),
  business_id uuid not null,
  line_no smallint not null,
  account_id uuid not null,
  business_activity_id uuid not null,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  description text not null default '',
  unique (journal_entry_id, line_no),
  check ((debit > 0) <> (credit > 0)),
  foreign key (business_id, account_id) references public.accounts (business_id, id),
  foreign key (business_id, business_activity_id) references public.business_activities (business_id, id)
);
create index journal_lines_account_idx on public.journal_entry_lines (account_id, journal_entry_id);
create index journal_lines_entry_idx on public.journal_entry_lines (journal_entry_id);
create index journal_lines_activity_idx on public.journal_entry_lines (business_activity_id);

-- ------------------------------------------------------------------ guards (these hold for every role, including the service key)
create or replace function app.guard_journal() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare d numeric; c numeric; n integer; v_bad text;
begin
  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then raise exception 'Posted journals cannot be deleted. Reverse them instead.' using errcode = 'P0001'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending') then raise exception 'A journal must be created as a draft and then posted.' using errcode = 'P0001'; end if;
    return new;
  end if;
  if old.status = 'reversed' then raise exception 'A reversed journal cannot be changed.' using errcode = 'P0001'; end if;
  if old.status = 'posted' then
    -- the only change allowed on a posted entry is the pointer to its reversal
    if new.status = 'reversed' and new.reversed_by is not null
       and (to_jsonb(new) - array['status', 'reversed_by', 'reversal_reason']) = (to_jsonb(old) - array['status', 'reversed_by', 'reversal_reason'])
       and exists (select 1 from public.journal_entries r where r.id = new.reversed_by and r.reversal_of = old.id and r.status = 'posted') then
      return new;
    end if;
    raise exception 'Posted journals cannot be edited. Reverse them instead.' using errcode = 'P0001';
  end if;
  if new.status = 'reversed' then raise exception 'Only a posted journal can be reversed.' using errcode = 'P0001'; end if;
  if new.status = 'posted' then
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*) into d, c, n from public.journal_entry_lines where journal_entry_id = new.id;
    if n < 2 then raise exception 'A journal needs at least two lines.' using errcode = 'P0001'; end if;
    if d <> c then raise exception 'Journal is not balanced: debits % and credits %.', app.rm(d), app.rm(c) using errcode = 'P0001'; end if;
    if new.transaction_date > app.today() then raise exception 'The date cannot be in the future.' using errcode = 'P0001'; end if;
    if new.transaction_date < date '2000-01-01' then raise exception 'The date is too far in the past.' using errcode = 'P0001'; end if;
    if new.reversal_of is null then
      select a.account_code || ' ' || a.account_name into v_bad from public.journal_entry_lines l join public.accounts a on a.id = l.account_id where l.journal_entry_id = new.id and not a.is_active limit 1;
      if v_bad is not null then raise exception 'Account % is switched off.', v_bad using errcode = 'P0001'; end if;
    end if;
    insert into public.fiscal_periods (business_id, period_start, period_end)
      values (new.business_id, date_trunc('month', new.transaction_date)::date, (date_trunc('month', new.transaction_date) + interval '1 month' - interval '1 day')::date) on conflict do nothing;
    -- share lock: closing the month and posting into it cannot happen at the same moment
    perform 1 from public.fiscal_periods p where p.business_id = new.business_id and p.period_start = date_trunc('month', new.transaction_date)::date and p.status = 'open' for share;
    if not found then raise exception '% is closed. Use a date in an open month, or ask the owner to reopen it.', to_char(new.transaction_date, 'FMMonth YYYY') using errcode = 'P0001'; end if;
    new.total := d; new.posting_date := app.today(); new.posted_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger journal_entries_guard before insert or update or delete on public.journal_entries for each row execute function app.guard_journal();

create or replace function app.guard_journal_line() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare s text; b uuid; v_entry uuid := case when tg_op = 'DELETE' then old.journal_entry_id else new.journal_entry_id end;
begin
  if tg_op = 'UPDATE' and new.journal_entry_id <> old.journal_entry_id then raise exception 'Journal lines cannot be moved.' using errcode = 'P0001'; end if;
  select status, business_id into s, b from public.journal_entries where id = v_entry for update;
  if s in ('posted', 'reversed') then raise exception 'Lines of a posted journal cannot be changed.' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.business_id <> b then raise exception 'Journal line belongs to another business.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger journal_lines_guard before insert or update or delete on public.journal_entry_lines for each row execute function app.guard_journal_line();
create trigger journal_entries_no_truncate before truncate on public.journal_entries for each statement execute function app.forbid_change();
create trigger journal_lines_no_truncate before truncate on public.journal_entry_lines for each statement execute function app.forbid_change();

-- An account that carries history keeps its meaning; system accounts keep their role.
create or replace function app.guard_account() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Accounts cannot be deleted. Switch them off instead.' using errcode = 'P0001'; end if;
  if (new.business_id, new.system_key, new.is_control) is distinct from (old.business_id, old.system_key, old.is_control) then raise exception 'System settings of an account cannot be changed.' using errcode = 'P0001'; end if;
  if old.system_key is not null and not new.is_active then raise exception 'This account is used by automatic postings and must stay on.' using errcode = 'P0001'; end if;
  if (new.account_type, new.normal_balance, new.report_group, new.cash_flow_group) is distinct from (old.account_type, old.normal_balance, old.report_group, old.cash_flow_group)
     and (old.system_key is not null or exists (select 1 from public.journal_entry_lines l where l.account_id = old.id)) then
    raise exception 'The type of an account that is in use cannot be changed.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger accounts_guard before update or delete on public.accounts for each row execute function app.guard_account();
create trigger accounts_touch before update on public.accounts for each row execute function app.touch();
create trigger accounts_audit after insert or update on public.accounts for each row execute function app.audit_row();
create trigger journal_entries_audit after insert or update or delete on public.journal_entries for each row execute function app.audit_row();
create trigger fiscal_periods_audit after update on public.fiscal_periods for each row execute function app.audit_row();

-- ------------------------------------------------------------------ lookups
create or replace function app.acc(p_business uuid, p_key text) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select id into v from public.accounts where business_id = p_business and system_key = p_key;
  if v is null then raise exception 'system account % is missing', p_key; end if;
  return v;
end $$;
create or replace function app.act(p_business uuid, p_code text) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select id into v from public.business_activities where business_id = p_business and code = p_code;
  if v is null then perform app.fail('Choose a business activity.'); end if;
  return v;
end $$;
-- Activity from a payload: accepts an id or a code.
create or replace function app.act_in(p_business uuid, p jsonb, p_field text default 'activity_id') returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid; t text := app.txt(p, p_field);
begin
  select id into v from public.business_activities where business_id = p_business and is_active and (id::text = t or code = t);
  if v is null then perform app.fail('Choose a business activity.'); end if;
  return v;
end $$;

-- ------------------------------------------------------------------ posting
-- p_lines: [{account: uuid, dr: n, cr: n, activity: uuid, memo: text}]. Zero lines are dropped. Never call from outside a checked function.
create or replace function app.post(p_business uuid, p_date date, p_source_type text, p_source_id uuid, p_description text, p_reference text, p_activity uuid, p_lines jsonb,
  p_status text default 'posted', p_reversal_of uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; l jsonb; n smallint := 0;
begin
  insert into public.journal_entries (business_id, journal_number, transaction_date, posting_date, reference, description, source_type, source_id, business_activity_id, status, reversal_of, created_by)
    values (p_business, app.next_number(p_business, 'journal', p_date), p_date, app.today(), p_reference, left(p_description, 500), p_source_type, p_source_id, p_activity,
      case when p_status = 'pending' then 'pending' else 'draft' end, p_reversal_of, auth.uid()) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    if coalesce((l ->> 'dr')::numeric, 0) = 0 and coalesce((l ->> 'cr')::numeric, 0) = 0 then continue; end if;
    n := n + 1;
    insert into public.journal_entry_lines (journal_entry_id, business_id, line_no, account_id, business_activity_id, debit, credit, description)
      values (v_id, p_business, n, (l ->> 'account')::uuid, coalesce((l ->> 'activity')::uuid, p_activity), coalesce((l ->> 'dr')::numeric, 0), coalesce((l ->> 'cr')::numeric, 0), left(coalesce(l ->> 'memo', ''), 300));
  end loop;
  if p_status = 'posted' then
    update public.journal_entries set status = 'posted', approved_by = auth.uid() where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function app.ln(p_account uuid, p_dr numeric, p_cr numeric, p_activity uuid default null, p_memo text default '') returns jsonb
language sql immutable as $$ select jsonb_build_object('account', p_account, 'dr', p_dr, 'cr', p_cr, 'activity', p_activity, 'memo', p_memo) $$;

create or replace function app.reverse(p_entry uuid, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.journal_entries; v_new uuid; v_lines jsonb;
begin
  select * into e from public.journal_entries where id = p_entry for update;
  if not found then perform app.fail('Journal not found.'); end if;
  if e.status = 'reversed' then perform app.fail('This transaction was already reversed.'); end if;
  if e.status <> 'posted' then perform app.fail('Only a posted transaction can be reversed.'); end if;
  if e.reversal_of is not null then perform app.fail('A reversal cannot be reversed. Record the transaction again instead.'); end if;
  if p_date < e.transaction_date then perform app.fail('The reversal date cannot be before the original date.'); end if;
  if p_reason is null then perform app.fail('Give a reason for the reversal.'); end if;
  select jsonb_agg(app.ln(account_id, credit, debit, business_activity_id, description) order by line_no) into v_lines from public.journal_entry_lines where journal_entry_id = e.id;
  v_new := app.post(e.business_id, p_date, e.source_type, e.source_id, 'Reversal of ' || e.journal_number || ': ' || e.description, e.reference, e.business_activity_id, v_lines, 'posted', e.id);
  update public.journal_entries set status = 'reversed', reversed_by = v_new, reversal_reason = p_reason where id = e.id;
  return v_new;
end $$;

-- ------------------------------------------------------------------ manual journals
-- p: {date, description, reference, activity_id, lines: [{account_id, debit, credit, activity_id, description}]}
create or replace function public.create_journal(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; l jsonb; v_lines jsonb := '[]'; v_act uuid; v_id uuid; d numeric; c numeric; td numeric := 0; tc numeric := 0; a public.accounts; v_post boolean;
begin
  perform app.need(p_business, 'journals.create');
  r := app.idem_begin(p_business, p_key, 'create_journal', p); if r is not null then return r; end if;
  v_act := app.act_in(p_business, p);
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') > 100 then perform app.fail('Add the journal lines.'); end if;
  for l in select * from jsonb_array_elements(p -> 'lines') loop
    d := app.money(l, 'debit', 0); c := app.money(l, 'credit', 0);
    if d = 0 and c = 0 then continue; end if;
    if d > 0 and c > 0 then perform app.fail('Each line has either a debit or a credit, not both.'); end if;
    select * into a from public.accounts where id = app.uid(l, 'account_id', true) and business_id = p_business;
    if not found then perform app.fail('Choose an account on every line.'); end if;
    if a.is_control then perform app.fail(a.account_name || ' is kept by the system. Use the matching module instead of a manual journal.'); end if;
    v_lines := v_lines || app.ln(a.id, d, c, case when app.txt(l, 'activity_id') is null then v_act else app.act_in(p_business, l) end, app.txt(l, 'description'));
    td := td + d; tc := tc + c;
  end loop;
  if td <> tc then perform app.fail('Journal is not balanced: debits ' || app.rm(td) || ' and credits ' || app.rm(tc) || '.'); end if;
  if td = 0 then perform app.fail('Add at least two lines.'); end if;
  v_post := app.can(p_business, 'journals.approve');
  v_id := app.post(p_business, app.dt(p, 'date'), 'manual', null, app.txt(p, 'description', true), app.txt(p, 'reference'), v_act, v_lines, case when v_post then 'posted' else 'pending' end);
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', journal_number, 'status', status) from public.journal_entries where id = v_id));
end $$;

create or replace function public.decide_journal(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; e public.journal_entries; ok boolean := app.bool(p, 'approve');
begin
  perform app.need(p_business, 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'decide_journal', p); if r is not null then return r; end if;
  select * into e from public.journal_entries where id = app.uid(p, 'id', true) and business_id = p_business for update;
  if not found or e.status <> 'pending' then perform app.fail('This journal is not waiting for approval.'); end if;
  update public.journal_entries set status = case when ok then 'posted' else 'rejected' end, approved_by = auth.uid() where id = e.id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', e.id, 'status', case when ok then 'posted' else 'rejected' end));
end $$;

-- ------------------------------------------------------------------ accounts and periods
create or replace function public.save_account(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_type text; v_group text;
begin
  perform app.need(p_business, 'accounts.manage');
  if v_id is not null then
    update public.accounts set account_code = app.txt(p, 'account_code', true), account_name = app.txt(p, 'account_name', true), description = coalesce(app.txt(p, 'description'), ''), is_active = app.bool(p, 'is_active', true)
      where id = v_id and business_id = p_business;
    if not found then perform app.fail('Account not found.'); end if;
    return v_id;
  end if;
  v_group := app.txt(p, 'report_group', true);
  v_type := case v_group when 'current_asset' then 'asset' when 'non_current_asset' then 'asset' when 'current_liability' then 'liability' when 'non_current_liability' then 'liability'
    when 'equity' then 'equity' when 'revenue' then 'revenue' when 'other_income' then 'revenue' when 'cogs' then 'cogs' when 'operating_expense' then 'expense' end;
  if v_type is null then perform app.fail('Choose an account type.'); end if;
  insert into public.accounts (business_id, account_code, account_name, account_type, report_group, normal_balance, cash_flow_group, description, parent_account_id)
    values (p_business, app.txt(p, 'account_code', true), app.txt(p, 'account_name', true), v_type, v_group,
      case when v_type in ('asset', 'cogs', 'expense') then 'debit' else 'credit' end,
      case v_group when 'non_current_asset' then 'investing' when 'equity' then 'financing' when 'non_current_liability' then 'financing' else 'operating' end,
      coalesce(app.txt(p, 'description'), ''), app.uid(p, 'parent_account_id')) returning id into v_id;
  return v_id;
exception when unique_violation then perform app.fail('That account code is already used.');
  when check_violation then perform app.fail('Account codes are 4 to 6 digits.');
end $$;

create or replace function public.set_period_status(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_start date := date_trunc('month', app.dt(p, 'month'))::date; v_close boolean := app.bool(p, 'close'); per public.fiscal_periods; v_pending integer;
begin
  perform app.need(p_business, 'periods.manage');
  insert into public.fiscal_periods (business_id, period_start, period_end) values (p_business, v_start, (v_start + interval '1 month' - interval '1 day')::date) on conflict do nothing;
  select * into per from public.fiscal_periods where business_id = p_business and period_start = v_start for update;
  if v_close then
    if per.status = 'closed' then perform app.fail('This month is already closed.'); end if;
    if per.period_end >= app.today() then perform app.fail('A month can be closed after it ends.'); end if;
    select count(*) into v_pending from public.journal_entries where business_id = p_business and status in ('draft', 'pending') and transaction_date between per.period_start and per.period_end;
    if v_pending > 0 then perform app.fail(v_pending || ' journal(s) in this month still wait for approval.'); end if;
    update public.fiscal_periods set status = 'closed', closed_at = now() where id = per.id;
    insert into public.accounting_period_locks (business_id, period_id, locked_by, reason) values (p_business, per.id, auth.uid(), app.txt(p, 'reason'));
  else
    if per.status = 'open' then perform app.fail('This month is already open.'); end if;
    if app.txt(p, 'reason') is null then perform app.fail('Give a reason for reopening.'); end if;
    update public.fiscal_periods set status = 'open', closed_at = null where id = per.id;
    update public.accounting_period_locks set unlocked_by = auth.uid(), unlocked_at = now(), reason = concat_ws(' | reopened: ', reason, app.txt(p, 'reason')) where period_id = per.id and unlocked_at is null;
  end if;
end $$;

-- >>> 20261224000300_operations_schema.sql
-- Contacts, tax, invoices, payments, coaching, inventory, sales, purchases, expenses, banking, assets, documents.
-- Composite foreign keys (business_id, id) stop a record from ever pointing into another business.

-- ------------------------------------------------------------------ contacts
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null check (char_length(name) between 2 and 200),
  phone text, phone_key text generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored,
  email text check (email is null or email = lower(email)),
  address text, city text, postcode text, state text, country text not null default 'MYS',
  id_type text check (id_type in ('NRIC', 'BRN', 'PASSPORT', 'ARMY')),
  id_number text,
  tax_identification text,          -- TIN
  sst_number text,
  notes text not null default '',
  is_walk_in boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index customers_walk_in_once on public.customers (business_id) where is_walk_in;
create unique index customers_phone_once on public.customers (business_id, phone_key) where phone_key is not null;
create unique index customers_email_once on public.customers (business_id, email) where email is not null;
create index customers_name_idx on public.customers (business_id, lower(name));

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null check (char_length(name) between 2 and 200),
  supplier_type text not null default 'company' check (supplier_type in ('company', 'individual')), -- individual = person who sells us a used club
  contact_name text,
  phone text, phone_key text generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored,
  email text check (email is null or email = lower(email)),
  address text, city text, postcode text, state text, country text not null default 'MYS',
  id_type text check (id_type in ('NRIC', 'BRN', 'PASSPORT', 'ARMY')),
  id_number text,
  tax_identification text, sst_number text,
  products_supplied text not null default '',
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index suppliers_phone_once on public.suppliers (business_id, phone_key) where phone_key is not null;
create unique index suppliers_name_once on public.suppliers (business_id, lower(name));

-- ------------------------------------------------------------------ tax set-up (rates and dates are data, never code)
create table public.tax_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  code text not null check (code ~ '^[A-Z0-9-]{1,20}$'),
  description text not null,
  tax_type text not null default 'none' check (tax_type in ('sales_tax', 'service_tax', 'exempt', 'none')),
  rate numeric(6,3) not null check (rate between 0 and 100),
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, code, effective_from),
  unique (business_id, id),
  check (tax_type not in ('exempt', 'none') or rate = 0)
);
-- Which tax code applies to what we sell. The most specific rule wins (category, then type).
create table public.tax_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  applies_to text not null check (applies_to in ('coaching', 'new', 'preloved', 'refurbished', 'other')),
  category_id uuid,
  tax_code text not null,
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  verified_note text not null default '',  -- where the owner checked this with Customs
  created_at timestamptz not null default now()
);
create table public.compliance_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  authority text not null check (authority in ('LHDN', 'RMCD', 'SSM', 'OTHER')),
  rule_key text not null check (rule_key ~ '^[a-z0-9_]{3,60}$'),
  title text not null,
  value text not null,
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  source_url text check (source_url is null or source_url ~ '^https://'),
  checked_on date not null,
  checked_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ banking accounts and payment methods
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  ledger_account_id uuid not null,
  account_name text not null,
  kind text not null default 'bank' check (kind in ('bank', 'cash', 'ewallet')),
  bank_name text,
  account_number_masked text check (account_number_masked is null or account_number_masked ~ '^[*]{2,}[0-9]{2,4}$'), -- the full number is never stored
  currency char(3) not null default 'MYR',
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (ledger_account_id),
  foreign key (business_id, ledger_account_id) references public.accounts (business_id, id)
);
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  code text not null check (code ~ '^[a-z0-9_]{2,30}$'),
  name text not null,
  is_active boolean not null default true,
  sort smallint not null default 0,
  unique (business_id, code)
);

-- ------------------------------------------------------------------ invoices (all money owed by customers, whatever the module)
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  activity_id uuid not null,
  kind text not null check (kind in ('coaching', 'package', 'sale', 'debit_note')),
  invoice_number text not null,
  original_invoice_id uuid references public.invoices (id), -- debit notes
  issue_date date not null,
  due_date date not null,
  subtotal numeric(14,2) not null check (subtotal >= 0),   -- before discount and tax
  discount numeric(14,2) not null default 0 check (discount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total numeric(14,2) not null check (total > 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  amount_credited numeric(14,2) not null default 0 check (amount_credited >= 0),
  balance numeric(14,2) generated always as (case when status = 'void' then 0 else total - amount_paid - amount_credited end) stored,
  status text not null default 'unpaid' check (status in ('unpaid', 'partial', 'paid', 'credited', 'void')),
  notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (business_id, invoice_number), unique (business_id, id),
  check (total = subtotal - discount + tax_amount),
  check (amount_paid + amount_credited <= total),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create index invoices_customer_idx on public.invoices (customer_id);
create index invoices_open_idx on public.invoices (business_id, due_date) where status in ('unpaid', 'partial');
create index invoices_date_idx on public.invoices (business_id, issue_date desc);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  activity_id uuid not null,
  account_id uuid not null,           -- revenue account, or the liability account for lessons still to be given
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  tax_code_id uuid references public.tax_codes (id),
  tax_rate numeric(6,3) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  net numeric(14,2) not null check (net >= 0),   -- quantity x price - discount, before tax
  total numeric(14,2) not null check (total >= 0),
  classification_code text,           -- e-Invoice classification
  credited_quantity numeric(12,2) not null default 0,
  credited_net numeric(14,2) not null default 0,
  credited_tax numeric(14,2) not null default 0,
  unique (invoice_id, line_no),
  check (credited_quantity <= quantity and credited_net <= net and credited_tax <= tax_amount),
  foreign key (business_id, account_id) references public.accounts (business_id, id)
);

create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  invoice_id uuid not null,
  credit_note_number text not null,
  issue_date date not null,
  reason text not null,
  net numeric(14,2) not null check (net >= 0),
  tax_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null check (total > 0),
  applied_to_invoice numeric(14,2) not null,        -- reduced the invoice balance
  unallocated_amount numeric(14,2) not null check (unallocated_amount >= 0), -- the invoice was already paid: customer's credit
  restocked boolean not null default false,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (business_id, credit_note_number), unique (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id)
);
create table public.credit_note_items (
  id uuid primary key default gen_random_uuid(),
  credit_note_id uuid not null references public.credit_notes (id),
  business_id uuid not null references public.businesses (id),
  invoice_item_id uuid not null references public.invoice_items (id),
  description text not null,
  quantity numeric(12,2) not null,
  net numeric(14,2) not null, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null
);
create index credit_notes_invoice_idx on public.credit_notes (invoice_id);

-- ------------------------------------------------------------------ coaching
create table public.coaches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  profile_id uuid references public.profiles (id),
  display_name text not null check (char_length(display_name) between 2 and 120),
  phone text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (business_id, profile_id)
);
create table public.students (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  coach_id uuid,                       -- main coach
  registration_date date not null,
  handicap text,
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id), unique (customer_id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id)
);
create index students_coach_idx on public.students (coach_id);
create table public.coaching_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id)
);
create table public.coaching_packages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  package_name text not null,
  lesson_type text not null check (lesson_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom')),
  session_count integer not null check (session_count between 1 and 200),
  price numeric(14,2) not null check (price >= 0),
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 720),
  validity_days integer check (validity_days between 1 and 1825),
  sort smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id), unique (business_id, package_name)
);
create table public.coaching_enrolments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  student_id uuid not null,
  package_id uuid not null,
  coach_id uuid,
  invoice_id uuid not null,
  package_name text not null,
  lesson_type text not null,
  purchase_date date not null,
  expiry_date date,
  purchased_sessions integer not null check (purchased_sessions > 0),
  completed_sessions integer not null default 0 check (completed_sessions >= 0),
  net_amount numeric(14,2) not null,                       -- package price before tax
  recognised_amount numeric(14,2) not null default 0,      -- already moved from liability to revenue
  released_amount numeric(14,2) not null default 0,        -- credited back to the customer
  recognition_policy text not null check (recognition_policy in ('per_session', 'on_completion')),
  renewed_from uuid references public.coaching_enrolments (id),
  status text not null default 'active' check (status in ('active', 'completed', 'expired', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (invoice_id),
  check (completed_sessions <= purchased_sessions),
  check (recognised_amount >= 0 and released_amount >= 0 and recognised_amount + released_amount <= net_amount),
  foreign key (business_id, student_id) references public.students (business_id, id),
  foreign key (business_id, package_id) references public.coaching_packages (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index enrolments_student_idx on public.coaching_enrolments (student_id);
create table public.coaching_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  student_id uuid not null,
  coach_id uuid not null,
  enrolment_id uuid,
  activity_id uuid not null,
  group_id uuid,                        -- same value for everyone in one group lesson
  lesson_type text not null check (lesson_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom')),
  location text not null default '',
  lesson_date timestamptz not null,
  duration integer not null check (duration between 15 and 720),
  fee numeric(14,2) not null default 0 check (fee >= 0),    -- 0 when covered by a package
  recognised_amount numeric(14,2) not null default 0,
  invoice_id uuid,
  recognition_entry_id uuid references public.journal_entries (id),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  coaching_notes text not null default '',
  completed_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, student_id) references public.students (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id),
  foreign key (business_id, enrolment_id) references public.coaching_enrolments (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index sessions_date_idx on public.coaching_sessions (business_id, lesson_date desc);
create index sessions_student_idx on public.coaching_sessions (student_id);
create index sessions_coach_idx on public.coaching_sessions (coach_id, lesson_date);
create index sessions_enrolment_idx on public.coaching_sessions (enrolment_id);
create table public.coaching_session_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  session_id uuid not null references public.coaching_sessions (id),
  event text not null check (event in ('scheduled', 'rescheduled', 'cancelled', 'completed', 'no_show', 'reopened')),
  old_date timestamptz, new_date timestamptz, reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp()
);
create index session_events_idx on public.coaching_session_events (session_id);

-- ------------------------------------------------------------------ inventory
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null, sort smallint not null default 0, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id)
);
alter table public.tax_rules add foreign key (business_id, category_id) references public.product_categories (business_id, id);
create table public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  location_name text not null, is_default boolean not null default false, is_active boolean not null default true,
  unique (business_id, location_name), unique (business_id, id)
);
create unique index inventory_locations_default on public.inventory_locations (business_id) where is_default;
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  sku text not null check (sku ~ '^[A-Z0-9][A-Z0-9._/-]{1,39}$'),
  product_name text not null check (char_length(product_name) between 2 and 200),
  brand text not null default '', model text not null default '',
  category_id uuid not null,
  classification text not null check (classification in ('new', 'preloved', 'refurbished')),
  track_individually boolean not null default false,   -- each piece has its own cost, condition and photos
  description text not null default '',
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  minimum_stock numeric(12,2) not null default 0 check (minimum_stock >= 0),
  supplier_id uuid,
  classification_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, sku), unique (business_id, id),
  foreign key (business_id, category_id) references public.product_categories (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);
create index products_name_idx on public.products (business_id, lower(product_name));

-- Stock on hand. One row per individually tracked piece, or per stock layer of a pooled product at a location.
-- total_cost is the exact ledger value of the row, so the sum of this table always equals the inventory accounts.
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null,
  location_id uuid not null,
  is_individual boolean not null,
  serial_number text,
  condition text check (condition in ('like_new', 'excellent', 'good', 'fair', 'for_repair')),
  acquisition_cost numeric(14,2) not null default 0 check (acquisition_cost >= 0), -- individual pieces
  repair_cost numeric(14,2) not null default 0 check (repair_cost >= 0),
  additional_cost numeric(14,2) not null default 0 check (additional_cost >= 0),
  total_cost numeric(14,2) not null default 0 check (total_cost >= 0),
  quantity numeric(12,2) not null check (quantity >= 0),
  status text not null default 'available' check (status in ('available', 'reserved', 'sold', 'returned', 'under_inspection', 'under_repair', 'written_off')),
  supplier_id uuid,
  seller_name text,                     -- original owner of a used club
  listing_price numeric(14,2) check (listing_price >= 0),
  final_selling_price numeric(14,2),
  inspection_notes text not null default '',
  reserved_for_sale uuid,
  acquired_at date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  check (not is_individual or quantity in (0, 1)),
  check (quantity > 0 or total_cost = 0),   -- no value without stock
  foreign key (business_id, product_id) references public.products (business_id, id),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);
create index inventory_items_product_idx on public.inventory_items (product_id, location_id);
create unique index inventory_items_serial_once on public.inventory_items (business_id, lower(serial_number)) where serial_number is not null and quantity > 0;

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null,
  inventory_item_id uuid not null,
  location_id uuid not null,
  movement_type text not null check (movement_type in ('opening', 'purchase_receipt', 'purchase_return', 'sale', 'sale_void', 'sale_return', 'adjustment_in', 'adjustment_out',
    'transfer_out', 'transfer_in', 'count_gain', 'count_loss', 'write_off', 'cost_added', 'cost_removed')),
  quantity numeric(12,2) not null,           -- signed
  unit_cost numeric(16,4) not null,
  total_cost numeric(14,2) not null,         -- signed change in stock value
  reference_type text not null,
  reference_id uuid,
  reason text,
  movement_date date not null,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id)
);
create index movements_product_idx on public.inventory_movements (product_id, created_at desc);
create index movements_ref_idx on public.inventory_movements (reference_type, reference_id);
create trigger inventory_movements_immutable before update or delete on public.inventory_movements for each row execute function app.forbid_change();
create trigger inventory_movements_no_truncate before truncate on public.inventory_movements for each statement execute function app.forbid_change();

create table public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  count_number text not null, location_id uuid not null, count_date date not null, notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, count_number),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id)
);
create table public.stock_count_items (
  id uuid primary key default gen_random_uuid(),
  stock_count_id uuid not null references public.stock_counts (id),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null references public.products (id),
  expected_quantity numeric(12,2) not null, counted_quantity numeric(12,2) not null check (counted_quantity >= 0)
);

-- ------------------------------------------------------------------ sales and purchases
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  activity_id uuid not null,
  sale_number text not null,
  invoice_number text,
  invoice_id uuid,
  sale_date date not null,
  valid_until date,
  subtotal numeric(14,2) not null, discount numeric(14,2) not null default 0, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null,
  status text not null check (status in ('quotation', 'order', 'invoiced', 'cancelled', 'void')),
  notes text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, sale_number), unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index sales_date_idx on public.sales (business_id, sale_date desc);
alter table public.inventory_items add foreign key (business_id, reserved_for_sale) references public.sales (business_id, id);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  product_id uuid, inventory_item_id uuid, location_id uuid,
  activity_id uuid not null,
  invoice_item_id uuid references public.invoice_items (id),
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(16,4) not null default 0,
  total_cost numeric(14,2) not null default 0,        -- cost of goods sold for the line
  returned_quantity numeric(12,2) not null default 0,
  returned_cost numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,          -- includes the line's share of the overall discount
  tax_code_id uuid references public.tax_codes (id), tax_rate numeric(6,3) not null default 0, tax_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  unique (sale_id, line_no),
  check (returned_quantity <= quantity and returned_cost <= total_cost),
  foreign key (business_id, product_id) references public.products (business_id, id),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id)
);
create index sale_items_product_idx on public.sale_items (product_id);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  supplier_id uuid not null,
  activity_id uuid not null,
  purchase_number text not null,
  supplier_invoice_number text,
  purchase_date date not null, due_date date not null,
  subtotal numeric(14,2) not null, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null check (total > 0),
  received_total numeric(14,2) not null default 0,    -- billed value: what we owe for goods received
  returned_total numeric(14,2) not null default 0,    -- purchase returns taken off the bill
  amount_paid numeric(14,2) not null default 0,
  balance numeric(14,2) generated always as (received_total - returned_total - amount_paid) stored,
  status text not null check (status in ('ordered', 'part_received', 'received', 'cancelled')),
  notes text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, purchase_number), unique (business_id, id),
  check (received_total <= total and returned_total + amount_paid <= received_total),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create unique index purchases_supplier_invoice_once on public.purchases (business_id, supplier_id, lower(supplier_invoice_number)) where supplier_invoice_number is not null and status <> 'cancelled';
create index purchases_date_idx on public.purchases (business_id, purchase_date desc);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  product_id uuid not null,
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  tax_amount numeric(14,2) not null default 0,        -- tax charged by the supplier is part of the cost
  total numeric(14,2) not null,
  received_quantity numeric(12,2) not null default 0,
  received_total numeric(14,2) not null default 0,
  returned_quantity numeric(12,2) not null default 0,
  returned_total numeric(14,2) not null default 0,
  serial_number text, condition text, seller_name text, listing_price numeric(14,2),
  unique (purchase_id, line_no),
  check (received_quantity <= quantity and received_total <= total and returned_quantity <= received_quantity and returned_total <= received_total),
  foreign key (business_id, product_id) references public.products (business_id, id)
);
alter table public.inventory_items add column purchase_item_id uuid references public.purchase_items (id);
create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  purchase_id uuid not null, receipt_date date not null, total numeric(14,2) not null,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id)
);
create table public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  supplier_id uuid not null, purchase_id uuid not null,
  return_number text not null, return_date date not null, reason text not null,
  total numeric(14,2) not null check (total > 0),
  applied_to_purchase numeric(14,2) not null, unallocated_amount numeric(14,2) not null check (unallocated_amount >= 0),
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, return_number), unique (business_id, id),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);

-- ------------------------------------------------------------------ expenses
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  group_name text not null check (group_name in ('Coaching', 'Trading', 'General')),
  name text not null,
  account_id uuid not null,
  default_activity_code text,
  tax_treatment text not null default 'deductible' check (tax_treatment in ('deductible', 'non_deductible', 'review')), -- preparation only: confirm with a tax agent
  use_purchases boolean not null default false,  -- stock must be bought through Purchases
  sort smallint not null default 0, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id),
  foreign key (business_id, account_id) references public.accounts (business_id, id)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  expense_number text not null,
  activity_id uuid not null, category_id uuid not null, supplier_id uuid,
  inventory_item_id uuid,                 -- refurbishment of one piece: added to its cost
  item_cost_kind text not null default 'repair' check (item_cost_kind in ('repair', 'additional')),
  capitalised boolean not null default false,
  expense_date date not null, due_date date,
  reference text,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0 and tax_amount <= amount), -- tax included in the amount, for information
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0 and amount_paid <= amount),
  balance numeric(14,2) generated always as (case when approval_status = 'approved' then amount - amount_paid else 0 end) stored,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  payment_method text,
  pay_from uuid, paid_by_owner boolean not null default false,
  receipt_url text,                       -- path in private storage
  notes text not null default '',
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected', 'void')),
  approved_by uuid references public.profiles (id), approved_at timestamptz, rejection_reason text,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, expense_number), unique (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, category_id) references public.expense_categories (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id),
  foreign key (business_id, pay_from) references public.bank_accounts (business_id, id)
);
create index expenses_date_idx on public.expenses (business_id, expense_date desc);
create index expenses_pending_idx on public.expenses (business_id) where approval_status = 'pending';

-- ------------------------------------------------------------------ payments
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  payment_number text not null,
  kind text not null check (kind in ('customer_receipt', 'customer_refund', 'supplier_payment', 'supplier_refund', 'expense_payment')),
  direction text generated always as (case when kind in ('customer_receipt', 'supplier_refund') then 'in' else 'out' end) stored,
  customer_id uuid, supplier_id uuid,
  activity_id uuid not null,
  bank_account_id uuid not null,
  payment_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  unallocated_amount numeric(14,2) not null default 0 check (unallocated_amount >= 0 and unallocated_amount <= amount),
  method text not null, reference text, notes text not null default '',
  session_id uuid references public.coaching_sessions (id),  -- money taken in advance for a booked lesson
  status text not null default 'posted' check (status in ('posted', 'void')),
  void_reason text,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, payment_number), unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create index payments_date_idx on public.payments (business_id, payment_date desc);
create index payments_customer_idx on public.payments (customer_id);
create index payments_supplier_idx on public.payments (supplier_id);
-- Where money (or credit) went. Exactly one source: a payment, a credit note or a purchase return.
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  payment_id uuid, credit_note_id uuid, purchase_return_id uuid,
  document_type text not null check (document_type in ('invoice', 'purchase', 'expense', 'refund')),
  document_id uuid not null,
  allocated_amount numeric(14,2) not null check (allocated_amount > 0),
  allocated_on date not null,
  journal_entry_id uuid references public.journal_entries (id), -- only when allocated later than the payment
  voided_at timestamptz,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  check (num_nonnulls(payment_id, credit_note_id, purchase_return_id) = 1),
  foreign key (business_id, payment_id) references public.payments (business_id, id),
  foreign key (business_id, credit_note_id) references public.credit_notes (business_id, id),
  foreign key (business_id, purchase_return_id) references public.purchase_returns (business_id, id)
);
create index allocations_doc_idx on public.payment_allocations (document_type, document_id);
create index allocations_payment_idx on public.payment_allocations (payment_id);

-- ------------------------------------------------------------------ bank statements and reconciliation
create table public.bank_imports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null, file_name text not null, rows_total integer not null, rows_new integer not null,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null,
  import_id uuid references public.bank_imports (id),
  transaction_date date not null,
  description text not null default '',
  debit numeric(14,2) not null default 0 check (debit >= 0),   -- money out, as printed on the statement
  credit numeric(14,2) not null default 0 check (credit >= 0), -- money in
  external_reference text not null default '',
  occurrence smallint not null default 1,                      -- 2nd identical line on the same day, and so on
  reconciliation_status text not null default 'unmatched' check (reconciliation_status in ('unmatched', 'matched', 'reconciled', 'ignored')),
  created_at timestamptz not null default now(),
  check ((debit > 0) <> (credit > 0)),
  unique (bank_account_id, transaction_date, debit, credit, external_reference, description, occurrence),
  unique (business_id, id),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create index bank_transactions_idx on public.bank_transactions (bank_account_id, transaction_date);
create table public.bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null,
  period_start date not null, period_end date not null check (period_end >= period_start),
  statement_balance numeric(14,2) not null,
  reconciled_balance numeric(14,2) not null,
  ledger_balance numeric(14,2) not null,
  outstanding_items jsonb not null default '[]',  -- in the ledger, not yet on the statement
  status text not null default 'completed' check (status in ('completed', 'reopened')),
  completed_by uuid references public.profiles (id), completed_at timestamptz not null default now(),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create table public.bank_matches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_transaction_id uuid not null,
  journal_line_id uuid not null unique references public.journal_entry_lines (id), -- a ledger line can be matched once
  matched_by uuid references public.profiles (id), matched_at timestamptz not null default now(),
  foreign key (business_id, bank_transaction_id) references public.bank_transactions (business_id, id)
);
create index bank_matches_txn_idx on public.bank_matches (bank_transaction_id);

-- ------------------------------------------------------------------ fixed assets
create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  asset_number text not null, name text not null, activity_id uuid not null, supplier_id uuid,
  asset_account_id uuid not null,
  acquired_on date not null, cost numeric(14,2) not null check (cost > 0), residual_value numeric(14,2) not null default 0 check (residual_value >= 0),
  useful_life_months integer not null check (useful_life_months between 1 and 600),
  accumulated_depreciation numeric(14,2) not null default 0 check (accumulated_depreciation >= 0), depreciated_to date,
  status text not null default 'in_use' check (status in ('in_use', 'disposed', 'void')),
  disposed_on date, disposal_proceeds numeric(14,2),
  capital_allowance_note text not null default '', serial_number text, notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, asset_number), unique (business_id, id),
  check (residual_value < cost and accumulated_depreciation <= cost - residual_value),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, asset_account_id) references public.accounts (business_id, id)
);
create table public.depreciation_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  period_end date not null, total numeric(14,2) not null, journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, period_end)
);

-- ------------------------------------------------------------------ e-Invoice records (prepared here, validated only by LHDN)
create table public.einvoice_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_kind text not null check (document_kind in ('invoice', 'credit_note', 'debit_note', 'refund_note', 'self_billed_invoice', 'consolidated')),
  type_code text not null check (type_code in ('01', '02', '03', '04', '11', '12', '13', '14')),
  invoice_id uuid, credit_note_id uuid, purchase_id uuid,
  document_date date not null,
  total numeric(14,2) not null,
  submission_reference text,               -- number typed by a person or returned by MyInvois
  document_uuid text,
  validation_status text not null default 'pending' check (validation_status in ('pending', 'submitted', 'valid', 'rejected', 'cancelled')),
  validated_at timestamptz,
  confirmed_by_authority boolean not null default false, -- only the MyInvois connection (service role) can set this
  rejection_reason text,
  cancellation_status text not null default 'none' check (cancellation_status in ('none', 'requested', 'cancelled')), cancelled_at timestamptz,
  response_payload jsonb,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, id),
  check (validation_status <> 'valid' or (confirmed_by_authority and document_uuid is not null and validated_at is not null)),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id),
  foreign key (business_id, credit_note_id) references public.credit_notes (business_id, id),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id)
);
create table public.einvoice_consolidated_items (
  einvoice_id uuid not null references public.einvoice_documents (id), business_id uuid not null references public.businesses (id),
  invoice_id uuid not null references public.invoices (id), primary key (einvoice_id, invoice_id)
);

-- ------------------------------------------------------------------ files and issued versions
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_type text not null check (document_type in ('receipt', 'supplier_invoice', 'product_photo', 'item_photo', 'logo', 'asset', 'statement', 'other')),
  file_path text not null unique, file_name text not null default '', mime_type text not null default '', size_bytes bigint,
  reference_type text, reference_id uuid,
  retain_until date,
  uploaded_by uuid references public.profiles (id), created_at timestamptz not null default now()
);
create index documents_ref_idx on public.documents (reference_type, reference_id);
-- Exactly what was issued, word for word. A changed customer name or logo never rewrites an old invoice.
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_type text not null, document_id uuid not null, version smallint not null, document_number text not null,
  snapshot jsonb not null, reason text not null default 'issued',
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (document_type, document_id, version)
);
create trigger document_versions_immutable before update or delete on public.document_versions for each row execute function app.forbid_change();

-- ------------------------------------------------------------------ no deletes on business records, audit on everything a person can change
do $$ declare t text; begin
  foreach t in array array['customers', 'suppliers', 'invoices', 'invoice_items', 'credit_notes', 'credit_note_items', 'coaching_enrolments', 'coaching_sessions', 'coaching_session_events',
    'products', 'inventory_items', 'sales', 'purchases', 'purchase_receipts', 'purchase_returns', 'expenses', 'payments', 'payment_allocations', 'bank_accounts', 'bank_reconciliations',
    'fixed_assets', 'depreciation_runs', 'einvoice_documents', 'stock_counts', 'stock_count_items'] loop
    execute format('create trigger %1$s_no_delete before delete on public.%1$s for each row execute function app.forbid_change()', t);
  end loop;
  foreach t in array array['customers', 'suppliers', 'students', 'coaches', 'coaching_packages', 'coaching_enrolments', 'coaching_sessions', 'products', 'inventory_items', 'inventory_locations',
    'product_categories', 'tax_codes', 'tax_rules', 'compliance_rules', 'bank_accounts', 'payment_methods', 'expense_categories', 'invoices', 'credit_notes', 'sales', 'purchases', 'purchase_returns',
    'expenses', 'payments', 'payment_allocations', 'bank_matches', 'bank_reconciliations', 'fixed_assets', 'einvoice_documents', 'documents', 'coaching_locations'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
  foreach t in array array['customers', 'suppliers', 'students', 'coaching_packages', 'coaching_sessions', 'products', 'inventory_items', 'sales', 'purchases', 'expenses', 'einvoice_documents'] loop
    execute format('create trigger %1$s_touch before update on public.%1$s for each row execute function app.touch()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ links that need tables created further down
alter table public.inventory_movements add foreign key (business_id, product_id) references public.products (business_id, id);
alter table public.inventory_movements add foreign key (business_id, location_id) references public.inventory_locations (business_id, id);
alter table public.sale_items add foreign key (business_id, activity_id) references public.business_activities (business_id, id);
alter table public.invoice_items add foreign key (business_id, activity_id) references public.business_activities (business_id, id);

-- >>> 20261224000400_invoices_payments.sql
-- Invoices, credit notes, payments, allocations and refunds. Internal helpers in "app"; checked entry points in "public".

create or replace function app.bank_ledger(p_business uuid, p_bank uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare b public.bank_accounts;
begin
  select * into b from public.bank_accounts where id = p_bank and business_id = p_business;
  if not found then perform app.fail('Choose the bank or cash account.'); end if;
  if not b.is_active then perform app.fail(b.account_name || ' is switched off.'); end if;
  return b.ledger_account_id;
end $$;

create or replace function app.method(p_business uuid, p jsonb) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text := app.txt(p, 'method', true);
begin
  if not exists (select 1 from public.payment_methods where business_id = p_business and code = m and is_active) then perform app.fail('Choose a payment method.'); end if;
  return m;
end $$;

create or replace function app.rev_account(p_business uuid, p_activity uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select app.acc(p_business, case (select code from public.business_activities where id = p_activity) when 'COACH' then 'rev_coaching' when 'NEW' then 'rev_new' when 'PRE' then 'rev_preloved' else 'other_income' end)
$$;

-- Keeps the exact wording of every issued document.
create or replace function app.snapshot(p_type text, p_id uuid, p_reason text default 'issued') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_biz uuid; v_no text; doc jsonb; v_cust uuid; v_supp uuid; v_items jsonb := '[]';
begin
  if p_type = 'invoice' then
    select business_id, invoice_number, to_jsonb(i), customer_id into v_biz, v_no, doc, v_cust from public.invoices i where id = p_id;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.line_no), '[]') into v_items from public.invoice_items x where invoice_id = p_id;
  elsif p_type = 'credit_note' then
    select business_id, credit_note_number, to_jsonb(c) || jsonb_build_object('invoice_number', (select invoice_number from public.invoices where id = c.invoice_id)), customer_id into v_biz, v_no, doc, v_cust from public.credit_notes c where id = p_id;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from public.credit_note_items x where credit_note_id = p_id;
  elsif p_type = 'payment' then
    select business_id, payment_number, to_jsonb(y) || jsonb_build_object('method_name', (select name from public.payment_methods m where m.business_id = y.business_id and m.code = y.method)), customer_id, supplier_id
      into v_biz, v_no, doc, v_cust, v_supp from public.payments y where id = p_id;
    select coalesce(jsonb_agg(jsonb_build_object('document_type', a.document_type, 'number', coalesce(i.invoice_number, pu.purchase_number, e.expense_number, rf.payment_number), 'amount', a.allocated_amount)), '[]') into v_items
      from public.payment_allocations a left join public.invoices i on i.id = a.document_id left join public.purchases pu on pu.id = a.document_id left join public.expenses e on e.id = a.document_id left join public.payments rf on rf.id = a.document_id where a.payment_id = p_id;
  elsif p_type = 'sale' then
    select business_id, sale_number, to_jsonb(s), customer_id into v_biz, v_no, doc, v_cust from public.sales s where id = p_id;
    select coalesce(jsonb_agg(to_jsonb(x) - 'unit_cost' - 'total_cost' - 'returned_cost' order by x.line_no), '[]') into v_items from public.sale_items x where sale_id = p_id;
  elsif p_type = 'purchase' then
    select business_id, purchase_number, to_jsonb(s), supplier_id into v_biz, v_no, doc, v_supp from public.purchases s where id = p_id;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.line_no), '[]') into v_items from public.purchase_items x where purchase_id = p_id;
  elsif p_type = 'expense' then
    select business_id, expense_number, to_jsonb(s) || jsonb_build_object('category', (select name from public.expense_categories where id = s.category_id)), supplier_id into v_biz, v_no, doc, v_supp from public.expenses s where id = p_id;
  end if;
  insert into public.document_versions (business_id, document_type, document_id, version, document_number, reason, created_by, snapshot)
  select v_biz, p_type, p_id, coalesce((select max(version) from public.document_versions where document_type = p_type and document_id = p_id), 0) + 1, v_no, p_reason, auth.uid(),
    jsonb_build_object('document', doc, 'items', v_items,
      'business', (select to_jsonb(b) - 'created_at' - 'updated_at' from public.businesses b where b.id = v_biz),
      'terms', (select jsonb_build_object('invoice_terms', invoice_terms, 'invoice_footer', invoice_footer, 'payment_instructions', payment_instructions, 'accent', document_accent) from public.business_settings where business_id = v_biz),
      'contact', coalesce((select to_jsonb(c) - 'notes' from public.customers c where c.id = v_cust), (select to_jsonb(c) - 'notes' from public.suppliers c where c.id = v_supp)));
end $$;

-- ------------------------------------------------------------------ tax and line arithmetic
create or replace function app.tax_for(p_business uuid, p_applies text, p_category uuid, p_date date) returns public.tax_codes
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.tax_codes; v_code text;
begin
  if not (select sst_registered from public.business_settings where business_id = p_business) then return null; end if;
  select r.tax_code into v_code from public.tax_rules r
    where r.business_id = p_business and r.applies_to = p_applies and (r.category_id is null or r.category_id = p_category)
      and p_date >= r.effective_from and (r.effective_to is null or p_date <= r.effective_to)
    order by (r.category_id is not null) desc, r.effective_from desc limit 1;
  if v_code is null then return null; end if;
  select * into t from public.tax_codes c where c.business_id = p_business and c.code = v_code and c.is_active and p_date >= c.effective_from and (c.effective_to is null or p_date <= c.effective_to)
    order by c.effective_from desc limit 1;
  if not found then perform app.fail('Tax code ' || v_code || ' has no rate for ' || to_char(p_date, 'DD Mon YYYY') || '. Check Tax & Compliance.'); end if;
  return t;
end $$;

-- Prices a list of lines: line discount, share of the overall discount (to the exact sen), tax. Input lines keep all their other fields.
create or replace function app.price_lines(p_business uuid, p_items jsonb, p_discount numeric, p_date date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare i jsonb; res jsonb := '[]'; v_gross numeric; v_disc numeric; v_base numeric := 0; v_run numeric := 0; v_given numeric := 0; v_share numeric; v_net numeric; t public.tax_codes; v_tax numeric; n integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then perform app.fail('Add at least one item.'); end if;
  if jsonb_array_length(p_items) > 100 then perform app.fail('At most 100 lines per document.'); end if;
  for i in select * from jsonb_array_elements(p_items) loop
    v_gross := round(app.qty(i, 'quantity') * app.money(i, 'unit_price'), 2); v_disc := app.money(i, 'discount', 0);
    if v_disc > v_gross then perform app.fail('A line discount is larger than the line.'); end if;
    v_base := v_base + v_gross - v_disc;
  end loop;
  if p_discount > v_base then perform app.fail('The discount is larger than the total.'); end if;
  for i in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    v_gross := round((i ->> 'quantity')::numeric * (i ->> 'unit_price')::numeric, 2); v_disc := app.money(i, 'discount', 0);
    v_run := v_run + v_gross - v_disc;
    v_share := case when v_base = 0 then 0 else round(p_discount * v_run / v_base, 2) - v_given end;  -- running total: shares always add up exactly
    v_given := v_given + v_share;
    v_net := v_gross - v_disc - v_share;
    t := app.tax_for(p_business, i ->> 'tax_applies', nullif(i ->> 'category_id', '')::uuid, p_date);
    v_tax := round(v_net * coalesce(t.rate, 0) / 100, 2);
    res := res || (i || jsonb_build_object('line_no', n, 'gross', v_gross, 'discount', v_disc + v_share, 'net', v_net, 'tax_code_id', t.id, 'tax_rate', coalesce(t.rate, 0), 'tax_amount', v_tax, 'total', v_net + v_tax));
  end loop;
  return res;
end $$;

create or replace function app.sum_of(p_lines jsonb, p_field text) returns numeric language sql immutable as $$ select coalesce(sum((x ->> p_field)::numeric), 0) from jsonb_array_elements(p_lines) x $$;

-- p_lines come from price_lines and carry description, activity_id, account_id. p_extra: more journal lines (cost of goods sold).
create or replace function app.make_invoice(p_business uuid, p_customer uuid, p_activity uuid, p_kind text, p_date date, p_due date, p_lines jsonb, p_notes text, p_extra jsonb default '[]', p_original uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_total numeric := app.sum_of(p_lines, 'total'); l jsonb; v_j jsonb; v_je uuid; v_due date;
begin
  if not exists (select 1 from public.customers where id = p_customer and business_id = p_business) then perform app.fail('Choose a customer.'); end if;
  if v_total <= 0 then perform app.fail('The total must be above zero.'); end if;
  v_due := coalesce(p_due, p_date + (select invoice_due_days from public.business_settings where business_id = p_business));
  if v_due < p_date then perform app.fail('The due date cannot be before the invoice date.'); end if;
  v_no := app.next_number(p_business, case p_kind when 'debit_note' then 'debit_note' else 'invoice' end, p_date);
  insert into public.invoices (id, business_id, customer_id, activity_id, kind, invoice_number, original_invoice_id, issue_date, due_date, subtotal, discount, tax_amount, total, notes, created_by)
    values (v_id, p_business, p_customer, p_activity, p_kind, v_no, p_original, p_date, v_due, app.sum_of(p_lines, 'gross'), app.sum_of(p_lines, 'discount'), app.sum_of(p_lines, 'tax_amount'), v_total, coalesce(p_notes, ''), auth.uid());
  v_j := jsonb_build_array(app.ln(app.acc(p_business, 'ar'), v_total, 0, p_activity, v_no));
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into public.invoice_items (invoice_id, business_id, line_no, activity_id, account_id, description, quantity, unit_price, discount, tax_code_id, tax_rate, tax_amount, net, total, classification_code)
      values (v_id, p_business, (l ->> 'line_no')::smallint, (l ->> 'activity_id')::uuid, (l ->> 'account_id')::uuid, l ->> 'description', (l ->> 'quantity')::numeric, (l ->> 'unit_price')::numeric, (l ->> 'discount')::numeric,
        (l ->> 'tax_code_id')::uuid, (l ->> 'tax_rate')::numeric, (l ->> 'tax_amount')::numeric, (l ->> 'net')::numeric, (l ->> 'total')::numeric, l ->> 'classification_code');
    v_j := v_j || app.ln((l ->> 'account_id')::uuid, 0, (l ->> 'net')::numeric, (l ->> 'activity_id')::uuid, l ->> 'description')
               || app.ln(app.acc(p_business, 'sst_payable'), 0, (l ->> 'tax_amount')::numeric, (l ->> 'activity_id')::uuid, 'SST');
  end loop;
  v_je := app.post(p_business, p_date, 'invoice', v_id, case p_kind when 'package' then 'Coaching package ' when 'coaching' then 'Coaching invoice ' when 'debit_note' then 'Debit note ' else 'Sale ' end || v_no, v_no, p_activity, v_j || p_extra);
  update public.invoices set journal_entry_id = v_je where id = v_id;
  perform app.snapshot('invoice', v_id);
  return v_id;
end $$;

create or replace function app.refresh_invoice(p_id uuid) returns void language sql security definer set search_path = public, pg_temp as $$
  update public.invoices set status = case when total - amount_paid - amount_credited = 0 then case when amount_paid = 0 then 'credited' else 'paid' end when amount_paid + amount_credited > 0 then 'partial' else 'unpaid' end
  where id = p_id and status <> 'void'
$$;
create or replace function app.refresh_expense(p_id uuid) returns void language sql security definer set search_path = public, pg_temp as $$
  update public.expenses set payment_status = case when amount_paid = amount then 'paid' when amount_paid > 0 then 'partial' else 'unpaid' end where id = p_id
$$;

-- Adds (or with a negative amount removes) a paid amount on an open document, with its row locked. Returns the document's activity.
create or replace function app.settle(p_business uuid, p_type text, p_doc uuid, p_amount numeric, p_party uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_bal numeric; v_act uuid; v_party uuid; v_no text; v_ok boolean;
begin
  if p_type = 'invoice' then
    select balance, activity_id, customer_id, invoice_number, status <> 'void' into v_bal, v_act, v_party, v_no, v_ok from public.invoices where id = p_doc and business_id = p_business for update;
  elsif p_type = 'purchase' then
    select balance, activity_id, supplier_id, purchase_number, status <> 'cancelled' into v_bal, v_act, v_party, v_no, v_ok from public.purchases where id = p_doc and business_id = p_business for update;
  elsif p_type = 'expense' then
    select balance, activity_id, supplier_id, expense_number, approval_status = 'approved' into v_bal, v_act, v_party, v_no, v_ok from public.expenses where id = p_doc and business_id = p_business for update;
  end if;
  if v_no is null or not v_ok then perform app.fail('The document to pay was not found or is not open.'); end if;
  if p_amount > 0 and v_party is distinct from p_party then perform app.fail(v_no || ' belongs to someone else.'); end if;
  if p_amount > v_bal then perform app.fail('Only ' || app.rm(v_bal) || ' is outstanding on ' || v_no || '.'); end if;
  if p_type = 'invoice' then update public.invoices set amount_paid = amount_paid + p_amount where id = p_doc; perform app.refresh_invoice(p_doc);
  elsif p_type = 'purchase' then update public.purchases set amount_paid = amount_paid + p_amount where id = p_doc;
  else update public.expenses set amount_paid = amount_paid + p_amount where id = p_doc; perform app.refresh_expense(p_doc); end if;
  return v_act;
end $$;

-- ------------------------------------------------------------------ money in from customers
-- p_allocs: [{invoice_id, amount}]. What is not allocated becomes a customer deposit (liability).
create or replace function app.receive(p_business uuid, p_customer uuid, p_date date, p jsonb, p_allocs jsonb, p_activity uuid, p_session uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_amt numeric := app.money(p, 'amount'); a jsonb; v_used numeric := 0; x numeric; v_act uuid; v_j jsonb; v_je uuid; v_bank uuid := app.uid(p, 'bank_account_id', true); v_ledger uuid;
begin
  if v_amt <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  v_ledger := app.bank_ledger(p_business, v_bank);
  v_no := app.next_number(p_business, 'receipt', p_date);
  insert into public.payments (id, business_id, payment_number, kind, customer_id, activity_id, bank_account_id, payment_date, amount, unallocated_amount, method, reference, notes, session_id, created_by)
    values (v_id, p_business, v_no, 'customer_receipt', p_customer, p_activity, v_bank, p_date, v_amt, v_amt, app.method(p_business, p), app.txt(p, 'reference'), coalesce(app.txt(p, 'notes'), ''), p_session, auth.uid());
  v_j := jsonb_build_array(app.ln(v_ledger, v_amt, 0, p_activity, v_no));
  for a in select * from jsonb_array_elements(coalesce(p_allocs, '[]')) loop
    x := app.money(a, 'amount', 0); if x = 0 then continue; end if;
    v_act := app.settle(p_business, 'invoice', app.uid(a, 'invoice_id', true), x, p_customer);
    insert into public.payment_allocations (business_id, payment_id, document_type, document_id, allocated_amount, allocated_on, created_by) values (p_business, v_id, 'invoice', app.uid(a, 'invoice_id'), x, p_date, auth.uid());
    v_j := v_j || app.ln(app.acc(p_business, 'ar'), 0, x, v_act, (select invoice_number from public.invoices where id = app.uid(a, 'invoice_id')));
    v_used := v_used + x;
  end loop;
  if v_used > v_amt then perform app.fail('You allocated ' || app.rm(v_used) || ' but the payment is ' || app.rm(v_amt) || '.'); end if;
  v_j := v_j || app.ln(app.acc(p_business, 'customer_deposits'), 0, v_amt - v_used, p_activity, 'Customer deposit');
  v_je := app.post(p_business, p_date, 'payment', v_id, 'Payment received ' || v_no, coalesce(app.txt(p, 'reference'), v_no), p_activity, v_j);
  update public.payments set journal_entry_id = v_je, unallocated_amount = v_amt - v_used where id = v_id;
  perform app.snapshot('payment', v_id);
  return v_id;
end $$;

-- Several payments (cash + QR, for example) against one invoice. Anything above the balance stays as the customer's deposit.
create or replace function app.receive_many(p_business uuid, p_invoice uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare x jsonb; i public.invoices;
begin
  for x in select * from jsonb_array_elements(coalesce(p_payments, '[]')) loop
    if app.money(x, 'amount', 0) = 0 then continue; end if;
    select * into i from public.invoices where id = p_invoice for update;
    perform app.receive(p_business, i.customer_id, p_date, x, case when i.balance > 0 then jsonb_build_array(jsonb_build_object('invoice_id', i.id, 'amount', least(i.balance, app.money(x, 'amount')))) else '[]' end, i.activity_id);
  end loop;
end $$;

-- A coach may take money only for own students and only for coaching.
create or replace function app.my_coach_id(p_business uuid) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.coaches where business_id = p_business and profile_id = auth.uid() and status = 'active'
$$;
create or replace function app.my_student(p_business uuid, p_student uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select app.can(p_business, 'coaching.view_all') or (app.my_coach_id(p_business) is not null and exists (
    select 1 from public.students s where s.id = p_student and s.business_id = p_business and (s.coach_id = app.my_coach_id(p_business)
      or exists (select 1 from public.coaching_sessions cs where cs.student_id = s.id and cs.coach_id = app.my_coach_id(p_business)))))
$$;
grant execute on function app.my_coach_id(uuid) to authenticated, service_role;
grant execute on function app.my_student(uuid, uuid) to authenticated, service_role;

-- p: {customer_id, date, amount, method, bank_account_id, reference, notes, activity_id, session_id, allocations: [{invoice_id, amount}]}
create or replace function public.receive_payment(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_cust uuid := app.uid(p, 'customer_id', true); v_id uuid; v_act uuid; v_session uuid := app.uid(p, 'session_id');
begin
  if not app.can(p_business, 'payments.record') then
    perform app.need(p_business, 'coaching.payments');
    if not exists (select 1 from public.students s where s.customer_id = v_cust and app.my_student(p_business, s.id)) then perform app.fail('You can record payments only for your own students.'); end if;
    if exists (select 1 from jsonb_array_elements(coalesce(p -> 'allocations', '[]')) a join public.invoices i on i.id = app.uid(a, 'invoice_id') where i.kind not in ('coaching', 'package')) then perform app.fail('You can record coaching payments only.'); end if;
  end if;
  r := app.idem_begin(p_business, p_key, 'receive_payment', p); if r is not null then return r; end if;
  if not exists (select 1 from public.customers where id = v_cust and business_id = p_business) then perform app.fail('Choose a customer.'); end if;
  if v_session is not null then
    perform 1 from public.coaching_sessions cs join public.students s on s.id = cs.student_id where cs.id = v_session and cs.business_id = p_business and s.customer_id = v_cust and cs.status = 'scheduled' and cs.enrolment_id is null;
    if not found then perform app.fail('That lesson cannot take a deposit.'); end if;
    v_act := app.act(p_business, 'COACH');
  elsif app.txt(p, 'activity_id') is not null then v_act := app.act_in(p_business, p);
  else select i.activity_id into v_act from jsonb_array_elements(coalesce(p -> 'allocations', '[]')) a join public.invoices i on i.id = app.uid(a, 'invoice_id') and i.business_id = p_business limit 1;
    if v_act is null then perform app.fail('Choose a business activity.'); end if;
  end if;
  if (select is_walk_in from public.customers where id = v_cust) and app.money(p, 'amount') > coalesce((select sum(app.money(a, 'amount', 0)) from jsonb_array_elements(coalesce(p -> 'allocations', '[]')) a), 0) then
    perform app.fail('A deposit needs a named customer, not a walk-in.');
  end if;
  v_id := app.receive(p_business, v_cust, app.dt(p, 'date', app.today()), p, p -> 'allocations', v_act, v_session);
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', payment_number, 'unallocated', unallocated_amount) from public.payments where id = v_id));
end $$;

-- ------------------------------------------------------------------ money out to suppliers
-- p: {supplier_id, date, amount, method, bank_account_id, reference, notes, activity_id, allocations: [{document_type, document_id, amount}]}
create or replace function app.pay_out(p_business uuid, p_supplier uuid, p_date date, p jsonb, p_allocs jsonb, p_activity uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_amt numeric := app.money(p, 'amount'); a jsonb; v_used numeric := 0; x numeric; v_act uuid; v_j jsonb := '[]'; v_je uuid; v_bank uuid := app.uid(p, 'bank_account_id', true); v_ledger uuid; v_type text;
begin
  if v_amt <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  v_ledger := app.bank_ledger(p_business, v_bank);
  v_no := app.next_number(p_business, 'payment', p_date);
  insert into public.payments (id, business_id, payment_number, kind, supplier_id, activity_id, bank_account_id, payment_date, amount, unallocated_amount, method, reference, notes, created_by)
    values (v_id, p_business, v_no, 'supplier_payment', p_supplier, p_activity, v_bank, p_date, v_amt, v_amt, app.method(p_business, p), app.txt(p, 'reference'), coalesce(app.txt(p, 'notes'), ''), auth.uid());
  for a in select * from jsonb_array_elements(coalesce(p_allocs, '[]')) loop
    x := app.money(a, 'amount', 0); if x = 0 then continue; end if;
    v_type := app.txt(a, 'document_type', true);
    if v_type not in ('purchase', 'expense') then perform app.fail('Invalid document.'); end if;
    v_act := app.settle(p_business, v_type, app.uid(a, 'document_id', true), x, p_supplier);
    insert into public.payment_allocations (business_id, payment_id, document_type, document_id, allocated_amount, allocated_on, created_by) values (p_business, v_id, v_type, app.uid(a, 'document_id'), x, p_date, auth.uid());
    v_j := v_j || app.ln(app.acc(p_business, 'ap'), x, 0, v_act, coalesce((select purchase_number from public.purchases where id = app.uid(a, 'document_id')), (select expense_number from public.expenses where id = app.uid(a, 'document_id'))));
    v_used := v_used + x;
  end loop;
  if v_used > v_amt then perform app.fail('You allocated ' || app.rm(v_used) || ' but the payment is ' || app.rm(v_amt) || '.'); end if;
  if v_used < v_amt and p_supplier is null then perform app.fail('A payment in advance needs a supplier.'); end if;
  v_j := v_j || app.ln(app.acc(p_business, 'supplier_prepay'), v_amt - v_used, 0, p_activity, 'Paid in advance') || app.ln(v_ledger, 0, v_amt, p_activity, v_no);
  v_je := app.post(p_business, p_date, 'payment', v_id, 'Payment made ' || v_no, coalesce(app.txt(p, 'reference'), v_no), p_activity, v_j);
  update public.payments set journal_entry_id = v_je, unallocated_amount = v_amt - v_used where id = v_id;
  perform app.snapshot('payment', v_id);
  return v_id;
end $$;

create or replace function public.pay_supplier(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid; v_act uuid; v_supp uuid := app.uid(p, 'supplier_id'); a jsonb := p -> 'allocations' -> 0;
begin
  perform app.need(p_business, 'payments.record');
  r := app.idem_begin(p_business, p_key, 'pay_supplier', p); if r is not null then return r; end if;
  if v_supp is not null and not exists (select 1 from public.suppliers where id = v_supp and business_id = p_business) then perform app.fail('Choose a supplier.'); end if;
  if app.txt(p, 'activity_id') is not null then v_act := app.act_in(p_business, p);
  else select activity_id into v_act from (select id, activity_id from public.purchases where business_id = p_business union all select id, activity_id from public.expenses where business_id = p_business) d where d.id = app.uid(coalesce(a, '{}'), 'document_id');
    if v_act is null then perform app.fail('Choose a business activity.'); end if;
  end if;
  v_id := app.pay_out(p_business, v_supp, app.dt(p, 'date', app.today()), p, p -> 'allocations', v_act);
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', payment_number, 'unallocated', unallocated_amount) from public.payments where id = v_id));
end $$;

-- ------------------------------------------------------------------ using credit later, refunds
-- Takes p_amount from a source's unallocated balance (negative puts it back). Returns {party, side, activity}.
create or replace function app.draw(p_business uuid, p_type text, p_id uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_free numeric; v_party uuid; v_side text; v_act uuid;
begin
  if p_type = 'payment' then
    select unallocated_amount, coalesce(customer_id, supplier_id), case kind when 'customer_receipt' then 'customer' when 'supplier_payment' then 'supplier' end, activity_id into v_free, v_party, v_side, v_act
      from public.payments where id = p_id and business_id = p_business and status = 'posted' for update;
  elsif p_type = 'credit_note' then
    select c.unallocated_amount, c.customer_id, 'customer', i.activity_id into v_free, v_party, v_side, v_act from public.credit_notes c join public.invoices i on i.id = c.invoice_id where c.id = p_id and c.business_id = p_business for update of c;
  elsif p_type = 'purchase_return' then
    select c.unallocated_amount, c.supplier_id, 'supplier', i.activity_id into v_free, v_party, v_side, v_act from public.purchase_returns c join public.purchases i on i.id = c.purchase_id where c.id = p_id and c.business_id = p_business for update of c;
  end if;
  if v_side is null then perform app.fail('The original payment or credit was not found.'); end if;
  if p_amount > v_free then perform app.fail('Only ' || app.rm(v_free) || ' is left on that payment or credit.'); end if;
  if p_type = 'payment' then update public.payments set unallocated_amount = unallocated_amount - p_amount where id = p_id;
  elsif p_type = 'credit_note' then update public.credit_notes set unallocated_amount = unallocated_amount - p_amount where id = p_id;
  else update public.purchase_returns set unallocated_amount = unallocated_amount - p_amount where id = p_id; end if;
  return jsonb_build_object('party', v_party, 'side', v_side, 'activity', v_act);
end $$;

create or replace function app.apply(p_business uuid, p_src_type text, p_src uuid, p_doc_type text, p_doc uuid, p_amount numeric, p_date date) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d jsonb; v_act uuid; v_id uuid := gen_random_uuid(); v_je uuid; v_from uuid;
begin
  if p_amount <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  d := app.draw(p_business, p_src_type, p_src, p_amount); v_from := (d ->> 'activity')::uuid;
  if (d ->> 'side' = 'customer') <> (p_doc_type = 'invoice') then perform app.fail('That credit cannot be used here.'); end if;
  v_act := app.settle(p_business, p_doc_type, p_doc, p_amount, (d ->> 'party')::uuid);
  v_je := app.post(p_business, p_date, 'allocation', v_id, case when p_doc_type = 'invoice' then 'Customer deposit used' else 'Supplier credit used' end, null, v_act,
    case when p_doc_type = 'invoice' then jsonb_build_array(app.ln(app.acc(p_business, 'customer_deposits'), p_amount, 0, v_from), app.ln(app.acc(p_business, 'ar'), 0, p_amount, v_act))
         else jsonb_build_array(app.ln(app.acc(p_business, 'ap'), p_amount, 0, v_act), app.ln(app.acc(p_business, 'supplier_prepay'), 0, p_amount, v_from)) end);
  insert into public.payment_allocations (id, business_id, payment_id, credit_note_id, purchase_return_id, document_type, document_id, allocated_amount, allocated_on, journal_entry_id, created_by)
    values (v_id, p_business, case when p_src_type = 'payment' then p_src end, case when p_src_type = 'credit_note' then p_src end, case when p_src_type = 'purchase_return' then p_src end, p_doc_type, p_doc, p_amount, p_date, v_je, auth.uid());
  return v_id;
end $$;

-- p: {source_type, source_id, document_type, document_id, amount, date}
create or replace function public.apply_credit(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid;
begin
  perform app.need(p_business, 'payments.record');
  r := app.idem_begin(p_business, p_key, 'apply_credit', p); if r is not null then return r; end if;
  if coalesce(app.txt(p, 'document_type', true), '') not in ('invoice', 'purchase', 'expense') then perform app.fail('Invalid document.'); end if;
  v_id := app.apply(p_business, app.txt(p, 'source_type', true), app.uid(p, 'source_id', true), app.txt(p, 'document_type'), app.uid(p, 'document_id', true), app.money(p, 'amount'), app.dt(p, 'date', app.today()));
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
end $$;

-- Money back, always tied to the payment or credit note it came from. p: {source_type, source_id, amount, date, bank_account_id, method, reference, notes}
create or replace function public.record_refund(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; d jsonb; v_id uuid := gen_random_uuid(); v_amt numeric; v_date date := app.dt(p, 'date', app.today()); v_bank uuid := app.uid(p, 'bank_account_id', true); v_ledger uuid; v_no text; v_cust boolean; v_act uuid; v_je uuid; v_type text := app.txt(p, 'source_type', true); v_src uuid := app.uid(p, 'source_id', true);
begin
  perform app.need(p_business, 'payments.refund');
  r := app.idem_begin(p_business, p_key, 'record_refund', p); if r is not null then return r; end if;
  v_amt := app.money(p, 'amount'); if v_amt <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  v_ledger := app.bank_ledger(p_business, v_bank);
  d := app.draw(p_business, v_type, v_src, v_amt); v_cust := d ->> 'side' = 'customer'; v_act := (d ->> 'activity')::uuid;
  v_no := app.next_number(p_business, 'refund', v_date);
  insert into public.payments (id, business_id, payment_number, kind, customer_id, supplier_id, activity_id, bank_account_id, payment_date, amount, method, reference, notes, created_by)
    values (v_id, p_business, v_no, case when v_cust then 'customer_refund' else 'supplier_refund' end, case when v_cust then (d ->> 'party')::uuid end, case when not v_cust then (d ->> 'party')::uuid end, v_act, v_bank, v_date, v_amt, app.method(p_business, p), app.txt(p, 'reference'), coalesce(app.txt(p, 'notes'), ''), auth.uid());
  insert into public.payment_allocations (business_id, payment_id, credit_note_id, purchase_return_id, document_type, document_id, allocated_amount, allocated_on, created_by)
    values (p_business, case when v_type = 'payment' then v_src end, case when v_type = 'credit_note' then v_src end, case when v_type = 'purchase_return' then v_src end, 'refund', v_id, v_amt, v_date, auth.uid());
  v_je := app.post(p_business, v_date, 'payment', v_id, case when v_cust then 'Refund to customer ' else 'Refund from supplier ' end || v_no, coalesce(app.txt(p, 'reference'), v_no), v_act,
    case when v_cust then jsonb_build_array(app.ln(app.acc(p_business, 'customer_deposits'), v_amt, 0), app.ln(v_ledger, 0, v_amt))
         else jsonb_build_array(app.ln(v_ledger, v_amt, 0), app.ln(app.acc(p_business, 'supplier_prepay'), 0, v_amt)) end);
  update public.payments set journal_entry_id = v_je where id = v_id;
  perform app.snapshot('payment', v_id);
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'number', v_no));
end $$;

create or replace function app.void_payment(p_business uuid, p_id uuid, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare y public.payments; a public.payment_allocations;
begin
  select * into y from public.payments where id = p_id and business_id = p_business for update;
  if not found or y.status = 'void' then perform app.fail('Payment not found or already void.'); end if;
  if (select source_type from public.journal_entries where id = y.journal_entry_id) = 'expense' then perform app.fail('This payment was entered with its expense. Void the expense instead.'); end if;
  if exists (select 1 from public.payment_allocations where payment_id = y.id and document_type = 'refund' and voided_at is null) then perform app.fail('Part of this payment was refunded. Void the refund first.'); end if;
  for a in select * from public.payment_allocations where payment_id = y.id and voided_at is null for update loop
    perform app.settle(p_business, a.document_type, a.document_id, -a.allocated_amount, null);
    if a.journal_entry_id is not null then perform app.reverse(a.journal_entry_id, greatest(p_date, a.allocated_on), p_reason); end if;
    update public.payment_allocations set voided_at = now() where id = a.id;
  end loop;
  if y.kind in ('customer_refund', 'supplier_refund') then -- give the money back to the source it was drawn from
    for a in select * from public.payment_allocations where document_type = 'refund' and document_id = y.id and voided_at is null for update loop
      perform app.draw(p_business, case when a.payment_id is not null then 'payment' when a.credit_note_id is not null then 'credit_note' else 'purchase_return' end, coalesce(a.payment_id, a.credit_note_id, a.purchase_return_id), -a.allocated_amount);
      update public.payment_allocations set voided_at = now() where id = a.id;
    end loop;
  end if;
  perform app.reverse(y.journal_entry_id, p_date, p_reason);
  update public.payments set status = 'void', void_reason = p_reason, unallocated_amount = 0 where id = y.id;
end $$;

-- ------------------------------------------------------------------ credit notes
-- p_items: [{invoice_item_id, quantity}] or [{invoice_item_id, amount}] (amount before tax). p_extra: stock lines.
create or replace function app.make_credit_note(p_business uuid, p_invoice uuid, p_date date, p_reason text, p_items jsonb, p_restocked boolean, p_extra jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.invoices; x jsonb; it public.invoice_items; v_net numeric; v_tax numeric; v_q numeric; tn numeric := 0; tt numeric := 0; v_total numeric; v_applied numeric; v_id uuid := gen_random_uuid(); v_no text; v_j jsonb := '[]'; v_rows jsonb := '[]'; v_je uuid;
begin
  select * into i from public.invoices where id = p_invoice and business_id = p_business for update;
  if not found or i.status = 'void' then perform app.fail('Invoice not found.'); end if;
  if p_reason is null then perform app.fail('Give a reason for the credit note.'); end if;
  if p_date < i.issue_date then perform app.fail('The date cannot be before the invoice date.'); end if;
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    select * into it from public.invoice_items where id = app.uid(x, 'invoice_item_id', true) and invoice_id = i.id for update;
    if not found then perform app.fail('Invoice line not found.'); end if;
    if app.txt(x, 'quantity') is not null then
      if (x ->> 'quantity') ~ '^0*(\.0*)?$' then continue; end if;
      v_q := app.qty(x, 'quantity');
      if v_q > it.quantity - it.credited_quantity then perform app.fail('Only ' || (it.quantity - it.credited_quantity) || ' of "' || it.description || '" can be returned.'); end if;
      v_net := case when v_q = it.quantity - it.credited_quantity then it.net - it.credited_net else least(round(it.net * v_q / it.quantity, 2), it.net - it.credited_net) end;
    else
      v_q := 0; v_net := app.money(x, 'amount', 0);
      if v_net = 0 then continue; end if;
      if v_net > it.net - it.credited_net then perform app.fail('Only ' || app.rm(it.net - it.credited_net) || ' of "' || it.description || '" can be credited.'); end if;
    end if;
    v_tax := case when v_net = it.net - it.credited_net then it.tax_amount - it.credited_tax when it.net = 0 then 0 else least(round(it.tax_amount * v_net / it.net, 2), it.tax_amount - it.credited_tax) end;
    update public.invoice_items set credited_quantity = credited_quantity + v_q, credited_net = credited_net + v_net, credited_tax = credited_tax + v_tax where id = it.id;
    v_rows := v_rows || jsonb_build_object('id', it.id, 'd', it.description, 'q', v_q, 'n', v_net, 't', v_tax);
    v_j := v_j || app.ln(it.account_id, v_net, 0, it.activity_id, it.description) || app.ln(app.acc(p_business, 'sst_payable'), v_tax, 0, it.activity_id, 'SST');
    tn := tn + v_net; tt := tt + v_tax;
  end loop;
  v_total := tn + tt;
  if v_total <= 0 then perform app.fail('Choose what to credit.'); end if;
  v_applied := least(v_total, i.balance);
  v_no := app.next_number(p_business, 'credit_note', p_date);
  insert into public.credit_notes (id, business_id, customer_id, invoice_id, credit_note_number, issue_date, reason, net, tax_amount, total, applied_to_invoice, unallocated_amount, restocked, created_by)
    values (v_id, p_business, i.customer_id, i.id, v_no, p_date, p_reason, tn, tt, v_total, v_applied, v_total - v_applied, p_restocked, auth.uid());
  insert into public.credit_note_items (credit_note_id, business_id, invoice_item_id, description, quantity, net, tax_amount, total)
    select v_id, p_business, (z ->> 'id')::uuid, z ->> 'd', (z ->> 'q')::numeric, (z ->> 'n')::numeric, (z ->> 't')::numeric, (z ->> 'n')::numeric + (z ->> 't')::numeric from jsonb_array_elements(v_rows) z;
  v_j := v_j || app.ln(app.acc(p_business, 'ar'), 0, v_applied, i.activity_id, i.invoice_number) || app.ln(app.acc(p_business, 'customer_deposits'), 0, v_total - v_applied, i.activity_id, 'Credit owed to customer');
  v_je := app.post(p_business, p_date, 'credit_note', v_id, 'Credit note ' || v_no || ' for ' || i.invoice_number, v_no, i.activity_id, v_j || p_extra);
  update public.credit_notes set journal_entry_id = v_je where id = v_id;
  update public.invoices set amount_credited = amount_credited + v_applied where id = i.id;
  perform app.refresh_invoice(i.id);
  perform app.snapshot('credit_note', v_id);
  return v_id;
end $$;

-- ------------------------------------------------------------------ service invoices and debit notes
-- p: {customer_id, date, due_date, discount, notes, items: [{description, quantity, unit_price, discount}], payments: [...]}
create or replace function public.create_coaching_invoice(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_date date := app.dt(p, 'date', app.today()); v_act uuid; v_lines jsonb; v_id uuid;
begin
  perform app.need(p_business, 'sales.create', 'coaching.manage');
  r := app.idem_begin(p_business, p_key, 'create_coaching_invoice', p); if r is not null then return r; end if;
  v_act := app.act(p_business, 'COACH');
  select jsonb_agg(jsonb_build_object('description', app.txt(x, 'description', true), 'quantity', x ->> 'quantity', 'unit_price', x ->> 'unit_price', 'discount', x ->> 'discount', 'classification_code', x ->> 'classification_code',
    'activity_id', v_act, 'account_id', app.acc(p_business, 'rev_coaching'), 'tax_applies', 'coaching')) into v_lines from jsonb_array_elements(coalesce(p -> 'items', '[]')) x;
  v_id := app.make_invoice(p_business, app.uid(p, 'customer_id', true), v_act, 'coaching', v_date, app.dt(p, 'due_date', v_date + (select invoice_due_days from public.business_settings where business_id = p_business)), app.price_lines(p_business, v_lines, app.money(p, 'discount', 0), v_date), app.txt(p, 'notes'));
  if exists (select 1 from public.invoices i join public.customers c on c.id = i.customer_id where i.id = v_id and c.is_walk_in) then perform app.fail('Choose a named customer.'); end if;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
  perform app.receive_many(p_business, v_id, v_date, p -> 'payments');
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', invoice_number, 'balance', balance) from public.invoices where id = v_id));
end $$;

create or replace function public.create_debit_note(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; i public.invoices; it public.invoice_items; v_id uuid; v_date date := app.dt(p, 'date', app.today()); v_lines jsonb;
begin
  perform app.need(p_business, 'sales.refund');
  r := app.idem_begin(p_business, p_key, 'create_debit_note', p); if r is not null then return r; end if;
  select * into i from public.invoices where id = app.uid(p, 'invoice_id', true) and business_id = p_business and status <> 'void' and kind <> 'debit_note';
  if not found then perform app.fail('Invoice not found.'); end if;
  if v_date < i.issue_date then perform app.fail('The date cannot be before the invoice date.'); end if;
  select * into it from public.invoice_items where invoice_id = i.id order by line_no limit 1;
  v_lines := jsonb_build_array(jsonb_build_object('description', app.txt(p, 'reason', true) || ' (' || i.invoice_number || ')', 'quantity', '1', 'unit_price', p ->> 'amount', 'activity_id', i.activity_id, 'account_id', app.rev_account(p_business, i.activity_id),
    'tax_applies', case (select code from public.business_activities where id = i.activity_id) when 'COACH' then 'coaching' when 'NEW' then 'new' when 'PRE' then 'preloved' else 'other' end));
  v_id := app.make_invoice(p_business, i.customer_id, i.activity_id, 'debit_note', v_date, null, app.price_lines(p_business, v_lines, 0, v_date), app.txt(p, 'notes'), '[]', i.id);
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', invoice_number) from public.invoices where id = v_id));
end $$;

-- >>> 20261224000500_coaching_inventory.sql
-- Contacts, coaching and stock.

-- ------------------------------------------------------------------ contacts
-- Saving checks updated_at: if someone else changed the record first, nothing is overwritten.
create or replace function app.stale(p jsonb, p_current timestamptz) returns void language plpgsql immutable as $$
begin
  if app.txt(p, 'updated_at') is not null and (p ->> 'updated_at')::timestamptz <> p_current then perform app.fail('Someone else changed this record. Reload the page to see the latest version.'); end if;
end $$;

create or replace function app.save_contact(p_table text, p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_name text := app.txt(p, 'name', true); v_phone text := app.txt(p, 'phone'); v_email text := lower(app.txt(p, 'email')); v_ts timestamptz; v_dup text; v_idt text := app.txt(p, 'id_type');
begin
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform app.fail('Enter a valid email address.'); end if;
  if v_phone is not null and v_phone !~ '^[0-9+() -]{6,25}$' then perform app.fail('Enter a valid phone number.'); end if;
  execute format('select name from public.%I where business_id = $1 and id is distinct from $2 and (phone_key = nullif(right(regexp_replace(coalesce($3, ''''), ''\D'', '''', ''g''), 9), '''') or email = $4) limit 1', p_table)
    into v_dup using p_business, v_id, v_phone, v_email;
  if v_dup is not null then perform app.fail('This phone or email already belongs to ' || v_dup || '.'); end if;
  if v_id is null then
    execute format('insert into public.%I (business_id, name) values ($1, $2) returning id', p_table) into v_id using p_business, v_name;
  else
    execute format('select updated_at from public.%I where id = $1 and business_id = $2 for update', p_table) into v_ts using v_id, p_business;
    if v_ts is null then perform app.fail('Record not found.'); end if;
    perform app.stale(p, v_ts);
  end if;
  execute format('update public.%I set name = $2, phone = $3, email = $4, address = $5, city = $6, postcode = $7, state = $8, country = coalesce($9, ''MYS''), id_type = $10, id_number = $11, tax_identification = $12, sst_number = $13, notes = coalesce($14, ''''), is_active = $15 where id = $1', p_table)
    using v_id, v_name, v_phone, v_email, app.txt(p, 'address'), app.txt(p, 'city'), app.txt(p, 'postcode'), app.txt(p, 'state'), app.txt(p, 'country'), v_idt, app.txt(p, 'id_number'), upper(app.txt(p, 'tax_identification')), app.txt(p, 'sst_number'), app.txt(p, 'notes'), app.bool(p, 'is_active', true);
  return v_id;
exception when unique_violation then perform app.fail('A record with this name, phone or email already exists.');
  when check_violation then perform app.fail('Check the details and try again.');
end $$;

create or replace function public.save_customer(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'customers.manage');
  if exists (select 1 from public.customers where id = app.uid(p, 'id') and is_walk_in) then perform app.fail('The walk-in customer cannot be changed.'); end if;
  return app.save_contact('customers', p_business, p);
end $$;
create or replace function public.save_supplier(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.need(p_business, 'suppliers.manage');
  v := app.save_contact('suppliers', p_business, p);
  update public.suppliers set contact_name = app.txt(p, 'contact_name'), products_supplied = coalesce(app.txt(p, 'products_supplied'), ''), supplier_type = coalesce(app.txt(p, 'supplier_type'), 'company') where id = v;
  return v;
end $$;

-- ------------------------------------------------------------------ coaching set-up
create or replace function public.save_coach(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_prof uuid := app.uid(p, 'profile_id');
begin
  perform app.need(p_business, 'coaching.manage');
  if v_prof is not null and not exists (select 1 from public.business_members where business_id = p_business and user_id = v_prof) then perform app.fail('Choose a team member.'); end if;
  if v_id is null then insert into public.coaches (business_id, display_name) values (p_business, app.txt(p, 'display_name', true)) returning id into v_id; end if;
  update public.coaches set display_name = app.txt(p, 'display_name', true), phone = app.txt(p, 'phone'), profile_id = v_prof, status = case when app.bool(p, 'is_active', true) then 'active' else 'inactive' end where id = v_id and business_id = p_business;
  if not found then perform app.fail('Coach not found.'); end if;
  return v_id;
exception when unique_violation then perform app.fail('That login is already linked to another coach.');
end $$;

create or replace function public.save_package(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); k public.coaching_packages;
begin
  perform app.need(p_business, 'coaching.manage');
  if v_id is null then insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price) values (p_business, app.txt(p, 'package_name', true), app.txt(p, 'lesson_type', true), 1, 0) returning id into v_id;
  else select * into k from public.coaching_packages where id = v_id and business_id = p_business for update; if not found then perform app.fail('Package not found.'); end if; perform app.stale(p, k.updated_at); end if;
  update public.coaching_packages set package_name = app.txt(p, 'package_name', true), lesson_type = app.txt(p, 'lesson_type', true), session_count = app.qty(p, 'session_count')::integer, price = app.money(p, 'price'),
    duration_minutes = app.qty(p, 'duration_minutes', 60)::integer, validity_days = app.txt(p, 'validity_days')::integer, is_active = app.bool(p, 'is_active', true) where id = v_id;
  return v_id;
exception when unique_violation then perform app.fail('A package with this name already exists.');
  when check_violation or invalid_text_representation then perform app.fail('Check the lesson type, sessions, length and validity.');
end $$;

create or replace function public.save_coaching_location(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id');
begin
  perform app.need(p_business, 'coaching.manage');
  if v_id is null then insert into public.coaching_locations (business_id, name) values (p_business, app.txt(p, 'name', true)) returning id into v_id;
  else update public.coaching_locations set name = app.txt(p, 'name', true), is_active = app.bool(p, 'is_active', true) where id = v_id and business_id = p_business; end if;
  return v_id;
exception when unique_violation then perform app.fail('That location already exists.');
end $$;

-- A student is a customer who takes lessons. p: {id?, customer_id?, name, phone, email, coach_id, registration_date, handicap, notes}
create or replace function public.save_student(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_cust uuid := app.uid(p, 'customer_id'); v_coach uuid := app.uid(p, 'coach_id'); s public.students;
begin
  perform app.need(p_business, 'coaching.record');
  if not app.can(p_business, 'coaching.view_all') then
    v_coach := app.my_coach_id(p_business);
    if v_coach is null then perform app.fail('Your login is not linked to a coach yet. Ask the owner.'); end if;
    if v_id is not null and not app.my_student(p_business, v_id) then perform app.fail('You can change only your own students.'); end if;
    if v_id is null and v_cust is not null then perform app.fail('Ask the owner or manager to add an existing customer as a student.'); end if;
  end if;
  if v_coach is not null and not exists (select 1 from public.coaches where id = v_coach and business_id = p_business) then perform app.fail('Choose a coach.'); end if;
  if v_id is not null then
    select * into s from public.students where id = v_id and business_id = p_business for update;
    if not found then perform app.fail('Student not found.'); end if;
    perform app.stale(p, s.updated_at);
    if not app.can(p_business, 'coaching.view_all') then v_coach := s.coach_id; end if;
    update public.customers set name = app.txt(p, 'name', true), phone = app.txt(p, 'phone'), email = lower(app.txt(p, 'email')) where id = s.customer_id;
    update public.students set coach_id = v_coach, handicap = app.txt(p, 'handicap'), notes = coalesce(app.txt(p, 'notes'), ''), registration_date = app.dt(p, 'registration_date', s.registration_date), is_active = app.bool(p, 'is_active', true) where id = v_id;
    return v_id;
  end if;
  if v_cust is null then v_cust := app.save_contact('customers', p_business, (p - 'id' - 'notes' - 'updated_at')); end if;
  if not exists (select 1 from public.customers where id = v_cust and business_id = p_business and not is_walk_in) then perform app.fail('Choose a customer.'); end if;
  insert into public.students (business_id, customer_id, coach_id, registration_date, handicap, notes) values (p_business, v_cust, v_coach, app.dt(p, 'registration_date', app.today()), app.txt(p, 'handicap'), coalesce(app.txt(p, 'notes'), '')) returning id into v_id;
  return v_id;
exception when unique_violation then perform app.fail('This person is already a student, or the phone or email is already used.');
end $$;

-- ------------------------------------------------------------------ packages sold: the money is a liability until lessons are given
-- p: {student_id, package_id, coach_id, date, due_date, price?, discount, notes, renewed_from, payments: [...]}
create or replace function public.sell_package(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; k public.coaching_packages; s public.students; v_date date := app.dt(p, 'date', app.today()); v_price numeric; v_act uuid; v_lines jsonb; v_inv uuid; v_id uuid; v_coach uuid;
begin
  perform app.need(p_business, 'coaching.record');
  r := app.idem_begin(p_business, p_key, 'sell_package', p); if r is not null then return r; end if;
  select * into s from public.students where id = app.uid(p, 'student_id', true) and business_id = p_business;
  if not found or not app.my_student(p_business, s.id) then perform app.fail('Choose a student.'); end if;
  select * into k from public.coaching_packages where id = app.uid(p, 'package_id', true) and business_id = p_business and is_active;
  if not found then perform app.fail('Choose a package.'); end if;
  v_price := app.money(p, 'price', k.price);
  if (v_price <> k.price or app.money(p, 'discount', 0) > 0) and not app.can(p_business, 'coaching.manage') then perform app.fail('Only a manager can change the package price.'); end if;
  v_coach := coalesce(app.uid(p, 'coach_id'), s.coach_id);
  if v_coach is not null and not exists (select 1 from public.coaches where id = v_coach and business_id = p_business) then perform app.fail('Choose a coach.'); end if;
  v_act := app.act(p_business, 'COACH');
  v_lines := app.price_lines(p_business, jsonb_build_array(jsonb_build_object('description', k.package_name || ' (' || k.session_count || case when k.session_count = 1 then ' session)' else ' sessions)' end, 'quantity', '1', 'unit_price', v_price,
    'activity_id', v_act, 'account_id', app.acc(p_business, 'unearned_coaching'), 'tax_applies', 'coaching')), app.money(p, 'discount', 0), v_date);
  v_inv := app.make_invoice(p_business, s.customer_id, v_act, 'package', v_date, app.dt(p, 'due_date', v_date + (select invoice_due_days from public.business_settings where business_id = p_business)), v_lines, app.txt(p, 'notes'));
  insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, net_amount, recognition_policy, renewed_from)
    values (p_business, s.id, k.id, v_coach, v_inv, k.package_name, k.lesson_type, v_date, v_date + k.validity_days, k.session_count, app.sum_of(v_lines, 'net'), (select coaching_recognition from public.business_settings where business_id = p_business),
      (select id from public.coaching_enrolments where id = app.uid(p, 'renewed_from') and student_id = s.id)) returning id into v_id;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
  perform app.receive_many(p_business, v_inv, v_date, p -> 'payments');
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', v_id, 'invoice_id', id, 'number', invoice_number, 'balance', balance) from public.invoices where id = v_inv));
end $$;

create or replace function app.need_session(p_business uuid, p_id uuid) returns public.coaching_sessions
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions;
begin
  perform app.need(p_business, 'coaching.record');
  select * into s from public.coaching_sessions where id = p_id and business_id = p_business for update;
  if not found or not (app.can(p_business, 'coaching.view_all') or s.coach_id = app.my_coach_id(p_business)) then perform app.fail('Lesson not found.'); end if;
  return s;
end $$;

-- Moves value from liability to revenue when a package session is used, or bills a single lesson.
create or replace function app.earn_lesson(p_session uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_amt numeric; v_k integer; v_je uuid; v_act uuid; v_inv uuid; v_cust uuid; d record; v_bal numeric; v_who text;
begin
  select * into s from public.coaching_sessions where id = p_session for update;
  select st.customer_id, c.name into v_cust, v_who from public.students st join public.customers c on c.id = st.customer_id where st.id = s.student_id;
  v_act := s.activity_id;
  if s.enrolment_id is not null then
    select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
    if e.status <> 'active' or e.completed_sessions >= e.purchased_sessions then perform app.fail('This package has no sessions left.'); end if;
    v_k := e.completed_sessions + 1;
    v_amt := case when v_k = e.purchased_sessions then e.net_amount - e.recognised_amount - e.released_amount
                  when e.recognition_policy = 'on_completion' then 0
                  else round(e.net_amount * v_k / e.purchased_sessions, 2) - e.recognised_amount end;
    if v_amt > 0 then
      v_je := app.post(s.business_id, p_date, 'lesson', s.id, 'Lesson ' || v_k || ' of ' || e.purchased_sessions || ', ' || e.package_name || ', ' || v_who, null, v_act,
        jsonb_build_array(app.ln(app.acc(s.business_id, 'unearned_coaching'), v_amt, 0), app.ln(app.acc(s.business_id, 'rev_coaching'), 0, v_amt)));
    end if;
    update public.coaching_enrolments set completed_sessions = v_k, recognised_amount = recognised_amount + v_amt, status = case when v_k = purchased_sessions then 'completed' else 'active' end where id = e.id;
    update public.coaching_sessions set recognised_amount = v_amt, recognition_entry_id = v_je where id = s.id;
  elsif s.fee > 0 then
    v_inv := app.make_invoice(s.business_id, v_cust, v_act, 'coaching', p_date, null, app.price_lines(s.business_id, jsonb_build_array(jsonb_build_object(
      'description', case s.lesson_type when 'private' then 'Private lesson' when 'group' then 'Group lesson' when 'on_course_9' then '9-hole on-course coaching' when 'on_course_18' then '18-hole on-course coaching' when 'programme' then 'Training programme' else 'Coaching' end
        || ', ' || to_char(s.lesson_date at time zone 'Asia/Kuala_Lumpur', 'DD Mon YYYY') || case when s.location <> '' then ', ' || s.location else '' end,
      'quantity', '1', 'unit_price', s.fee, 'activity_id', v_act, 'account_id', app.acc(s.business_id, 'rev_coaching'), 'tax_applies', 'coaching')), 0, p_date), '');
    update public.coaching_sessions set invoice_id = v_inv, recognised_amount = (select total - tax_amount from public.invoices where id = v_inv) where id = s.id;
    for d in select id, unallocated_amount from public.payments where session_id = s.id and status = 'posted' and unallocated_amount > 0 order by payment_date loop -- deposits taken for this lesson
      select balance into v_bal from public.invoices where id = v_inv;
      exit when v_bal = 0;
      perform app.apply(s.business_id, 'payment', d.id, 'invoice', v_inv, least(v_bal, d.unallocated_amount), p_date);
    end loop;
    perform app.receive_many(s.business_id, v_inv, p_date, p_payments);
  end if;
end $$;

-- p: {student_ids: [], coach_id, use_package: bool, enrolment_id?, lesson_type, lesson_at (ISO), duration, location, fee, notes, completed: bool, payments: [...]}
create or replace function public.create_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_coach uuid := app.uid(p, 'coach_id'); v_at timestamptz; v_ids uuid[]; v_st uuid; v_enr uuid; v_group uuid; v_id uuid; v_fee numeric; v_done boolean := app.bool(p, 'completed'); v_out jsonb := '[]'; v_day date; v_pkg boolean := app.bool(p, 'use_package'); v_type text := app.txt(p, 'lesson_type', true);
begin
  perform app.need(p_business, 'coaching.record');
  r := app.idem_begin(p_business, p_key, 'create_lesson', p); if r is not null then return r; end if;
  if not app.can(p_business, 'coaching.view_all') then v_coach := app.my_coach_id(p_business); end if;
  if not exists (select 1 from public.coaches where id = v_coach and business_id = p_business and status = 'active') then perform app.fail('Choose a coach.'); end if;
  begin v_at := app.txt(p, 'lesson_at', true)::timestamptz; exception when others then perform app.fail('Enter the lesson date and time.'); end;
  v_day := (v_at at time zone 'Asia/Kuala_Lumpur')::date;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'student_ids', '[]')) x;
  if coalesce(array_length(v_ids, 1), 0) = 0 then perform app.fail('Choose a student.'); end if;
  if array_length(v_ids, 1) > 30 then perform app.fail('At most 30 students in one lesson.'); end if;
  if array_length(v_ids, 1) > 1 then v_group := gen_random_uuid(); end if;
  v_fee := case when v_pkg then 0 else app.money(p, 'fee', 0) end;
  if v_done and v_day > app.today() then perform app.fail('A future lesson cannot be marked as done.'); end if;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then
    perform app.need(p_business, 'payments.record', 'coaching.payments');
    if not v_done or v_pkg or v_group is not null then perform app.fail('Record the payment on the lesson after saving it.'); end if;
  end if;
  foreach v_st in array v_ids loop
    if not exists (select 1 from public.students where id = v_st and business_id = p_business) or not app.my_student(p_business, v_st) then perform app.fail('Choose a student.'); end if;
    v_enr := null;
    if v_pkg then
      select e.id into v_enr from public.coaching_enrolments e where e.student_id = v_st and e.status = 'active' and (app.uid(p, 'enrolment_id') is null or e.id = app.uid(p, 'enrolment_id')) and (e.expiry_date is null or e.expiry_date >= v_day)
        and e.purchased_sessions - e.completed_sessions - (select count(*) from public.coaching_sessions c where c.enrolment_id = e.id and c.status = 'scheduled') > 0
        order by e.expiry_date nulls last, e.created_at limit 1 for update;
      if v_enr is null then perform app.fail((select c.name from public.students s join public.customers c on c.id = s.customer_id where s.id = v_st) || ' has no package session left for this date.'); end if;
    end if;
    insert into public.coaching_sessions (business_id, student_id, coach_id, enrolment_id, activity_id, group_id, lesson_type, location, lesson_date, duration, fee, coaching_notes, created_by)
      values (p_business, v_st, v_coach, v_enr, app.act(p_business, 'COACH'), v_group, v_type, coalesce(app.txt(p, 'location'), ''), v_at, app.qty(p, 'duration', 60)::integer, v_fee, coalesce(app.txt(p, 'notes'), ''), auth.uid()) returning id into v_id;
    insert into public.coaching_session_events (business_id, session_id, event, new_date, created_by) values (p_business, v_id, 'scheduled', v_at, auth.uid());
    if v_done then
      perform app.earn_lesson(v_id, v_day, p -> 'payments');
      update public.coaching_sessions set status = 'completed', completed_at = now() where id = v_id;
      insert into public.coaching_session_events (business_id, session_id, event, created_by) values (p_business, v_id, 'completed', auth.uid());
    end if;
    v_out := v_out || to_jsonb(v_id);
  end loop;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'ids', v_out));
exception when check_violation then perform app.fail('Check the lesson type and length.');
end $$;

-- p: {session_id, action: complete|cancel|no_show|reschedule|reopen, charge?: bool, date?, new_at?, reason?, notes?, payments?}
create or replace function public.update_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; s public.coaching_sessions; v_action text := app.txt(p, 'action', true); v_day date; v_new timestamptz; v_reason text := app.txt(p, 'reason'); v_inv public.invoices; e public.coaching_enrolments;
begin
  s := app.need_session(p_business, app.uid(p, 'session_id', true));
  r := app.idem_begin(p_business, p_key, 'update_lesson', p); if r is not null then return r; end if;
  v_day := (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date;
  if v_action = 'notes' then update public.coaching_sessions set coaching_notes = coalesce(app.txt(p, 'notes'), '') where id = s.id; return app.idem_end(p_business, p_key, jsonb_build_object('id', s.id)); end if;
  if v_action in ('complete', 'cancel', 'no_show', 'reschedule') and s.status <> 'scheduled' then perform app.fail('This lesson is already ' || replace(s.status, '_', ' ') || '.'); end if;
  if v_action = 'complete' or (v_action = 'no_show' and app.bool(p, 'charge')) then
    if v_day > app.today() then perform app.fail('A future lesson cannot be closed yet.'); end if;
    if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
    perform app.earn_lesson(s.id, app.dt(p, 'date', v_day), p -> 'payments');
    update public.coaching_sessions set status = case v_action when 'complete' then 'completed' else 'no_show' end, completed_at = now(), coaching_notes = coalesce(app.txt(p, 'notes'), coaching_notes) where id = s.id;
  elsif v_action in ('cancel', 'no_show') then
    if v_action = 'cancel' and v_reason is null then perform app.fail('Give a reason.'); end if;
    update public.coaching_sessions set status = case v_action when 'cancel' then 'cancelled' else 'no_show' end where id = s.id;
  elsif v_action = 'reschedule' then
    begin v_new := app.txt(p, 'new_at', true)::timestamptz; exception when others then perform app.fail('Enter the new date and time.'); end;
    update public.coaching_sessions set lesson_date = v_new, location = coalesce(app.txt(p, 'location'), location) where id = s.id;
  elsif v_action = 'reopen' then -- undo a mistake: the accounting is reversed, never erased
    perform app.need(p_business, 'journals.reverse', 'coaching.manage');
    if s.status = 'scheduled' then perform app.fail('This lesson is still open.'); end if;
    if v_reason is null then perform app.fail('Give a reason.'); end if;
    if s.invoice_id is not null then
      select * into v_inv from public.invoices where id = s.invoice_id for update;
      if v_inv.amount_paid > 0 or v_inv.amount_credited > 0 then perform app.fail('Invoice ' || v_inv.invoice_number || ' has payments or credits. Void those first.'); end if;
      perform app.reverse(v_inv.journal_entry_id, greatest(app.today(), v_inv.issue_date), v_reason);
      update public.invoices set status = 'void' where id = v_inv.id;
    elsif s.enrolment_id is not null and s.completed_at is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed.'); end if;
      if s.recognised_amount > 0 and exists (select 1 from public.coaching_sessions x where x.enrolment_id = e.id and x.completed_at > s.completed_at) then perform app.fail('Reopen the latest lesson of this package first.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, app.today(), v_reason); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - 1, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  else perform app.fail('Unknown action.');
  end if;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, new_date, reason, created_by)
    values (p_business, s.id, case v_action when 'complete' then 'completed' when 'cancel' then 'cancelled' when 'reschedule' then 'rescheduled' when 'reopen' then 'reopened' else 'no_show' end, s.lesson_date, v_new, v_reason, auth.uid());
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status, 'invoice_id', invoice_id) from public.coaching_sessions where id = s.id));
end $$;

-- Ends a package early. expire: what is left becomes income. refund: a credit note for refund_amount (before tax), the rest becomes income.
create or replace function public.end_package(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; e public.coaching_enrolments; v_mode text := app.txt(p, 'mode', true); v_date date := app.dt(p, 'date', app.today()); v_left numeric; v_ref numeric := 0; v_cn uuid; v_item uuid; v_reason text := app.txt(p, 'reason', true); v_keep numeric;
begin
  perform app.need(p_business, 'coaching.manage');
  r := app.idem_begin(p_business, p_key, 'end_package', p); if r is not null then return r; end if;
  select * into e from public.coaching_enrolments where id = app.uid(p, 'enrolment_id', true) and business_id = p_business for update;
  if not found or e.status <> 'active' then perform app.fail('This package is not active.'); end if;
  v_left := e.net_amount - e.recognised_amount - e.released_amount;
  if v_mode = 'refund' then
    perform app.need(p_business, 'sales.refund');
    v_ref := app.money(p, 'refund_amount');
    if v_ref <= 0 or v_ref > v_left then perform app.fail('The credit must be between RM 0.01 and ' || app.rm(v_left) || ' (value of the unused sessions).'); end if;
    select id into v_item from public.invoice_items where invoice_id = e.invoice_id;
    v_cn := app.make_credit_note(p_business, e.invoice_id, v_date, v_reason, jsonb_build_array(jsonb_build_object('invoice_item_id', v_item, 'amount', v_ref)), false);
  elsif v_mode <> 'expire' then perform app.fail('Choose what to do with the unused sessions.');
  end if;
  v_keep := v_left - v_ref;
  if v_keep > 0 then
    perform app.post(p_business, v_date, 'package_end', e.id, 'Package ended: ' || e.package_name || ' (' || v_reason || ')', null, app.act(p_business, 'COACH'),
      jsonb_build_array(app.ln(app.acc(p_business, 'unearned_coaching'), v_keep, 0), app.ln(app.acc(p_business, 'rev_coaching'), 0, v_keep)));
  end if;
  update public.coaching_enrolments set recognised_amount = recognised_amount + v_keep, released_amount = released_amount + v_ref, status = case v_mode when 'expire' then 'expired' else 'cancelled' end where id = e.id;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, reason, created_by) select p_business, id, 'cancelled', lesson_date, 'Package ended', auth.uid() from public.coaching_sessions where enrolment_id = e.id and status = 'scheduled';
  update public.coaching_sessions set status = 'cancelled' where enrolment_id = e.id and status = 'scheduled';
  return app.idem_end(p_business, p_key, jsonb_build_object('id', e.id, 'credit_note_id', v_cn));
end $$;

-- ------------------------------------------------------------------ stock engine
create or replace function app.inv_account(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.acc(p_business, case p_class when 'new' then 'inventory_new' else 'inventory_preloved' end) $$;
create or replace function app.cogs_account(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.acc(p_business, case p_class when 'new' then 'cogs_new' else 'cogs_preloved' end) $$;
create or replace function app.class_activity(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.act(p_business, case p_class when 'new' then 'NEW' else 'PRE' end) $$;
create or replace function app.default_location(p_business uuid) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.inventory_locations where business_id = p_business and is_default $$;

-- Locks the product: all stock changes of one product happen one after another.
create or replace function app.lock_product(p_business uuid, p_product uuid) returns public.products
language plpgsql security definer set search_path = public, pg_temp as $$
declare x public.products;
begin
  select * into x from public.products where id = p_product and business_id = p_business for update;
  if not found then perform app.fail('Choose a product.'); end if;
  return x;
end $$;

create or replace function app.move(p_item uuid, p_type text, p_qty numeric, p_cost numeric, p_ref text, p_ref_id uuid, p_date date, p_reason text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.inventory_movements (business_id, product_id, inventory_item_id, location_id, movement_type, quantity, unit_cost, total_cost, reference_type, reference_id, movement_date, reason, created_by)
  select business_id, product_id, id, location_id, p_type, p_qty, case when p_qty = 0 then 0 else round(abs(p_cost / p_qty), 4) end, p_cost, p_ref, p_ref_id, p_date, p_reason, auth.uid() from public.inventory_items where id = p_item
$$;

-- Puts stock in at an exact total cost. x: extra fields for individually tracked pieces.
create or replace function app.stock_in(p_business uuid, p_product uuid, p_location uuid, p_qty numeric, p_cost numeric, p_type text, p_ref text, p_ref_id uuid, p_date date, p_reason text default null, x jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; v_loc uuid := coalesce(p_location, app.default_location(p_business)); v_id uuid; v_serial text := app.txt(x, 'serial_number');
begin
  pr := app.lock_product(p_business, p_product);
  if not exists (select 1 from public.inventory_locations where id = v_loc and business_id = p_business and is_active) then perform app.fail('Choose a stock location.'); end if;
  if pr.track_individually then
    if p_qty <> 1 then perform app.fail(pr.product_name || ' is tracked piece by piece: use quantity 1 per line.'); end if;
    if v_serial is not null and exists (select 1 from public.inventory_items where business_id = p_business and lower(serial_number) = lower(v_serial) and quantity > 0) then perform app.fail('Serial number ' || v_serial || ' is already in stock.'); end if;
    insert into public.inventory_items (business_id, product_id, location_id, is_individual, serial_number, condition, acquisition_cost, total_cost, quantity, status, supplier_id, seller_name, listing_price, inspection_notes, acquired_at, purchase_item_id)
      values (p_business, p_product, v_loc, true, v_serial, app.txt(x, 'condition'), p_cost, p_cost, 1, coalesce(app.txt(x, 'status'), 'available'), app.uid(x, 'supplier_id'), app.txt(x, 'seller_name'), coalesce(app.money(x, 'listing_price', 0), 0), coalesce(app.txt(x, 'inspection_notes'), ''), p_date, app.uid(x, 'purchase_item_id')) returning id into v_id;
  else
    if (select costing_method from public.business_settings where business_id = p_business) = 'weighted_average' then
      select id into v_id from public.inventory_items where product_id = p_product and location_id = v_loc and not is_individual order by (quantity > 0) desc, acquired_at, created_at limit 1 for update;
    end if;
    if v_id is not null then update public.inventory_items set quantity = quantity + p_qty, total_cost = total_cost + p_cost where id = v_id;
    else insert into public.inventory_items (business_id, product_id, location_id, is_individual, total_cost, quantity, acquired_at) values (p_business, p_product, v_loc, false, p_cost, p_qty, p_date) returning id into v_id; end if;
  end if;
  perform app.move(v_id, p_type, p_qty, p_cost, p_ref, p_ref_id, p_date, p_reason);
  return v_id;
end $$;

-- Takes stock out and returns its exact cost. Never lets stock go below zero.
create or replace function app.stock_out(p_business uuid, p_product uuid, p_item uuid, p_location uuid, p_qty numeric, p_type text, p_ref text, p_ref_id uuid, p_date date, p_reason text default null, p_status text default 'sold') returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; i public.inventory_items; v_need numeric := p_qty; v_take numeric; v_cost numeric; v_total numeric := 0; v_have numeric;
begin
  pr := app.lock_product(p_business, p_product);
  if pr.track_individually then
    select * into i from public.inventory_items where id = p_item and product_id = p_product and business_id = p_business for update;
    if not found then perform app.fail('Choose which piece of ' || pr.product_name || '.'); end if;
    if i.quantity = 0 then perform app.fail(pr.product_name || ' ' || coalesce(i.serial_number, '') || ' is no longer in stock.'); end if;
    if p_qty <> 1 then perform app.fail('Quantity must be 1 for a tracked piece.'); end if;
    v_cost := i.total_cost;
    perform app.move(i.id, p_type, -1, -v_cost, p_ref, p_ref_id, p_date, p_reason);
    update public.inventory_items set quantity = 0, total_cost = 0, status = p_status, reserved_for_sale = null where id = i.id;
    return v_cost;
  end if;
  select coalesce(sum(quantity), 0) into v_have from public.inventory_items where product_id = p_product and not is_individual and (p_location is null or location_id = p_location);
  if v_have < p_qty then perform app.fail('Not enough stock: ' || pr.product_name || ' has ' || to_char(v_have, 'FM999990.##') || ' on hand.'); end if;
  for i in select x.* from public.inventory_items x join public.inventory_locations l on l.id = x.location_id where x.product_id = p_product and not x.is_individual and x.quantity > 0 and (p_location is null or x.location_id = p_location)
           order by (p_location is null and l.is_default) desc, x.acquired_at, x.created_at for update of x loop
    v_take := least(v_need, i.quantity);
    v_cost := case when v_take = i.quantity then i.total_cost else round(i.total_cost * v_take / i.quantity, 2) end; -- the last unit takes what is left, so value never drifts
    perform app.move(i.id, p_type, -v_take, -v_cost, p_ref, p_ref_id, p_date, p_reason);
    update public.inventory_items set quantity = quantity - v_take, total_cost = total_cost - v_cost where id = i.id;
    v_total := v_total + v_cost; v_need := v_need - v_take;
    exit when v_need = 0;
  end loop;
  return v_total;
end $$;

create or replace function public.save_product(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); x public.products; v_class text := app.txt(p, 'classification', true); v_track boolean; v_sku text := upper(app.txt(p, 'sku')); v_cat uuid := app.uid(p, 'category_id', true); v_used boolean;
begin
  perform app.need(p_business, 'inventory.manage');
  if not exists (select 1 from public.product_categories where id = v_cat and business_id = p_business) then perform app.fail('Choose a category.'); end if;
  v_track := app.bool(p, 'track_individually', v_class <> 'new');
  if v_sku is null then v_sku := app.next_number(p_business, 'sku', app.today()); end if;
  if v_id is not null then
    select * into x from public.products where id = v_id and business_id = p_business for update;
    if not found then perform app.fail('Product not found.'); end if;
    perform app.stale(p, x.updated_at);
    v_used := exists (select 1 from public.inventory_movements where product_id = v_id);
    if v_used and (v_class <> x.classification or v_track <> x.track_individually) then perform app.fail('The type of a product with stock history cannot change. Create a new product instead.'); end if;
  else insert into public.products (business_id, sku, product_name, category_id, classification) values (p_business, v_sku, app.txt(p, 'product_name', true), v_cat, v_class) returning id into v_id; end if;
  update public.products set sku = v_sku, product_name = app.txt(p, 'product_name', true), brand = coalesce(app.txt(p, 'brand'), ''), model = coalesce(app.txt(p, 'model'), ''), category_id = v_cat, classification = v_class, track_individually = v_track,
    description = coalesce(app.txt(p, 'description'), ''), selling_price = app.money(p, 'selling_price', 0), minimum_stock = app.money(p, 'minimum_stock', 0), supplier_id = app.uid(p, 'supplier_id'), classification_code = app.txt(p, 'classification_code'), is_active = app.bool(p, 'is_active', true)
    where id = v_id;
  return v_id;
exception when unique_violation then perform app.fail('SKU ' || v_sku || ' is already used.');
  when check_violation then perform app.fail('Check the SKU (letters, numbers, dashes) and the other details.');
  when foreign_key_violation then perform app.fail('Choose a supplier from the list.');
end $$;

create or replace function public.save_inventory_setup(p_business uuid, p jsonb) returns uuid -- {what: location|category, id?, name, is_default?, is_active}
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_name text := app.txt(p, 'name', true);
begin
  perform app.need(p_business, 'inventory.manage');
  if app.txt(p, 'what') = 'location' then
    if v_id is null then insert into public.inventory_locations (business_id, location_name) values (p_business, v_name) returning id into v_id; end if;
    if app.bool(p, 'is_default') then update public.inventory_locations set is_default = false where business_id = p_business and is_default and id <> v_id; end if;
    if not app.bool(p, 'is_active', true) and exists (select 1 from public.inventory_items where location_id = v_id and quantity > 0) then perform app.fail('Move the stock out of this location first.'); end if;
    update public.inventory_locations set location_name = v_name, is_default = is_default or app.bool(p, 'is_default'), is_active = app.bool(p, 'is_active', true) or is_default where id = v_id and business_id = p_business;
  else
    if v_id is null then insert into public.product_categories (business_id, name) values (p_business, v_name) returning id into v_id;
    else update public.product_categories set name = v_name, is_active = app.bool(p, 'is_active', true) where id = v_id and business_id = p_business; end if;
  end if;
  return v_id;
exception when unique_violation then perform app.fail('That name already exists.');
end $$;

-- Details of one used club. Costs are not edited here: they come from purchases and expenses.
create or replace function public.save_item(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.inventory_items; v_status text := app.txt(p, 'status');
begin
  perform app.need(p_business, 'inventory.manage');
  select * into i from public.inventory_items where id = app.uid(p, 'id', true) and business_id = p_business and is_individual for update;
  if not found then perform app.fail('Item not found.'); end if;
  perform app.stale(p, i.updated_at);
  v_status := coalesce(v_status, i.status);
  if v_status <> i.status then
    if i.quantity = 0 then perform app.fail('This item has left the stock.'); end if;
    if i.reserved_for_sale is not null then perform app.fail('This item is reserved for an order. Cancel the order first.'); end if;
    if v_status not in ('available', 'reserved', 'under_inspection', 'under_repair', 'returned') then perform app.fail('Sell or write off the item with the matching action.'); end if;
  end if;
  update public.inventory_items set serial_number = app.txt(p, 'serial_number'), condition = app.txt(p, 'condition'), listing_price = app.money(p, 'listing_price', 0), seller_name = app.txt(p, 'seller_name'), inspection_notes = coalesce(app.txt(p, 'inspection_notes'), ''), status = v_status where id = i.id;
  return i.id;
exception when unique_violation then perform app.fail('That serial number is already in stock.');
  when check_violation then perform app.fail('Choose a condition from the list.');
end $$;

-- p: {kind: opening|in|out|write_off, product_id, item_id?, location_id?, quantity, unit_cost?, reason, date, serial_number, condition, ...}
create or replace function public.adjust_stock(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; pr public.products; v_kind text := app.txt(p, 'kind', true); v_q numeric := app.qty(p, 'quantity', 1); v_cost numeric; v_date date := app.dt(p, 'date', app.today()); v_ref uuid := gen_random_uuid(); v_item uuid; v_act uuid; v_reason text := app.txt(p, 'reason'); v_inv uuid; v_je uuid;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'adjust_stock', p); if r is not null then return r; end if;
  pr := app.lock_product(p_business, app.uid(p, 'product_id', true));
  v_act := app.class_activity(p_business, pr.classification); v_inv := app.inv_account(p_business, pr.classification);
  if v_kind in ('opening', 'in') then
    if v_kind = 'in' and v_reason is null then perform app.fail('Give a reason.'); end if;
    v_cost := round(app.money(p, 'unit_cost') * v_q, 2);
    v_item := app.stock_in(p_business, pr.id, app.uid(p, 'location_id'), v_q, v_cost, case v_kind when 'opening' then 'opening' else 'adjustment_in' end, 'adjustment', v_ref, v_date, v_reason, p);
    if v_cost > 0 then v_je := app.post(p_business, v_date, 'stock_adjustment', v_ref, case v_kind when 'opening' then 'Opening stock: ' else 'Stock added: ' end || pr.product_name, pr.sku, v_act,
      jsonb_build_array(app.ln(v_inv, v_cost, 0), app.ln(app.acc(p_business, case v_kind when 'opening' then 'opening_equity' else 'stock_adjust' end), 0, v_cost))); end if;
  elsif v_kind in ('out', 'write_off') then
    if v_reason is null then perform app.fail('Give a reason.'); end if;
    v_item := app.uid(p, 'item_id');
    if exists (select 1 from public.inventory_items where id = v_item and reserved_for_sale is not null) then perform app.fail('This item is reserved for an order.'); end if;
    v_cost := app.stock_out(p_business, pr.id, v_item, app.uid(p, 'location_id'), v_q, case v_kind when 'out' then 'adjustment_out' else 'write_off' end, 'adjustment', v_ref, v_date, v_reason, 'written_off');
    if v_cost > 0 then v_je := app.post(p_business, v_date, 'stock_adjustment', v_ref, case v_kind when 'out' then 'Stock removed: ' else 'Stock written off: ' end || pr.product_name || ' (' || v_reason || ')', pr.sku, v_act,
      jsonb_build_array(app.ln(app.acc(p_business, 'stock_adjust'), v_cost, 0), app.ln(v_inv, 0, v_cost))); end if;
  else perform app.fail('Unknown adjustment.');
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_ref, 'item_id', v_item, 'cost', v_cost, 'journal_id', v_je));
end $$;

create or replace function public.transfer_stock(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; pr public.products; v_from uuid := app.uid(p, 'from_location_id', true); v_to uuid := app.uid(p, 'to_location_id', true); v_ref uuid := gen_random_uuid(); v_cost numeric; v_q numeric := app.qty(p, 'quantity', 1); v_date date := app.dt(p, 'date', app.today()); i public.inventory_items;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'transfer_stock', p); if r is not null then return r; end if;
  if v_from = v_to then perform app.fail('Choose two different locations.'); end if;
  if not exists (select 1 from public.inventory_locations where id = v_to and business_id = p_business and is_active) then perform app.fail('Choose where the stock goes.'); end if;
  pr := app.lock_product(p_business, app.uid(p, 'product_id', true));
  if pr.track_individually then
    select * into i from public.inventory_items where id = app.uid(p, 'item_id', true) and product_id = pr.id and location_id = v_from and quantity = 1 for update;
    if not found then perform app.fail('That piece is not at this location.'); end if;
    perform app.move(i.id, 'transfer_out', -1, -i.total_cost, 'transfer', v_ref, v_date, app.txt(p, 'reason'));
    update public.inventory_items set location_id = v_to where id = i.id;
    perform app.move(i.id, 'transfer_in', 1, i.total_cost, 'transfer', v_ref, v_date, app.txt(p, 'reason'));
  else
    v_cost := app.stock_out(p_business, pr.id, null, v_from, v_q, 'transfer_out', 'transfer', v_ref, v_date, app.txt(p, 'reason'));
    perform app.stock_in(p_business, pr.id, v_to, v_q, v_cost, 'transfer_in', 'transfer', v_ref, v_date, app.txt(p, 'reason'));
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_ref));
end $$;

-- p: {location_id, date, notes, items: [{product_id, counted}]}. Pooled products only; used clubs are checked piece by piece.
create or replace function public.record_stock_count(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); v_loc uuid := app.uid(p, 'location_id', true); v_date date := app.dt(p, 'date', app.today()); x jsonb; pr public.products; v_have numeric; v_count numeric; v_cost numeric; v_avg numeric; v_j jsonb := '[]'; v_je uuid; v_act uuid; n integer := 0;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'record_stock_count', p); if r is not null then return r; end if;
  if v_date <> app.today() then perform app.fail('A stock count is recorded on the day it is done.'); end if;
  insert into public.stock_counts (id, business_id, count_number, location_id, count_date, notes, created_by) values (v_id, p_business, app.next_number(p_business, 'stock_count', v_date), v_loc, v_date, coalesce(app.txt(p, 'notes'), ''), auth.uid());
  for x in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) order by value ->> 'product_id' loop
    if app.txt(x, 'counted') is null then continue; end if;
    v_count := app.money(x, 'counted'); pr := app.lock_product(p_business, app.uid(x, 'product_id', true));
    if pr.track_individually then perform app.fail(pr.product_name || ' is tracked piece by piece. Write off missing pieces one by one.'); end if;
    select coalesce(sum(quantity), 0) into v_have from public.inventory_items where product_id = pr.id and location_id = v_loc;
    insert into public.stock_count_items (stock_count_id, business_id, product_id, expected_quantity, counted_quantity) values (v_id, p_business, pr.id, v_have, v_count);
    n := n + 1; v_act := app.class_activity(p_business, pr.classification);
    if v_count < v_have then
      v_cost := app.stock_out(p_business, pr.id, null, v_loc, v_have - v_count, 'count_loss', 'stock_count', v_id, v_date);
      v_j := v_j || app.ln(app.acc(p_business, 'stock_adjust'), v_cost, 0, v_act, pr.product_name) || app.ln(app.inv_account(p_business, pr.classification), 0, v_cost, v_act, pr.product_name);
    elsif v_count > v_have then
      select coalesce((select sum(total_cost) / nullif(sum(quantity), 0) from public.inventory_items where product_id = pr.id), (select unit_cost from public.inventory_movements where product_id = pr.id and unit_cost > 0 order by created_at desc limit 1), 0) into v_avg;
      v_cost := round(v_avg * (v_count - v_have), 2);
      perform app.stock_in(p_business, pr.id, v_loc, v_count - v_have, v_cost, 'count_gain', 'stock_count', v_id, v_date);
      v_j := v_j || app.ln(app.inv_account(p_business, pr.classification), v_cost, 0, v_act, pr.product_name) || app.ln(app.acc(p_business, 'stock_adjust'), 0, v_cost, v_act, pr.product_name);
    end if;
  end loop;
  if n = 0 then perform app.fail('Enter at least one counted quantity.'); end if;
  if exists (select 1 from jsonb_array_elements(v_j) l where (l ->> 'dr')::numeric + (l ->> 'cr')::numeric > 0) then
    v_je := app.post(p_business, v_date, 'stock_count', v_id, 'Stock count', null, coalesce(v_act, app.act(p_business, 'NEW')), v_j);
    update public.stock_counts set journal_entry_id = v_je where id = v_id;
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
end $$;

-- >>> 20261224000600_sales_purchases_expenses.sql
-- Sales, purchases, expenses.

-- ------------------------------------------------------------------ sales
create or replace function app.sale_lines(p_business uuid, p_items jsonb, p_discount numeric, p_date date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare x jsonb; res jsonb := '[]'; pr public.products; i public.inventory_items; v_act uuid;
begin
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if app.uid(x, 'product_id') is not null then
      select * into pr from public.products where id = app.uid(x, 'product_id') and business_id = p_business and is_active;
      if not found then perform app.fail('Choose a product on every line.'); end if;
      i := null;
      if pr.track_individually then
        select * into i from public.inventory_items where id = app.uid(x, 'inventory_item_id') and product_id = pr.id;
        if i.id is null then perform app.fail('Choose which piece of ' || pr.product_name || ' is sold.'); end if;
      end if;
      v_act := app.class_activity(p_business, pr.classification);
      res := res || (jsonb_build_object('product_id', pr.id, 'inventory_item_id', i.id, 'location_id', app.uid(x, 'location_id'), 'quantity', x ->> 'quantity', 'unit_price', x ->> 'unit_price', 'discount', x ->> 'discount',
        'description', coalesce(app.txt(x, 'description'), concat_ws(' ', pr.product_name, case when i.serial_number is not null then '(S/N ' || i.serial_number || ')' end)),
        'activity_id', v_act, 'account_id', app.rev_account(p_business, v_act), 'tax_applies', pr.classification, 'category_id', pr.category_id, 'classification_code', pr.classification_code, 'class', pr.classification));
    else
      v_act := app.act_in(p_business, x);
      res := res || (jsonb_build_object('quantity', x ->> 'quantity', 'unit_price', x ->> 'unit_price', 'discount', x ->> 'discount', 'description', app.txt(x, 'description', true), 'activity_id', v_act, 'account_id', app.rev_account(p_business, v_act), 'tax_applies', 'other'));
    end if;
  end loop;
  return app.price_lines(p_business, res, p_discount, p_date);
end $$;

-- Turns a quotation or order into an invoice: revenue, cost of goods sold and stock, all or nothing.
create or replace function app.invoice_sale(p_business uuid, p_sale uuid, p_date date, p_due date, p_payments jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.sales; it record; v_lines jsonb; l jsonb; v_cost numeric; v_extra jsonb := '[]'; v_inv uuid; v_bal numeric; i public.inventory_items; v_src jsonb;
begin
  select * into s from public.sales where id = p_sale and business_id = p_business for update;
  if not found or s.status not in ('quotation', 'order') then perform app.fail('This sale is not open.'); end if;
  -- tax is worked out again for the invoice date; line prices stay as agreed
  select jsonb_agg(jsonb_build_object('sale_item_id', si.id, 'description', si.description, 'quantity', si.quantity, 'unit_price', si.unit_price, 'discount', si.discount, 'activity_id', si.activity_id, 'account_id', app.rev_account(p_business, si.activity_id),
    'tax_applies', coalesce(pr.classification, 'other'), 'category_id', pr.category_id, 'classification_code', pr.classification_code) order by si.line_no) into v_src
    from public.sale_items si left join public.products pr on pr.id = si.product_id where si.sale_id = s.id;
  v_lines := app.price_lines(p_business, v_src, 0, p_date);
  for it in select si.*, pr.classification, pr.track_individually from public.sale_items si join public.products pr on pr.id = si.product_id where si.sale_id = s.id order by si.product_id, si.line_no loop
    if it.track_individually then
      select * into i from public.inventory_items where id = it.inventory_item_id for update;
      if i.reserved_for_sale is distinct from s.id and i.status <> 'available' then perform app.fail(it.description || ' is ' || replace(i.status, '_', ' ') || ' and cannot be sold.'); end if;
    end if;
    v_cost := app.stock_out(p_business, it.product_id, it.inventory_item_id, it.location_id, it.quantity, 'sale', 'sale', s.id, p_date);
    update public.sale_items set total_cost = v_cost, unit_cost = round(v_cost / it.quantity, 4) where id = it.id;
    if it.track_individually then update public.inventory_items set final_selling_price = it.total - it.tax_amount where id = it.inventory_item_id; end if;
    v_extra := v_extra || app.ln(app.cogs_account(p_business, it.classification), v_cost, 0, it.activity_id, it.description) || app.ln(app.inv_account(p_business, it.classification), 0, v_cost, it.activity_id, it.description);
  end loop;
  v_inv := app.make_invoice(p_business, s.customer_id, s.activity_id, 'sale', p_date, p_due, v_lines, s.notes, v_extra);
  for l in select * from jsonb_array_elements(v_lines) loop
    update public.sale_items set invoice_item_id = (select id from public.invoice_items where invoice_id = v_inv and line_no = (l ->> 'line_no')::smallint), tax_code_id = (l ->> 'tax_code_id')::uuid, tax_rate = (l ->> 'tax_rate')::numeric, tax_amount = (l ->> 'tax_amount')::numeric, total = (l ->> 'total')::numeric
      where id = (l ->> 'sale_item_id')::uuid;
  end loop;
  update public.sales x set status = 'invoiced', invoice_id = v_inv, invoice_number = i2.invoice_number, sale_date = p_date, tax_amount = i2.tax_amount, total = i2.total from public.invoices i2 where x.id = s.id and i2.id = v_inv;
  if jsonb_array_length(coalesce(p_payments, '[]')) > 0 then perform app.need(p_business, 'payments.record'); end if;
  perform app.receive_many(p_business, v_inv, p_date, p_payments);
  select balance into v_bal from public.invoices where id = v_inv;
  if (select is_walk_in from public.customers where id = s.customer_id) then
    if v_bal > 0 then perform app.fail('A walk-in sale must be paid in full. Choose a named customer to sell on credit.'); end if;
    if exists (select 1 from public.payments y join public.payment_allocations a on a.payment_id = y.id where a.document_id = v_inv and y.unallocated_amount > 0) then perform app.fail('The payment is more than the total.'); end if;
  end if;
  return v_inv;
end $$;

-- p: {stage: quotation|order|invoice, customer_id?, date, due_date, valid_until, discount, notes, items: [...], payments: [...]}
create or replace function public.create_sale(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); v_stage text := coalesce(app.txt(p, 'stage'), 'invoice'); v_date date := app.dt(p, 'date', app.today()); v_cust uuid := app.uid(p, 'customer_id'); v_lines jsonb; l jsonb; v_act uuid; v_no text; v_inv uuid;
begin
  perform app.need(p_business, 'sales.create');
  r := app.idem_begin(p_business, p_key, 'create_sale', p); if r is not null then return r; end if;
  if v_stage not in ('quotation', 'order', 'invoice') then perform app.fail('Choose quotation, order or sale.'); end if;
  if v_cust is null then select id into v_cust from public.customers where business_id = p_business and is_walk_in; end if;
  if not exists (select 1 from public.customers where id = v_cust and business_id = p_business) then perform app.fail('Choose a customer.'); end if;
  if v_stage <> 'invoice' and (select is_walk_in from public.customers where id = v_cust) then perform app.fail('A quotation or order needs a named customer.'); end if;
  if v_stage <> 'invoice' and jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.fail('Record the deposit from the customer page, then invoice the order.'); end if;
  v_lines := app.sale_lines(p_business, p -> 'items', app.money(p, 'discount', 0), v_date);
  select (x ->> 'activity_id')::uuid into v_act from jsonb_array_elements(v_lines) x group by 1 order by sum((x ->> 'net')::numeric) desc limit 1;
  v_no := app.next_number(p_business, case v_stage when 'quotation' then 'quotation' else 'sale' end, v_date);
  insert into public.sales (id, business_id, customer_id, activity_id, sale_number, sale_date, valid_until, subtotal, discount, tax_amount, total, status, notes, created_by)
    values (v_id, p_business, v_cust, v_act, v_no, v_date, case when v_stage = 'quotation' then app.dt(p, 'valid_until', v_date + 14) end, app.sum_of(v_lines, 'gross'), app.sum_of(v_lines, 'discount'), app.sum_of(v_lines, 'tax_amount'), app.sum_of(v_lines, 'total'), case v_stage when 'quotation' then 'quotation' else 'order' end, coalesce(app.txt(p, 'notes'), ''), auth.uid());
  for l in select * from jsonb_array_elements(v_lines) loop
    insert into public.sale_items (sale_id, business_id, line_no, product_id, inventory_item_id, location_id, activity_id, description, quantity, unit_price, discount, tax_code_id, tax_rate, tax_amount, total)
      values (v_id, p_business, (l ->> 'line_no')::smallint, (l ->> 'product_id')::uuid, (l ->> 'inventory_item_id')::uuid, (l ->> 'location_id')::uuid, (l ->> 'activity_id')::uuid, l ->> 'description', (l ->> 'quantity')::numeric, (l ->> 'unit_price')::numeric, (l ->> 'discount')::numeric,
        (l ->> 'tax_code_id')::uuid, (l ->> 'tax_rate')::numeric, (l ->> 'tax_amount')::numeric, (l ->> 'total')::numeric);
    if v_stage = 'order' and l ->> 'inventory_item_id' is not null then
      update public.inventory_items set status = 'reserved', reserved_for_sale = v_id where id = (l ->> 'inventory_item_id')::uuid and status = 'available' and quantity = 1;
      if not found then perform app.fail((l ->> 'description') || ' is not available.'); end if;
    end if;
  end loop;
  if v_stage = 'invoice' then v_inv := app.invoice_sale(p_business, v_id, v_date, app.dt(p, 'due_date', v_date + (select invoice_due_days from public.business_settings where business_id = p_business)), p -> 'payments');
  else perform app.snapshot('sale', v_id); end if;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', coalesce(invoice_number, sale_number), 'invoice_id', invoice_id, 'total', total) from public.sales where id = v_id));
end $$;

-- p: {sale_id, action: order|invoice|cancel, date, due_date, payments}
create or replace function public.update_sale(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; s public.sales; it public.sale_items; v_action text := app.txt(p, 'action', true); v_date date := app.dt(p, 'date', app.today());
begin
  perform app.need(p_business, 'sales.create');
  r := app.idem_begin(p_business, p_key, 'update_sale', p); if r is not null then return r; end if;
  select * into s from public.sales where id = app.uid(p, 'sale_id', true) and business_id = p_business for update;
  if not found or s.status not in ('quotation', 'order') then perform app.fail('This sale is not open.'); end if;
  if v_action = 'cancel' then
    update public.inventory_items set status = 'available', reserved_for_sale = null where reserved_for_sale = s.id;
    update public.sales set status = 'cancelled' where id = s.id;
  elsif v_action = 'order' and s.status = 'quotation' then
    for it in select * from public.sale_items where sale_id = s.id and inventory_item_id is not null loop
      update public.inventory_items set status = 'reserved', reserved_for_sale = s.id where id = it.inventory_item_id and status = 'available' and quantity = 1;
      if not found then perform app.fail(it.description || ' is no longer available.'); end if;
    end loop;
    update public.sales set status = 'order' where id = s.id;
  elsif v_action = 'invoice' then perform app.invoice_sale(p_business, s.id, v_date, app.dt(p, 'due_date', v_date + (select invoice_due_days from public.business_settings where business_id = p_business)), p -> 'payments');
  else perform app.fail('Unknown action.');
  end if;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status, 'invoice_id', invoice_id, 'number', coalesce(invoice_number, sale_number)) from public.sales where id = s.id));
end $$;

-- Returns and price reductions. p: {invoice_id, date, reason, restock: bool, items: [{invoice_item_id, quantity} | {invoice_item_id, amount}]}
create or replace function public.create_credit_note(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; i public.invoices; x jsonb; si record; v_q numeric; v_cost numeric; v_extra jsonb := '[]'; v_date date := app.dt(p, 'date', app.today()); v_id uuid; v_back boolean := app.bool(p, 'restock'); v_item uuid; v_reason text := app.txt(p, 'reason', true);
begin
  perform app.need(p_business, 'sales.refund');
  r := app.idem_begin(p_business, p_key, 'create_credit_note', p); if r is not null then return r; end if;
  select * into i from public.invoices where id = app.uid(p, 'invoice_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Invoice not found.'); end if;
  if i.kind = 'package' then perform app.fail('Use "End package" on the student''s page to credit unused sessions.'); end if;
  if v_back and i.kind = 'sale' then
    for x in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) loop
      if app.txt(x, 'quantity') is null or (x ->> 'quantity') ~ '^0*(\.0*)?$' then continue; end if;
      select s.*, pr.classification, pr.track_individually, pr.product_name into si from public.sale_items s join public.products pr on pr.id = s.product_id where s.invoice_item_id = app.uid(x, 'invoice_item_id') and s.business_id = p_business for update of s;
      if not found then continue; end if;
      v_q := app.qty(x, 'quantity');
      if v_q > si.quantity - si.returned_quantity then perform app.fail('Only ' || (si.quantity - si.returned_quantity) || ' of "' || si.description || '" can be returned.'); end if;
      v_cost := case when v_q = si.quantity - si.returned_quantity then si.total_cost - si.returned_cost else round(si.total_cost * v_q / si.quantity, 2) end; -- back in at the cost it went out
      if si.track_individually then
        update public.inventory_items set quantity = 1, total_cost = v_cost, status = 'under_inspection', final_selling_price = null where id = si.inventory_item_id and quantity = 0;
        if not found then perform app.fail(si.description || ' is already in stock.'); end if;
        perform app.move(si.inventory_item_id, 'sale_return', 1, v_cost, 'invoice', i.id, v_date, v_reason);
      else v_item := app.stock_in(p_business, si.product_id, si.location_id, v_q, v_cost, 'sale_return', 'invoice', i.id, v_date, v_reason);
      end if;
      update public.sale_items set returned_quantity = returned_quantity + v_q, returned_cost = returned_cost + v_cost where id = si.id;
      v_extra := v_extra || app.ln(app.inv_account(p_business, si.classification), v_cost, 0, si.activity_id, si.description) || app.ln(app.cogs_account(p_business, si.classification), 0, v_cost, si.activity_id, si.description);
    end loop;
  end if;
  v_id := app.make_credit_note(p_business, i.id, v_date, v_reason, p -> 'items', v_back, v_extra);
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', credit_note_number, 'total', total, 'unallocated', unallocated_amount) from public.credit_notes where id = v_id));
end $$;

-- Cancels an invoice nobody has paid yet, and puts the stock back.
create or replace function app.void_invoice(p_business uuid, p_id uuid, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.invoices; si record; e public.coaching_enrolments;
begin
  select * into i from public.invoices where id = p_id and business_id = p_business for update;
  if not found or i.status = 'void' then perform app.fail('Invoice not found or already void.'); end if;
  if i.amount_paid > 0 or i.amount_credited > 0 then perform app.fail('This invoice has payments or credits. Use a credit note, or void the payment first.'); end if;
  if exists (select 1 from public.einvoice_documents where invoice_id = i.id and validation_status in ('submitted', 'valid')) then perform app.fail('This invoice was sent to LHDN. Cancel the e-Invoice first or use a credit note.'); end if;
  if i.kind = 'package' then
    select * into e from public.coaching_enrolments where invoice_id = i.id for update;
    if e.completed_sessions > 0 then perform app.fail('Sessions of this package were already used. End the package instead.'); end if;
    update public.coaching_sessions set status = 'cancelled' where enrolment_id = e.id and status = 'scheduled';
    update public.coaching_enrolments set status = 'cancelled', released_amount = net_amount where id = e.id;
  elsif i.kind = 'coaching' and exists (select 1 from public.coaching_sessions where invoice_id = i.id) then
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognised_amount = 0 where invoice_id = i.id;
  elsif i.kind = 'sale' then
    for si in select s.*, pr.track_individually from public.sale_items s join public.products pr on pr.id = s.product_id where s.sale_id = (select id from public.sales where invoice_id = i.id) order by s.product_id loop
      if si.track_individually then
        update public.inventory_items set quantity = 1, total_cost = si.total_cost, status = 'available', final_selling_price = null where id = si.inventory_item_id and quantity = 0;
        if not found then perform app.fail(si.description || ' is already in stock.'); end if;
        perform app.move(si.inventory_item_id, 'sale_void', 1, si.total_cost, 'invoice', i.id, p_date, p_reason);
      else perform app.stock_in(p_business, si.product_id, si.location_id, si.quantity, si.total_cost, 'sale_void', 'invoice', i.id, p_date, p_reason); end if;
    end loop;
    update public.sales set status = 'void' where invoice_id = i.id;
  end if;
  perform app.reverse(i.journal_entry_id, p_date, p_reason);
  update public.invoices set status = 'void' where id = i.id;
end $$;

-- ------------------------------------------------------------------ purchases
-- p: {supplier_id, date, due_date, supplier_invoice_number, notes, receive_now: bool, location_id, items: [{product_id, quantity, unit_cost, tax_amount, serial_number, condition, seller_name, listing_price}], payments: [...]}
create or replace function app.receive_goods(p_business uuid, p_purchase uuid, p_date date, p_location uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.purchases; it record; v_q numeric; v_cost numeric; v_total numeric := 0; v_id uuid := gen_random_uuid(); v_j jsonb := '[]'; v_je uuid; v_act uuid; k integer;
begin
  select * into u from public.purchases where id = p_purchase and business_id = p_business for update;
  if not found or u.status not in ('ordered', 'part_received') then perform app.fail('This purchase is not waiting for goods.'); end if;
  if p_date < u.purchase_date then perform app.fail('Goods cannot arrive before the purchase date.'); end if;
  insert into public.purchase_receipts (id, business_id, purchase_id, receipt_date, total, created_by) values (v_id, p_business, u.id, p_date, 0, auth.uid());
  for it in select pi.*, pr.classification, pr.track_individually, pr.product_name from public.purchase_items pi join public.products pr on pr.id = pi.product_id where pi.purchase_id = u.id order by pi.product_id, pi.line_no loop
    if p_items is null then v_q := it.quantity - it.received_quantity;
    else select app.money(x, 'quantity', 0) into v_q from jsonb_array_elements(p_items) x where app.uid(x, 'purchase_item_id') = it.id; end if;
    if coalesce(v_q, 0) = 0 then continue; end if;
    if v_q > it.quantity - it.received_quantity then perform app.fail('Only ' || (it.quantity - it.received_quantity) || ' of ' || it.product_name || ' is still to come.'); end if;
    v_cost := case when v_q = it.quantity - it.received_quantity then it.total - it.received_total else round(it.total * v_q / it.quantity, 2) end;
    v_act := app.class_activity(p_business, it.classification);
    if it.track_individually then
      if v_q <> trunc(v_q) then perform app.fail('Enter whole pieces for ' || it.product_name || '.'); end if;
      for k in 1 .. v_q::integer loop
        perform app.stock_in(p_business, it.product_id, p_location, 1, round(v_cost * k / v_q, 2) - round(v_cost * (k - 1) / v_q, 2), 'purchase_receipt', 'purchase', u.id, p_date, null,
          jsonb_build_object('serial_number', case when it.quantity = 1 then it.serial_number end, 'condition', it.condition, 'seller_name', it.seller_name, 'listing_price', it.listing_price, 'supplier_id', u.supplier_id, 'purchase_item_id', it.id));
      end loop;
    else perform app.stock_in(p_business, it.product_id, p_location, v_q, v_cost, 'purchase_receipt', 'purchase', u.id, p_date); end if;
    update public.purchase_items set received_quantity = received_quantity + v_q, received_total = received_total + v_cost where id = it.id;
    v_j := v_j || app.ln(app.inv_account(p_business, it.classification), v_cost, 0, v_act, it.description);
    v_total := v_total + v_cost;
  end loop;
  if v_total = 0 then perform app.fail('Enter the quantity received.'); end if;
  v_je := app.post(p_business, p_date, 'purchase_receipt', v_id, 'Goods received ' || u.purchase_number, coalesce(u.supplier_invoice_number, u.purchase_number), u.activity_id, v_j || app.ln(app.acc(p_business, 'ap'), 0, v_total, u.activity_id, u.purchase_number));
  update public.purchase_receipts set total = v_total, journal_entry_id = v_je where id = v_id;
  update public.purchases set received_total = received_total + v_total, status = case when exists (select 1 from public.purchase_items where purchase_id = u.id and received_quantity < quantity) then 'part_received' else 'received' end where id = u.id;
  return v_id;
end $$;

create or replace function app.pay_purchase(p_business uuid, p_purchase uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare x jsonb; u public.purchases; v_amt numeric;
begin
  for x in select * from jsonb_array_elements(coalesce(p_payments, '[]')) loop
    v_amt := app.money(x, 'amount', 0); if v_amt = 0 then continue; end if;
    perform app.need(p_business, 'payments.record');
    select * into u from public.purchases where id = p_purchase;
    perform app.pay_out(p_business, u.supplier_id, p_date, x, case when u.balance > 0 then jsonb_build_array(jsonb_build_object('document_type', 'purchase', 'document_id', u.id, 'amount', least(u.balance, v_amt))) else '[]' end, u.activity_id);
  end loop;
end $$;

create or replace function public.create_purchase(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); v_date date := app.dt(p, 'date', app.today()); x jsonb; pr public.products; v_q numeric; v_uc numeric; v_tax numeric; n smallint := 0; v_sub numeric := 0; v_tt numeric := 0; v_act uuid; v_best numeric := -1;
begin
  perform app.need(p_business, 'purchases.create');
  r := app.idem_begin(p_business, p_key, 'create_purchase', p); if r is not null then return r; end if;
  if not exists (select 1 from public.suppliers where id = app.uid(p, 'supplier_id', true) and business_id = p_business) then perform app.fail('Choose a supplier or seller.'); end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') not between 1 and 100 then perform app.fail('Add at least one item.'); end if;
  for x in select * from jsonb_array_elements(p -> 'items') loop
    select * into pr from public.products where id = app.uid(x, 'product_id', true) and business_id = p_business;
    if not found then perform app.fail('Choose a product on every line.'); end if;
    v_q := app.qty(x, 'quantity', 1); v_uc := app.money(x, 'unit_cost'); v_tax := app.money(x, 'tax_amount', 0);
    v_sub := v_sub + round(v_q * v_uc, 2); v_tt := v_tt + v_tax;
    if round(v_q * v_uc, 2) > v_best then v_best := round(v_q * v_uc, 2); v_act := app.class_activity(p_business, pr.classification); end if;
  end loop;
  if v_sub + v_tt <= 0 then perform app.fail('The total must be above zero.'); end if;
  insert into public.purchases (id, business_id, supplier_id, activity_id, purchase_number, supplier_invoice_number, purchase_date, due_date, subtotal, tax_amount, total, status, notes, created_by)
    values (v_id, p_business, app.uid(p, 'supplier_id'), v_act, app.next_number(p_business, 'purchase', v_date), app.txt(p, 'supplier_invoice_number'), v_date, app.dt(p, 'due_date', v_date + 30), v_sub, v_tt, v_sub + v_tt, 'ordered', coalesce(app.txt(p, 'notes'), ''), auth.uid());
  for x in select * from jsonb_array_elements(p -> 'items') loop
    n := n + 1; v_q := app.qty(x, 'quantity', 1); v_uc := app.money(x, 'unit_cost'); v_tax := app.money(x, 'tax_amount', 0);
    select * into pr from public.products where id = app.uid(x, 'product_id');
    if pr.track_individually and v_q <> trunc(v_q) then perform app.fail('Enter whole pieces for ' || pr.product_name || '.'); end if;
    insert into public.purchase_items (purchase_id, business_id, line_no, product_id, description, quantity, unit_cost, tax_amount, total, serial_number, condition, seller_name, listing_price)
      values (v_id, p_business, n, pr.id, coalesce(app.txt(x, 'description'), pr.product_name), v_q, v_uc, v_tax, round(v_q * v_uc, 2) + v_tax, app.txt(x, 'serial_number'), app.txt(x, 'condition'), app.txt(x, 'seller_name'), app.money(x, 'listing_price', 0));
  end loop;
  if app.bool(p, 'receive_now') then perform app.receive_goods(p_business, v_id, v_date, app.uid(p, 'location_id'), null); end if;
  perform app.snapshot('purchase', v_id);
  perform app.pay_purchase(p_business, v_id, v_date, p -> 'payments');
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', purchase_number, 'balance', balance) from public.purchases where id = v_id));
exception when unique_violation then
  if sqlerrm like '%purchases_supplier_invoice_once%' then perform app.fail('This supplier invoice number is already recorded.'); end if;
  raise;
end $$;

-- p: {purchase_id, action: receive|close|cancel, date, location_id, items: [{purchase_item_id, quantity}], payments}
create or replace function public.update_purchase(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; u public.purchases; v_action text := app.txt(p, 'action', true); v_date date := app.dt(p, 'date', app.today());
begin
  perform app.need(p_business, 'purchases.create');
  r := app.idem_begin(p_business, p_key, 'update_purchase', p); if r is not null then return r; end if;
  select * into u from public.purchases where id = app.uid(p, 'purchase_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Purchase not found.'); end if;
  if v_action = 'receive' then perform app.receive_goods(p_business, u.id, v_date, app.uid(p, 'location_id'), p -> 'items'); perform app.pay_purchase(p_business, u.id, v_date, p -> 'payments');
  elsif v_action = 'close' then
    if u.status <> 'part_received' then perform app.fail('Only a partly received order can be closed.'); end if;
    update public.purchases set status = 'received' where id = u.id;
  elsif v_action = 'cancel' then
    if u.status <> 'ordered' then perform app.fail('Goods were already received. Use a purchase return.'); end if;
    update public.purchases set status = 'cancelled' where id = u.id;
  else perform app.fail('Unknown action.'); end if;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status) from public.purchases where id = u.id));
end $$;

-- p: {purchase_id, date, reason, items: [{purchase_item_id, inventory_item_id?, quantity, location_id?}]}
create or replace function public.return_purchase(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; u public.purchases; x jsonb; it record; v_q numeric; v_val numeric; v_cost numeric; v_total numeric := 0; v_applied numeric; v_id uuid := gen_random_uuid(); v_j jsonb := '[]'; v_no text; v_date date := app.dt(p, 'date', app.today()); v_je uuid; v_act uuid; v_reason text := app.txt(p, 'reason', true); v_item uuid;
begin
  perform app.need(p_business, 'purchases.create');
  r := app.idem_begin(p_business, p_key, 'return_purchase', p); if r is not null then return r; end if;
  select * into u from public.purchases where id = app.uid(p, 'purchase_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Purchase not found.'); end if;
  if v_date < u.purchase_date then perform app.fail('The date cannot be before the purchase date.'); end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) loop
    if app.txt(x, 'quantity') is null or (x ->> 'quantity') ~ '^0*(\.0*)?$' then continue; end if;
    v_q := app.qty(x, 'quantity');
    select pi.*, pr.classification, pr.track_individually, pr.product_name into it from public.purchase_items pi join public.products pr on pr.id = pi.product_id where pi.id = app.uid(x, 'purchase_item_id', true) and pi.purchase_id = u.id for update of pi;
    if not found then perform app.fail('Purchase line not found.'); end if;
    if v_q > it.received_quantity - it.returned_quantity then perform app.fail('Only ' || (it.received_quantity - it.returned_quantity) || ' of ' || it.product_name || ' can be returned.'); end if;
    v_item := app.uid(x, 'inventory_item_id');
    if it.track_individually and not exists (select 1 from public.inventory_items where id = v_item and purchase_item_id = it.id and reserved_for_sale is null) then perform app.fail('Choose the piece that goes back.'); end if;
    v_val := case when v_q = it.received_quantity - it.returned_quantity then it.received_total - it.returned_total else round(it.received_total * v_q / it.received_quantity, 2) end; -- what the supplier owes us back
    v_cost := app.stock_out(p_business, it.product_id, v_item, app.uid(x, 'location_id'), v_q, 'purchase_return', 'purchase', u.id, v_date, v_reason, 'returned');       -- what it is worth in our books
    v_act := app.class_activity(p_business, it.classification);
    v_j := v_j || app.ln(app.inv_account(p_business, it.classification), 0, v_cost, v_act, it.description)
      || app.ln(app.acc(p_business, 'stock_adjust'), greatest(v_cost - v_val, 0), greatest(v_val - v_cost, 0), v_act, 'Difference to average cost');
    update public.purchase_items set returned_quantity = returned_quantity + v_q, returned_total = returned_total + v_val where id = it.id;
    v_total := v_total + v_val;
  end loop;
  if v_total <= 0 then perform app.fail('Choose what to return.'); end if;
  v_applied := least(v_total, u.balance);
  v_no := app.next_number(p_business, 'purchase_return', v_date);
  insert into public.purchase_returns (id, business_id, supplier_id, purchase_id, return_number, return_date, reason, total, applied_to_purchase, unallocated_amount, created_by) values (v_id, p_business, u.supplier_id, u.id, v_no, v_date, v_reason, v_total, v_applied, v_total - v_applied, auth.uid());
  v_je := app.post(p_business, v_date, 'purchase_return', v_id, 'Purchase return ' || v_no || ' for ' || u.purchase_number, v_no, u.activity_id,
    jsonb_build_array(app.ln(app.acc(p_business, 'ap'), v_applied, 0, u.activity_id), app.ln(app.acc(p_business, 'supplier_prepay'), v_total - v_applied, 0, u.activity_id, 'Credit from supplier')) || v_j);
  update public.purchase_returns set journal_entry_id = v_je where id = v_id;
  update public.purchases set returned_total = returned_total + v_applied where id = u.id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'number', v_no, 'unallocated', v_total - v_applied));
end $$;

-- ------------------------------------------------------------------ expenses
create or replace function app.post_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.expenses; c public.expense_categories; v_debit uuid; v_cap boolean := false; i record; v_credit uuid; v_pay uuid := gen_random_uuid(); v_no text; v_je uuid; b uuid;
begin
  select * into e from public.expenses where id = p_id for update; b := e.business_id;
  select * into c from public.expense_categories where id = e.category_id;
  v_debit := c.account_id;
  if e.inventory_item_id is not null then
    select x.*, pr.classification into i from public.inventory_items x join public.products pr on pr.id = x.product_id where x.id = e.inventory_item_id for update of x;
    v_cap := i.quantity = 1 and (select capitalise_refurbishment from public.business_settings where business_id = b);
    if v_cap then
      v_debit := app.inv_account(b, i.classification);
      if e.item_cost_kind = 'repair' then update public.inventory_items set repair_cost = repair_cost + e.amount, total_cost = total_cost + e.amount where id = i.id;
      else update public.inventory_items set additional_cost = additional_cost + e.amount, total_cost = total_cost + e.amount where id = i.id; end if;
      perform app.move(i.id, 'cost_added', 0, e.amount, 'expense', e.id, e.expense_date, e.description);
    else v_debit := app.acc(b, 'refurb_direct'); end if;
  end if;
  v_credit := case when e.paid_by_owner then app.acc(b, 'owner_capital') when e.pay_from is not null then app.bank_ledger(b, e.pay_from) else app.acc(b, 'ap') end;
  v_je := app.post(b, e.expense_date, 'expense', e.id, c.name || ': ' || e.description, coalesce(e.reference, e.expense_number), e.activity_id, jsonb_build_array(app.ln(v_debit, e.amount, 0, null, e.description), app.ln(v_credit, 0, e.amount, null, e.expense_number)));
  update public.expenses set journal_entry_id = v_je, capitalised = v_cap, approval_status = 'approved', approved_by = auth.uid(), approved_at = now(),
    amount_paid = case when e.paid_by_owner or e.pay_from is not null then e.amount else 0 end, payment_status = case when e.paid_by_owner or e.pay_from is not null then 'paid' else 'unpaid' end where id = e.id;
  if e.pay_from is not null then -- same journal, listed once in the payment register
    v_no := app.next_number(b, 'payment', e.expense_date);
    insert into public.payments (id, business_id, payment_number, kind, supplier_id, activity_id, bank_account_id, payment_date, amount, method, reference, journal_entry_id, created_by)
      values (v_pay, b, v_no, 'expense_payment', e.supplier_id, e.activity_id, e.pay_from, e.expense_date, e.amount, e.payment_method, e.reference, v_je, auth.uid());
    insert into public.payment_allocations (business_id, payment_id, document_type, document_id, allocated_amount, allocated_on, created_by) values (b, v_pay, 'expense', e.id, e.amount, e.expense_date, auth.uid());
  end if;
  perform app.snapshot('expense', e.id);
end $$;

-- p: {date, category_id, activity_id, supplier_id, description, amount, tax_amount, pay: bank|owner|later, bank_account_id, method, due_date, reference, notes, receipt_path, inventory_item_id, item_cost_kind: repair|additional}
create or replace function public.create_expense(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); c public.expense_categories; v_pay text := coalesce(app.txt(p, 'pay'), 'bank'); v_date date := app.dt(p, 'date', app.today()); v_act uuid; v_item uuid := app.uid(p, 'inventory_item_id'); v_auto boolean; v_path text := app.txt(p, 'receipt_path'); v_supp uuid := app.uid(p, 'supplier_id');
begin
  perform app.need(p_business, 'expenses.create');
  r := app.idem_begin(p_business, p_key, 'create_expense', p); if r is not null then return r; end if;
  select * into c from public.expense_categories where id = app.uid(p, 'category_id', true) and business_id = p_business and is_active;
  if not found then perform app.fail('Choose a category.'); end if;
  if c.use_purchases then perform app.fail('Stock is bought through Purchases, so that it is counted in your inventory.'); end if;
  if v_item is not null then
    select app.class_activity(p_business, pr.classification) into v_act from public.inventory_items i join public.products pr on pr.id = i.product_id where i.id = v_item and i.business_id = p_business and i.is_individual;
    if v_act is null then perform app.fail('Item not found.'); end if;
  elsif app.txt(p, 'activity_id') is null and c.default_activity_code is not null then v_act := app.act(p_business, c.default_activity_code);
  else v_act := app.act_in(p_business, p); end if;
  if v_supp is not null and not exists (select 1 from public.suppliers where id = v_supp and business_id = p_business) then perform app.fail('Choose a supplier from the list.'); end if;
  if v_pay not in ('bank', 'owner', 'later') then perform app.fail('Choose how it was paid.'); end if;
  if v_pay = 'bank' then perform app.bank_ledger(p_business, app.uid(p, 'bank_account_id', true)); end if;
  if v_pay = 'later' and v_supp is null then perform app.fail('Choose the supplier you owe.'); end if;
  if v_date > app.today() then perform app.fail('The date cannot be in the future.'); end if;
  if app.money(p, 'amount') <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  if app.money(p, 'tax_amount', 0) > app.money(p, 'amount') then perform app.fail('The tax cannot be more than the amount.'); end if;
  if v_path is not null and v_path not like p_business || '/%' then perform app.fail('Invalid receipt file.'); end if;
  insert into public.expenses (id, business_id, expense_number, activity_id, category_id, supplier_id, inventory_item_id, item_cost_kind, expense_date, due_date, reference, description, amount, tax_amount, payment_method, pay_from, paid_by_owner, receipt_url, notes, created_by)
    values (v_id, p_business, app.next_number(p_business, 'expense', v_date), v_act, c.id, v_supp, v_item, case when app.txt(p, 'item_cost_kind') = 'additional' then 'additional' else 'repair' end, v_date, case when v_pay = 'later' then app.dt(p, 'due_date', v_date + 30) end, app.txt(p, 'reference'), app.txt(p, 'description', true), app.money(p, 'amount'), app.money(p, 'tax_amount', 0),
      case v_pay when 'bank' then app.method(p_business, p) when 'owner' then 'owner' end, case when v_pay = 'bank' then app.uid(p, 'bank_account_id') end, v_pay = 'owner', v_path, coalesce(app.txt(p, 'notes'), ''), auth.uid());
  if v_path is not null then update public.documents set reference_type = 'expense', reference_id = v_id where file_path = v_path and business_id = p_business; end if;
  v_auto := app.can(p_business, 'expenses.approve') or not (select expense_approval_required from public.business_settings where business_id = p_business);
  if v_auto then perform app.post_expense(v_id); end if;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', expense_number, 'status', approval_status) from public.expenses where id = v_id));
end $$;

create or replace function public.decide_expense(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; e public.expenses;
begin
  perform app.need(p_business, 'expenses.approve');
  r := app.idem_begin(p_business, p_key, 'decide_expense', p); if r is not null then return r; end if;
  select * into e from public.expenses where id = app.uid(p, 'id', true) and business_id = p_business for update;
  if not found or e.approval_status <> 'pending' then perform app.fail('This expense is not waiting for approval.'); end if;
  if app.bool(p, 'approve') then perform app.post_expense(e.id);
  else update public.expenses set approval_status = 'rejected', rejection_reason = app.txt(p, 'reason', true), approved_by = auth.uid(), approved_at = now() where id = e.id; end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', e.id));
end $$;

create or replace function app.void_expense(p_business uuid, p_id uuid, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.expenses; i public.inventory_items; v_pay uuid;
begin
  select * into e from public.expenses where id = p_id and business_id = p_business for update;
  if not found or e.approval_status <> 'approved' then perform app.fail('Only an approved expense can be voided.'); end if;
  select y.id into v_pay from public.payments y where y.journal_entry_id = e.journal_entry_id;
  if e.amount_paid > 0 and v_pay is null and not e.paid_by_owner then perform app.fail('This bill has payments. Void the payment first.'); end if;
  if e.capitalised then
    select * into i from public.inventory_items where id = e.inventory_item_id for update;
    if i.quantity = 0 then perform app.fail('The item was already sold with this cost included, so it cannot be voided.'); end if;
    update public.inventory_items set total_cost = total_cost - e.amount,
      repair_cost = repair_cost - case when e.item_cost_kind = 'repair' then e.amount else 0 end, additional_cost = additional_cost - case when e.item_cost_kind = 'additional' then e.amount else 0 end where id = i.id;
    perform app.move(i.id, 'cost_removed', 0, -e.amount, 'expense', e.id, p_date, p_reason);
  end if;
  perform app.reverse(e.journal_entry_id, p_date, p_reason);
  update public.payment_allocations set voided_at = now() where payment_id = v_pay;
  update public.payments set status = 'void', void_reason = p_reason where id = v_pay;
  update public.expenses set approval_status = 'void', amount_paid = 0, payment_status = 'unpaid', rejection_reason = p_reason where id = e.id;
end $$;

-- >>> 20261224000700_banking_assets_settings.sql
-- Owner money, transfers, banking, reconciliation, assets, tax set-up, e-Invoice records, settings, reversal, first-time set-up.

-- ------------------------------------------------------------------ simple money movements
-- p: {type: drawing|capital|income|transfer|sst_payment, amount, date, bank_account_id, to_bank_account_id?, fee?, account_id?, activity_id?, description, reference}
create or replace function public.record_transaction(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_type text := app.txt(p, 'type', true); v_amt numeric; v_date date := app.dt(p, 'date', app.today()); v_bank uuid; v_act uuid; v_id uuid; v_fee numeric := app.money(p, 'fee', 0); a public.accounts; v_desc text := app.txt(p, 'description'); v_ref text := app.txt(p, 'reference');
begin
  perform app.need(p_business, 'transactions.create');
  r := app.idem_begin(p_business, p_key, 'record_transaction', p); if r is not null then return r; end if;
  v_amt := app.money(p, 'amount'); if v_amt <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  v_bank := app.bank_ledger(p_business, app.uid(p, 'bank_account_id', true));
  v_act := case when app.txt(p, 'activity_id') is null then app.act(p_business, 'GEN') else app.act_in(p_business, p) end;
  if v_type = 'drawing' then
    v_id := app.post(p_business, v_date, 'owner_drawing', null, coalesce(v_desc, 'Owner drawing'), v_ref, v_act, jsonb_build_array(app.ln(app.acc(p_business, 'owner_drawings'), v_amt, 0), app.ln(v_bank, 0, v_amt)));
  elsif v_type = 'capital' then
    v_id := app.post(p_business, v_date, 'owner_capital', null, coalesce(v_desc, 'Owner put money in'), v_ref, v_act, jsonb_build_array(app.ln(v_bank, v_amt, 0), app.ln(app.acc(p_business, 'owner_capital'), 0, v_amt)));
  elsif v_type = 'income' then
    if app.uid(p, 'account_id') is null then select * into a from public.accounts where business_id = p_business and system_key = 'other_income';
    else select * into a from public.accounts where id = app.uid(p, 'account_id') and business_id = p_business and account_type = 'revenue'; if not found then perform app.fail('Choose an income account.'); end if; end if;
    v_id := app.post(p_business, v_date, 'other_income', null, coalesce(v_desc, a.account_name), v_ref, v_act, jsonb_build_array(app.ln(v_bank, v_amt, 0), app.ln(a.id, 0, v_amt)));
  elsif v_type = 'transfer' then
    if app.uid(p, 'bank_account_id') = app.uid(p, 'to_bank_account_id', true) then perform app.fail('Choose two different accounts.'); end if;
    v_id := app.post(p_business, v_date, 'transfer', null, coalesce(v_desc, 'Transfer between accounts'), v_ref, v_act,
      jsonb_build_array(app.ln(app.bank_ledger(p_business, app.uid(p, 'to_bank_account_id')), v_amt, 0), app.ln(v_bank, 0, v_amt + v_fee), app.ln(app.acc(p_business, 'bank_charges'), v_fee, 0)));
  elsif v_type = 'sst_payment' then
    v_id := app.post(p_business, v_date, 'sst_payment', null, coalesce(v_desc, 'SST paid to Customs'), v_ref, v_act, jsonb_build_array(app.ln(app.acc(p_business, 'sst_payable'), v_amt, 0), app.ln(v_bank, 0, v_amt)));
  else perform app.fail('Choose the type of transaction.');
  end if;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'number', journal_number) from public.journal_entries where id = v_id));
end $$;

-- ------------------------------------------------------------------ bank accounts
create or replace function public.save_bank_account(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_code text; v_acc uuid; v_name text := app.txt(p, 'account_name', true); v_open numeric; v_kind text := coalesce(app.txt(p, 'kind'), 'bank'); v_num text := regexp_replace(coalesce(p ->> 'account_number', ''), '\D', '', 'g'); v_date date; v_over boolean;
begin
  perform app.need(p_business, 'banking.manage');
  if v_id is not null then
    update public.bank_accounts set account_name = v_name, bank_name = app.txt(p, 'bank_name'), is_active = app.bool(p, 'is_active', true), account_number_masked = case when v_num <> '' then '****' || right(v_num, 4) else account_number_masked end where id = v_id and business_id = p_business returning ledger_account_id into v_acc;
    if not found then perform app.fail('Account not found.'); end if;
    update public.accounts set account_name = v_name where id = v_acc;
    return v_id;
  end if;
  v_open := app.money(p, 'opening_balance', 0); v_over := app.bool(p, 'overdrawn'); v_date := app.dt(p, 'opening_date', app.today());
  if v_kind not in ('bank', 'cash', 'ewallet') then perform app.fail('Choose the type of account.'); end if;
  if v_num <> '' and char_length(v_num) < 4 then perform app.fail('Enter at least the last 4 digits.'); end if;
  perform 1 from public.businesses where id = p_business for update;
  select lpad((coalesce(max(account_code::integer), 1000) + 10)::text, 4, '0') into v_code from public.accounts where business_id = p_business and account_code ~ '^10[0-9]{2}$';
  if v_code::integer > 1099 then select lpad(g::text, 4, '0') into v_code from generate_series(1001, 1099) g where not exists (select 1 from public.accounts where business_id = p_business and account_code = g::text) limit 1; end if;
  insert into public.accounts (business_id, account_code, account_name, account_type, normal_balance, report_group, description) values (p_business, v_code, v_name, 'asset', 'debit', 'current_asset', 'Bank or cash account') returning id into v_acc;
  insert into public.bank_accounts (business_id, ledger_account_id, account_name, kind, bank_name, account_number_masked, opening_balance, opening_date)
    values (p_business, v_acc, v_name, v_kind, app.txt(p, 'bank_name'), case when v_num <> '' then '****' || right(v_num, 4) end, case when v_over then -v_open else v_open end, v_date) returning id into v_id;
  if v_open > 0 then
    perform app.post(p_business, v_date, 'opening_balance', v_id, 'Opening balance: ' || v_name, null, app.act(p_business, 'GEN'),
      case when v_over then jsonb_build_array(app.ln(app.acc(p_business, 'opening_equity'), v_open, 0), app.ln(v_acc, 0, v_open)) else jsonb_build_array(app.ln(v_acc, v_open, 0), app.ln(app.acc(p_business, 'opening_equity'), 0, v_open)) end);
  end if;
  return v_id;
end $$;

-- Names only, for people who take payments but may not see balances.
create or replace function public.payment_accounts(p_business uuid) returns table (id uuid, account_name text, kind text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'payments.record', 'coaching.payments', 'expenses.create', 'transactions.create', 'banking.view', 'payments.refund');
  return query select b.id, b.account_name, b.kind from public.bank_accounts b where b.business_id = p_business and b.is_active order by b.kind = 'cash', b.created_at;
end $$;

-- ------------------------------------------------------------------ statements: importing never posts anything
create or replace function public.import_statement(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_bank uuid := app.uid(p, 'bank_account_id', true); v_imp uuid := gen_random_uuid(); n integer; v_new integer;
begin
  perform app.need(p_business, 'banking.manage');
  r := app.idem_begin(p_business, p_key, 'import_statement', p); if r is not null then return r; end if;
  perform app.bank_ledger(p_business, v_bank);
  if jsonb_typeof(p -> 'rows') is distinct from 'array' then perform app.fail('The file has no rows.'); end if;
  n := jsonb_array_length(p -> 'rows');
  if n not between 1 and 5000 then perform app.fail('Import between 1 and 5,000 rows at a time.'); end if;
  insert into public.bank_imports (id, business_id, bank_account_id, file_name, rows_total, rows_new, created_by) values (v_imp, p_business, v_bank, left(coalesce(app.txt(p, 'file_name'), 'statement.csv'), 200), n, 0, auth.uid());
  insert into public.bank_transactions (business_id, bank_account_id, import_id, transaction_date, description, debit, credit, external_reference, occurrence)
    select p_business, v_bank, v_imp, d, descr, dr, cr, ref, row_number() over (partition by d, dr, cr, ref, descr order by ord) from (
      select app.dt(x, 'date') d, left(coalesce(app.txt(x, 'description'), ''), 500) descr, app.money(x, 'debit', 0) dr, app.money(x, 'credit', 0) cr, left(coalesce(app.txt(x, 'reference'), ''), 200) ref, ord from jsonb_array_elements(p -> 'rows') with ordinality t(x, ord)) q
    on conflict do nothing;
  get diagnostics v_new = row_count;
  update public.bank_imports set rows_new = v_new where id = v_imp;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_imp, 'rows', n, 'new', v_new, 'already_there', n - v_new));
exception when check_violation then perform app.fail('Every row needs either money in or money out.');
end $$;

create or replace function public.bank_suggestions(p_business uuid, p_bank uuid) returns table (bank_transaction_id uuid, journal_line_id uuid, journal_entry_id uuid, journal_number text, transaction_date date, description text, reference text, amount numeric, score integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_days integer; v_acc uuid;
begin
  perform app.need(p_business, 'banking.view');
  select bank_match_days into v_days from public.business_settings where business_id = p_business;
  select ledger_account_id into v_acc from public.bank_accounts where id = p_bank and business_id = p_business;
  return query
  select * from (
    select t.id bt, l.id jl, e.id je, e.journal_number jn, e.transaction_date jd, e.description de, e.reference re, l.debit - l.credit am,
      (100 - 8 * abs(t.transaction_date - e.transaction_date) + case when nullif(e.reference, '') is not null and position(lower(e.reference) in lower(t.description || ' ' || t.external_reference)) > 0 then 40 else 0 end)::integer s
    from public.bank_transactions t
    join public.journal_entry_lines l on l.account_id = v_acc and l.debit - l.credit = t.credit - t.debit
    join public.journal_entries e on e.id = l.journal_entry_id and e.status = 'posted' and e.reversal_of is null and e.source_type <> 'opening_balance' and abs(e.transaction_date - t.transaction_date) <= v_days
    where t.bank_account_id = p_bank and t.reconciliation_status = 'unmatched' and not exists (select 1 from public.bank_matches m where m.journal_line_id = l.id)) q
  order by q.bt, q.s desc, q.jl;
end $$;

-- p: {bank_transaction_id, line_ids: [..]}. One statement line can cover several ledger lines if the amounts add up exactly.
-- Ledger lines of one bank account that no statement line is matched to yet (for a settlement that covers several entries).
create or replace function public.bank_open_lines(p_business uuid, p_bank uuid) returns table (journal_line_id uuid, journal_entry_id uuid, journal_number text, transaction_date date, description text, amount numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'banking.view');
  return query
  select l.id, e.id, e.journal_number, e.transaction_date, e.description, l.debit - l.credit
  from public.bank_accounts b
  join public.journal_entry_lines l on l.account_id = b.ledger_account_id
  join public.journal_entries e on e.id = l.journal_entry_id
  where b.id = p_bank and b.business_id = p_business and e.status = 'posted' and e.reversal_of is null and e.source_type <> 'opening_balance'
    and not exists (select 1 from public.bank_matches m where m.journal_line_id = l.id)
  order by e.transaction_date desc, e.journal_number desc limit 300;
end $$;

create or replace function public.match_bank(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.bank_transactions; v_acc uuid; v_sum numeric; n integer; v_ids uuid[];
begin
  perform app.need(p_business, 'banking.reconcile');
  select * into t from public.bank_transactions where id = app.uid(p, 'bank_transaction_id', true) and business_id = p_business for update;
  if not found or t.reconciliation_status <> 'unmatched' then perform app.fail('This statement line is already matched.'); end if;
  select ledger_account_id into v_acc from public.bank_accounts where id = t.bank_account_id;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'line_ids', '[]')) x;
  select sum(l.debit - l.credit), count(*) into v_sum, n from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id where l.id = any (v_ids) and l.account_id = v_acc and e.status = 'posted';
  if n is distinct from array_length(v_ids, 1) then perform app.fail('Choose transactions from the same account.'); end if;
  if v_sum <> t.credit - t.debit then perform app.fail('The amounts do not match: statement ' || app.rm(t.credit - t.debit) || ', ledger ' || app.rm(v_sum) || '.'); end if;
  insert into public.bank_matches (business_id, bank_transaction_id, journal_line_id, matched_by) select p_business, t.id, x, auth.uid() from unnest(v_ids) x;
  update public.bank_transactions set reconciliation_status = 'matched' where id = t.id;
exception when unique_violation then perform app.fail('That transaction is already matched to another statement line.');
end $$;

create or replace function public.set_bank_line(p_business uuid, p jsonb) returns void -- {bank_transaction_id, action: unmatch|ignore|restore}
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.bank_transactions; v_action text := app.txt(p, 'action', true);
begin
  perform app.need(p_business, 'banking.reconcile');
  select * into t from public.bank_transactions where id = app.uid(p, 'bank_transaction_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Statement line not found.'); end if;
  if t.reconciliation_status = 'reconciled' then perform app.fail('This line is part of a completed reconciliation. Reopen it first.'); end if;
  if v_action = 'unmatch' and t.reconciliation_status = 'matched' then delete from public.bank_matches where bank_transaction_id = t.id; update public.bank_transactions set reconciliation_status = 'unmatched' where id = t.id;
  elsif v_action = 'ignore' and t.reconciliation_status = 'unmatched' then update public.bank_transactions set reconciliation_status = 'ignored' where id = t.id;
  elsif v_action = 'restore' and t.reconciliation_status = 'ignored' then update public.bank_transactions set reconciliation_status = 'unmatched' where id = t.id;
  else perform app.fail('That is not possible for this line.'); end if;
end $$;

-- For bank charges, interest and similar items that are only on the statement. Always a person's decision, once per line.
create or replace function public.record_bank_line(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; t public.bank_transactions; a public.accounts; v_bank uuid; v_id uuid; v_act uuid; v_line uuid; x numeric;
begin
  perform app.need(p_business, 'banking.reconcile');
  r := app.idem_begin(p_business, p_key, 'record_bank_line', p); if r is not null then return r; end if;
  select * into t from public.bank_transactions where id = app.uid(p, 'bank_transaction_id', true) and business_id = p_business for update;
  if not found or t.reconciliation_status <> 'unmatched' then perform app.fail('This statement line is already matched.'); end if;
  select * into a from public.accounts where id = app.uid(p, 'account_id', true) and business_id = p_business;
  if not found or a.is_control or exists (select 1 from public.bank_accounts where ledger_account_id = a.id) then perform app.fail('Choose an income, expense or owner account. Payments and transfers are recorded in their own modules.'); end if;
  v_act := app.act_in(p_business, p); v_bank := app.bank_ledger(p_business, t.bank_account_id); x := t.credit - t.debit;
  v_id := app.post(p_business, t.transaction_date, 'bank_entry', t.id, coalesce(app.txt(p, 'description'), nullif(t.description, ''), a.account_name), nullif(t.external_reference, ''), v_act,
    jsonb_build_array(app.ln(v_bank, greatest(x, 0), greatest(-x, 0)), app.ln(a.id, greatest(-x, 0), greatest(x, 0))));
  select id into v_line from public.journal_entry_lines where journal_entry_id = v_id and account_id = v_bank;
  insert into public.bank_matches (business_id, bank_transaction_id, journal_line_id, matched_by) values (p_business, t.id, v_line, auth.uid());
  update public.bank_transactions set reconciliation_status = 'matched' where id = t.id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
end $$;

create or replace function app.recon_preview(p_business uuid, p_bank uuid, p_end date) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'reconciled_balance', b.opening_balance + coalesce((select sum(t.credit - t.debit) from public.bank_transactions t where t.bank_account_id = b.id and t.transaction_date <= p_end and t.reconciliation_status in ('matched', 'reconciled')), 0),
    'unmatched_lines', (select count(*) from public.bank_transactions t where t.bank_account_id = b.id and t.transaction_date <= p_end and t.reconciliation_status = 'unmatched'),
    'ledger_balance', coalesce((select sum(l.debit - l.credit) from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id where l.account_id = b.ledger_account_id and e.status in ('posted', 'reversed') and e.transaction_date <= p_end), 0),
    'outstanding', (select coalesce(jsonb_agg(jsonb_build_object('journal_number', e.journal_number, 'date', e.transaction_date, 'description', e.description, 'amount', l.debit - l.credit) order by e.transaction_date, e.journal_number), '[]')
      from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id
      where l.account_id = b.ledger_account_id and e.status in ('posted', 'reversed') and e.source_type <> 'opening_balance' and e.transaction_date <= p_end
        and not exists (select 1 from public.bank_matches m join public.bank_transactions t on t.id = m.bank_transaction_id where m.journal_line_id = l.id and t.transaction_date <= p_end)
        -- an entry and its reversal cancel out when neither reached the bank
        and not exists (select 1 from public.journal_entries o where o.id = coalesce(e.reversed_by, e.reversal_of) and o.transaction_date <= p_end
          and not exists (select 1 from public.journal_entry_lines ol join public.bank_matches om on om.journal_line_id = ol.id where ol.journal_entry_id = o.id and ol.account_id = b.ledger_account_id))))
  from public.bank_accounts b where b.id = p_bank and b.business_id = p_business
$$;
create or replace function public.reconciliation_preview(p_business uuid, p_bank uuid, p_end date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$ begin perform app.need(p_business, 'banking.view'); return app.recon_preview(p_business, p_bank, p_end); end $$;

create or replace function public.complete_reconciliation(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_bank uuid := app.uid(p, 'bank_account_id', true); v_end date := app.dt(p, 'period_end'); v_start date := app.dt(p, 'period_start'); v_bal numeric; x jsonb; v_id uuid; t text := app.txt(p, 'statement_balance', true);
begin
  perform app.need(p_business, 'banking.reconcile');
  r := app.idem_begin(p_business, p_key, 'complete_reconciliation', p); if r is not null then return r; end if;
  if t !~ '^-?\d{1,11}(\.\d{1,2})?$' then perform app.fail('Enter the closing balance on the statement.'); end if;
  v_bal := t::numeric;
  if v_end < v_start or v_end > app.today() then perform app.fail('Check the statement dates.'); end if;
  perform 1 from public.bank_accounts where id = v_bank and business_id = p_business for update;
  if not found then perform app.fail('Choose the bank account.'); end if;
  if exists (select 1 from public.bank_reconciliations where bank_account_id = v_bank and status = 'completed' and period_end >= v_end) then perform app.fail('This period is already reconciled.'); end if;
  x := app.recon_preview(p_business, v_bank, v_end);
  if (x ->> 'unmatched_lines')::integer > 0 then perform app.fail((x ->> 'unmatched_lines') || ' statement line(s) are not matched yet.'); end if;
  if (x ->> 'reconciled_balance')::numeric <> v_bal then perform app.fail('Not balanced: the statement says ' || app.rm(v_bal) || ' but matched transactions give ' || app.rm((x ->> 'reconciled_balance')::numeric) || '. Difference ' || app.rm(v_bal - (x ->> 'reconciled_balance')::numeric) || '.'); end if;
  insert into public.bank_reconciliations (business_id, bank_account_id, period_start, period_end, statement_balance, reconciled_balance, ledger_balance, outstanding_items, completed_by)
    values (p_business, v_bank, v_start, v_end, v_bal, (x ->> 'reconciled_balance')::numeric, (x ->> 'ledger_balance')::numeric, x -> 'outstanding', auth.uid()) returning id into v_id;
  update public.bank_transactions set reconciliation_status = 'reconciled' where bank_account_id = v_bank and transaction_date <= v_end and reconciliation_status = 'matched';
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
end $$;

create or replace function public.reopen_reconciliation(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.bank_reconciliations; v_prev date;
begin
  perform app.need(p_business, 'banking.reconcile');
  select * into c from public.bank_reconciliations where id = app.uid(p, 'id', true) and business_id = p_business and status = 'completed' for update;
  if not found then perform app.fail('Reconciliation not found.'); end if;
  if exists (select 1 from public.bank_reconciliations where bank_account_id = c.bank_account_id and status = 'completed' and period_end > c.period_end) then perform app.fail('Reopen the latest reconciliation first.'); end if;
  update public.bank_reconciliations set status = 'reopened' where id = c.id;
  select max(period_end) into v_prev from public.bank_reconciliations where bank_account_id = c.bank_account_id and status = 'completed';
  update public.bank_transactions set reconciliation_status = 'matched' where bank_account_id = c.bank_account_id and reconciliation_status = 'reconciled' and (v_prev is null or transaction_date > v_prev);
end $$;

-- ------------------------------------------------------------------ fixed assets
-- p: {name, account: equipment|fixed_assets, activity_id, supplier_id, date, cost, residual_value, useful_life_months, pay: bank|owner, bank_account_id, serial_number, capital_allowance_note, notes}
create or replace function public.add_asset(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); v_date date := app.dt(p, 'date', app.today()); v_cost numeric; v_acc uuid; v_act uuid; v_no text; v_je uuid; v_owner boolean := app.txt(p, 'pay') = 'owner';
begin
  perform app.need(p_business, 'tax.manage', 'transactions.create');
  r := app.idem_begin(p_business, p_key, 'add_asset', p); if r is not null then return r; end if;
  v_cost := app.money(p, 'cost'); v_act := app.act_in(p_business, p); v_acc := app.acc(p_business, case when app.txt(p, 'account') = 'fixed_assets' then 'fixed_assets' else 'equipment' end);
  v_no := app.next_number(p_business, 'asset', v_date);
  insert into public.fixed_assets (id, business_id, asset_number, name, activity_id, supplier_id, asset_account_id, acquired_on, cost, residual_value, useful_life_months, serial_number, capital_allowance_note, notes, created_by)
    values (v_id, p_business, v_no, app.txt(p, 'name', true), v_act, app.uid(p, 'supplier_id'), v_acc, v_date, v_cost, app.money(p, 'residual_value', 0), app.qty(p, 'useful_life_months')::integer, app.txt(p, 'serial_number'), coalesce(app.txt(p, 'capital_allowance_note'), ''), coalesce(app.txt(p, 'notes'), ''), auth.uid());
  v_je := app.post(p_business, v_date, 'asset', v_id, 'Asset bought: ' || app.txt(p, 'name'), v_no, v_act, jsonb_build_array(app.ln(v_acc, v_cost, 0), app.ln(case when v_owner then app.acc(p_business, 'owner_capital') else app.bank_ledger(p_business, app.uid(p, 'bank_account_id', true)) end, 0, v_cost)));
  update public.fixed_assets set journal_entry_id = v_je where id = v_id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'number', v_no));
exception when check_violation then perform app.fail('Check the cost, residual value and useful life.');
end $$;

-- Straight-line, whole months, starting the month after purchase. Catches up missed months; never passes the depreciable amount.
create or replace function public.run_depreciation(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_end date := (date_trunc('month', app.dt(p, 'month')) + interval '1 month' - interval '1 day')::date; f public.fixed_assets; v_months integer; v_due numeric; v_total numeric := 0; v_j jsonb := '[]'; v_id uuid := gen_random_uuid(); v_je uuid;
begin
  perform app.need(p_business, 'tax.manage', 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'run_depreciation', p); if r is not null then return r; end if;
  if v_end > app.today() then perform app.fail('Depreciation is recorded after the month ends.'); end if;
  if exists (select 1 from public.depreciation_runs d join public.journal_entries e on e.id = d.journal_entry_id where d.business_id = p_business and d.period_end >= v_end and e.status = 'posted') then perform app.fail('Depreciation is already recorded up to that month.'); end if;
  for f in select * from public.fixed_assets where business_id = p_business and status = 'in_use' and acquired_on <= v_end order by asset_number for update loop
    v_months := least(f.useful_life_months, (extract(year from v_end)::integer * 12 + extract(month from v_end)::integer) - (extract(year from f.acquired_on)::integer * 12 + extract(month from f.acquired_on)::integer));
    v_due := round((f.cost - f.residual_value) * v_months / f.useful_life_months, 2) - f.accumulated_depreciation;
    if v_due > 0 then
      v_j := v_j || app.ln(app.acc(p_business, 'depreciation'), v_due, 0, f.activity_id, f.asset_number || ' ' || f.name) || app.ln(app.acc(p_business, 'accum_dep'), 0, v_due, f.activity_id, f.asset_number);
      update public.fixed_assets set accumulated_depreciation = accumulated_depreciation + v_due, depreciated_to = v_end where id = f.id;
      v_total := v_total + v_due;
    end if;
  end loop;
  if v_total = 0 then perform app.fail('There is nothing to depreciate for that month.'); end if;
  insert into public.depreciation_runs (id, business_id, period_end, total, created_by) values (v_id, p_business, v_end, v_total, auth.uid());
  v_je := app.post(p_business, v_end, 'depreciation', v_id, 'Depreciation to ' || to_char(v_end, 'DD Mon YYYY'), null, app.act(p_business, 'GEN'), v_j);
  update public.depreciation_runs set journal_entry_id = v_je where id = v_id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'total', v_total));
end $$;

create or replace function public.dispose_asset(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; f public.fixed_assets; v_date date := app.dt(p, 'date', app.today()); v_got numeric := app.money(p, 'proceeds', 0); v_gain numeric; v_j jsonb;
begin
  perform app.need(p_business, 'tax.manage', 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'dispose_asset', p); if r is not null then return r; end if;
  select * into f from public.fixed_assets where id = app.uid(p, 'id', true) and business_id = p_business and status = 'in_use' for update;
  if not found then perform app.fail('Asset not found.'); end if;
  if v_date < greatest(f.acquired_on, f.depreciated_to) then perform app.fail('The date is before the last depreciation of this asset.'); end if;
  v_gain := v_got - (f.cost - f.accumulated_depreciation);
  v_j := jsonb_build_array(app.ln(app.acc(p_business, 'accum_dep'), f.accumulated_depreciation, 0), app.ln(f.asset_account_id, 0, f.cost), app.ln(app.acc(p_business, 'disposal'), greatest(-v_gain, 0), greatest(v_gain, 0)));
  if v_got > 0 then v_j := v_j || app.ln(app.bank_ledger(p_business, app.uid(p, 'bank_account_id', true)), v_got, 0); end if;
  perform app.post(p_business, v_date, 'asset_disposal', f.id, 'Asset disposed: ' || f.name, f.asset_number, f.activity_id, v_j);
  update public.fixed_assets set status = 'disposed', disposed_on = v_date, disposal_proceeds = v_got where id = f.id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', f.id, 'gain', v_gain));
end $$;

-- ------------------------------------------------------------------ one place to undo a posted transaction
create or replace function public.reverse_transaction(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; e public.journal_entries; v_date date := app.dt(p, 'date', app.today()); v_reason text := app.txt(p, 'reason', true); a public.payment_allocations; f public.fixed_assets; d public.depreciation_runs; l record;
begin
  perform app.need(p_business, 'journals.reverse');
  r := app.idem_begin(p_business, p_key, 'reverse_transaction', p); if r is not null then return r; end if;
  select * into e from public.journal_entries where id = app.uid(p, 'journal_id', true) and business_id = p_business for update;
  if not found then perform app.fail('Transaction not found.'); end if;
  if e.status = 'reversed' then perform app.fail('This transaction was already reversed.'); end if;
  if e.status <> 'posted' or e.reversal_of is not null then perform app.fail('Only an original, posted transaction can be reversed.'); end if;
  if v_date < e.transaction_date then perform app.fail('The reversal date cannot be before the original date.'); end if;
  if exists (select 1 from public.bank_matches m join public.journal_entry_lines jl on jl.id = m.journal_line_id join public.bank_transactions t on t.id = m.bank_transaction_id where jl.journal_entry_id = e.id and t.reconciliation_status = 'reconciled') then
    perform app.fail('This transaction is part of a completed bank reconciliation. Reopen the reconciliation first.');
  end if;
  for l in select distinct m.bank_transaction_id t from public.bank_matches m join public.journal_entry_lines jl on jl.id = m.journal_line_id where jl.journal_entry_id = e.id loop
    delete from public.bank_matches where bank_transaction_id = l.t;
    update public.bank_transactions set reconciliation_status = 'unmatched' where id = l.t;
  end loop;
  case e.source_type
    when 'manual', 'owner_drawing', 'owner_capital', 'other_income', 'transfer', 'sst_payment', 'bank_entry' then perform app.reverse(e.id, v_date, v_reason);
    when 'payment' then perform app.void_payment(p_business, e.source_id, v_date, v_reason);
    when 'invoice' then perform app.void_invoice(p_business, e.source_id, v_date, v_reason);
    when 'expense' then perform app.void_expense(p_business, e.source_id, v_date, v_reason);
    when 'allocation' then
      select * into a from public.payment_allocations where id = e.source_id and voided_at is null for update;
      perform app.settle(p_business, a.document_type, a.document_id, -a.allocated_amount, null);
      perform app.draw(p_business, case when a.payment_id is not null then 'payment' when a.credit_note_id is not null then 'credit_note' else 'purchase_return' end, coalesce(a.payment_id, a.credit_note_id, a.purchase_return_id), -a.allocated_amount);
      update public.payment_allocations set voided_at = now() where id = a.id;
      perform app.reverse(e.id, v_date, v_reason);
    when 'asset' then
      select * into f from public.fixed_assets where id = e.source_id for update;
      if f.status <> 'in_use' or f.accumulated_depreciation > 0 then perform app.fail('This asset was already depreciated or disposed of.'); end if;
      perform app.reverse(e.id, v_date, v_reason); update public.fixed_assets set status = 'void' where id = f.id;
    when 'credit_note' then perform app.fail('A credit note cannot be reversed. Issue a debit note or a new invoice instead.');
    when 'purchase_receipt' then perform app.fail('Use a purchase return to send the goods back.');
    when 'lesson' then perform app.fail('Open the lesson and choose Reopen.');
    when 'stock_adjustment', 'stock_count' then perform app.fail('Make the opposite stock adjustment instead.');
    when 'opening_balance' then perform app.fail('Correct an opening balance with a manual journal to Opening balance equity.');
    else perform app.fail('This transaction cannot be reversed directly.');
  end case;
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', e.id, 'reversed_by', reversed_by) from public.journal_entries where id = e.id));
end $$;

-- ------------------------------------------------------------------ tax set-up and compliance records
create or replace function public.save_tax_code(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_rate text := coalesce(app.txt(p, 'rate'), '0');
begin
  perform app.need(p_business, 'tax.manage');
  if v_id is not null then -- a used rate is never rewritten: end it and add a new row
    update public.tax_codes set description = app.txt(p, 'description', true), effective_to = app.txt(p, 'effective_to')::date, is_active = app.bool(p, 'is_active', true) where id = v_id and business_id = p_business;
    return v_id;
  end if;
  if v_rate !~ '^\d{1,3}(\.\d{1,3})?$' then perform app.fail('Enter the rate as a percentage.'); end if;
  if exists (select 1 from public.tax_codes where business_id = p_business and code = upper(app.txt(p, 'code', true)) and daterange(effective_from, effective_to, '[]') && daterange(app.dt(p, 'effective_from'), app.txt(p, 'effective_to')::date, '[]')) then
    perform app.fail('This code already has a rate for those dates. End the old rate first.'); end if;
  insert into public.tax_codes (business_id, code, description, tax_type, rate, effective_from, effective_to) values (p_business, upper(app.txt(p, 'code')), app.txt(p, 'description', true), coalesce(app.txt(p, 'tax_type'), 'none'), v_rate::numeric, app.dt(p, 'effective_from'), app.txt(p, 'effective_to')::date) returning id into v_id;
  return v_id;
exception when check_violation then perform app.fail('Check the code, rate and dates. Exempt codes have rate 0.');
end $$;
create or replace function public.save_tax_rule(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id');
begin
  perform app.need(p_business, 'tax.manage');
  if v_id is not null then update public.tax_rules set effective_to = app.dt(p, 'effective_to') where id = v_id and business_id = p_business; return v_id; end if;
  if not exists (select 1 from public.tax_codes where business_id = p_business and code = app.txt(p, 'tax_code', true)) then perform app.fail('Choose a tax code.'); end if;
  insert into public.tax_rules (business_id, applies_to, category_id, tax_code, effective_from, effective_to, verified_note) values (p_business, app.txt(p, 'applies_to', true), app.uid(p, 'category_id'), app.txt(p, 'tax_code'), app.dt(p, 'effective_from'), app.txt(p, 'effective_to')::date, app.txt(p, 'verified_note', true)) returning id into v_id;
  return v_id;
exception when check_violation then perform app.fail('Check the dates and what the rule applies to.');
end $$;
create or replace function public.save_compliance_rule(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id');
begin
  perform app.need(p_business, 'tax.manage');
  if v_id is not null then update public.compliance_rules set effective_to = app.txt(p, 'effective_to')::date, checked_on = app.dt(p, 'checked_on', app.today()), checked_by = auth.uid() where id = v_id and business_id = p_business; return v_id; end if;
  insert into public.compliance_rules (business_id, authority, rule_key, title, value, effective_from, effective_to, source_url, checked_on, checked_by)
    values (p_business, app.txt(p, 'authority', true), app.txt(p, 'rule_key', true), app.txt(p, 'title', true), app.txt(p, 'value', true), app.dt(p, 'effective_from'), app.txt(p, 'effective_to')::date, app.txt(p, 'source_url'), app.dt(p, 'checked_on', app.today()), auth.uid()) returning id into v_id;
  return v_id;
exception when check_violation then perform app.fail('Check the short name (small letters, numbers and _), the dates and the https:// link.');
end $$;

create unique index einvoice_invoice_once on public.einvoice_documents (invoice_id) where invoice_id is not null and validation_status not in ('rejected', 'cancelled');
create unique index einvoice_credit_once on public.einvoice_documents (credit_note_id) where credit_note_id is not null and validation_status not in ('rejected', 'cancelled');
create unique index einvoice_purchase_once on public.einvoice_documents (purchase_id) where purchase_id is not null and validation_status not in ('rejected', 'cancelled');

-- Prepares a record. It stays "pending": this portal cannot declare anything valid by itself.
-- p: {kind: invoice|credit_note|refund_note|self_billed_invoice|consolidated, id | invoice_ids: []}
create or replace function public.prepare_einvoice(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_kind text := app.txt(p, 'kind', true); v_id uuid := gen_random_uuid(); v_doc uuid := app.uid(p, 'id'); i public.invoices; c public.credit_notes; u public.purchases; v_ids uuid[]; v_total numeric; v_last date; n integer;
begin
  perform app.need(p_business, 'tax.manage');
  r := app.idem_begin(p_business, p_key, 'prepare_einvoice', p); if r is not null then return r; end if;
  if v_kind = 'invoice' then
    select * into i from public.invoices where id = v_doc and business_id = p_business and status <> 'void'; if not found then perform app.fail('Invoice not found.'); end if;
    if exists (select 1 from public.einvoice_consolidated_items x join public.einvoice_documents d on d.id = x.einvoice_id where x.invoice_id = i.id and d.validation_status not in ('rejected', 'cancelled')) then perform app.fail('This invoice is already in a consolidated e-Invoice.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, invoice_id, document_date, total, created_by) values (v_id, p_business, case i.kind when 'debit_note' then 'debit_note' else 'invoice' end, case i.kind when 'debit_note' then '03' else '01' end, i.id, i.issue_date, i.total, auth.uid());
  elsif v_kind in ('credit_note', 'refund_note') then
    select * into c from public.credit_notes where id = v_doc and business_id = p_business; if not found then perform app.fail('Credit note not found.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, credit_note_id, document_date, total, created_by) values (v_id, p_business, v_kind, case v_kind when 'credit_note' then '02' else '04' end, c.id, c.issue_date, c.total, auth.uid());
  elsif v_kind = 'self_billed_invoice' then
    select * into u from public.purchases where id = v_doc and business_id = p_business and received_total > 0; if not found then perform app.fail('Purchase not found.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, purchase_id, document_date, total, created_by) values (v_id, p_business, v_kind, '11', u.id, u.purchase_date, u.received_total, auth.uid());
  elsif v_kind = 'consolidated' then
    select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'invoice_ids', '[]')) x;
    perform 1 from public.businesses where id = p_business for update;
    select sum(total), max(issue_date), count(*) into v_total, v_last, n from public.invoices where id = any (v_ids) and business_id = p_business and status <> 'void' and kind <> 'debit_note';
    if n = 0 or n is distinct from array_length(v_ids, 1) then perform app.fail('Choose the invoices to combine.'); end if;
    if (select count(distinct date_trunc('month', issue_date)) from public.invoices where id = any (v_ids)) > 1 then perform app.fail('Combine invoices of one month only.'); end if;
    if exists (select 1 from public.einvoice_documents where invoice_id = any (v_ids) and validation_status not in ('rejected', 'cancelled'))
       or exists (select 1 from public.einvoice_consolidated_items x join public.einvoice_documents d on d.id = x.einvoice_id where x.invoice_id = any (v_ids) and d.validation_status not in ('rejected', 'cancelled')) then perform app.fail('One of these invoices already has an e-Invoice record.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, document_date, total, created_by) values (v_id, p_business, 'consolidated', '01', v_last, v_total, auth.uid());
    insert into public.einvoice_consolidated_items select v_id, p_business, x from unnest(v_ids) x;
  else perform app.fail('Choose the type of e-Invoice.'); end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
exception when unique_violation then perform app.fail('This document already has an e-Invoice record.');
end $$;

-- What a person may note after using the MyInvois portal by hand. Never "valid".
create or replace function public.update_einvoice(p_business uuid, p jsonb) returns void -- {id, action: submitted|rejected|cancelled, submission_reference, document_uuid, reason}
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.einvoice_documents; v_action text := app.txt(p, 'action', true);
begin
  perform app.need(p_business, 'tax.manage');
  select * into d from public.einvoice_documents where id = app.uid(p, 'id', true) and business_id = p_business for update;
  if not found then perform app.fail('Record not found.'); end if;
  if v_action = 'submitted' and d.validation_status = 'pending' then update public.einvoice_documents set validation_status = 'submitted', submission_reference = app.txt(p, 'submission_reference', true), document_uuid = app.txt(p, 'document_uuid') where id = d.id;
  elsif v_action = 'rejected' and d.validation_status in ('pending', 'submitted') then update public.einvoice_documents set validation_status = 'rejected', rejection_reason = app.txt(p, 'reason', true) where id = d.id;
  elsif v_action = 'cancelled' and d.validation_status in ('pending', 'submitted') then update public.einvoice_documents set validation_status = 'cancelled', cancellation_status = 'cancelled', cancelled_at = now(), rejection_reason = app.txt(p, 'reason', true) where id = d.id;
  elsif v_action = 'cancelled' and d.validation_status = 'valid' then update public.einvoice_documents set cancellation_status = 'requested', rejection_reason = app.txt(p, 'reason', true) where id = d.id;
  else perform app.fail('That is not possible for this record.'); end if;
end $$;

-- For the future MyInvois connection only (service role): the single way a document becomes "valid".
create or replace function public.einvoice_authority_update(p_id uuid, p_status text, p_uuid text, p_validated_at timestamptz, p_payload jsonb, p_reason text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_status not in ('submitted', 'valid', 'rejected', 'cancelled') then perform app.fail('Unknown status.'); end if;
  update public.einvoice_documents set validation_status = p_status, document_uuid = coalesce(p_uuid, document_uuid), validated_at = coalesce(p_validated_at, validated_at), confirmed_by_authority = true, response_payload = p_payload, rejection_reason = coalesce(p_reason, rejection_reason),
    cancellation_status = case when p_status = 'cancelled' then 'cancelled' else cancellation_status end, cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end where id = p_id;
end $$;

-- ------------------------------------------------------------------ settings
create or replace function public.save_business(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage');
  update public.businesses set legal_name = app.txt(p, 'legal_name', true), trade_name = app.txt(p, 'trade_name'), registration_number = app.txt(p, 'registration_number'), tin = upper(app.txt(p, 'tin')), sst_number = app.txt(p, 'sst_number'), msic_code = app.txt(p, 'msic_code'),
    address = app.txt(p, 'address'), city = app.txt(p, 'city'), postcode = app.txt(p, 'postcode'), state = app.txt(p, 'state'), phone = app.txt(p, 'phone'), email = lower(app.txt(p, 'email')), logo_path = case when p ? 'logo_path' then app.txt(p, 'logo_path') else logo_path end where id = p_business;
end $$;
create or replace function public.save_settings(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k text; v text;
begin
  perform app.need(p_business, 'settings.manage');
  if app.bool(p, 'sst_registered') and (select sst_number from public.businesses where id = p_business) is null then perform app.fail('Enter the SST registration number in the business details first.'); end if;
  update public.business_settings s set
    coaching_recognition = coalesce(app.txt(p, 'coaching_recognition'), s.coaching_recognition), costing_method = coalesce(app.txt(p, 'costing_method'), s.costing_method),
    capitalise_refurbishment = app.bool(p, 'capitalise_refurbishment', s.capitalise_refurbishment), expense_approval_required = app.bool(p, 'expense_approval_required', s.expense_approval_required), sst_registered = app.bool(p, 'sst_registered', s.sst_registered),
    invoice_terms = coalesce(app.txt(p, 'invoice_terms'), s.invoice_terms), invoice_footer = coalesce(app.txt(p, 'invoice_footer'), s.invoice_footer), payment_instructions = case when p ? 'payment_instructions' then coalesce(app.txt(p, 'payment_instructions'), '') else s.payment_instructions end,
    invoice_due_days = coalesce(app.txt(p, 'invoice_due_days')::smallint, s.invoice_due_days), document_accent = coalesce(app.txt(p, 'document_accent'), s.document_accent), bank_match_days = coalesce(app.txt(p, 'bank_match_days')::smallint, s.bank_match_days), retention_years = coalesce(app.txt(p, 'retention_years')::smallint, s.retention_years)
    where business_id = p_business;
  if p ? 'financial_year_start' then update public.businesses set financial_year_start = app.txt(p, 'financial_year_start')::smallint where id = p_business; end if;
  for k, v in select * from jsonb_each_text(coalesce(p -> 'prefixes', '{}')) loop update public.document_prefixes set prefix = upper(btrim(v)) where business_id = p_business and doc_type = k; end loop;
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then perform app.fail('Check the settings and try again.');
  when unique_violation then perform app.fail('Each document type needs its own prefix.');
end $$;
create or replace function public.save_list_item(p_business uuid, p jsonb) returns uuid -- payment methods, expense categories, activity names
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_what text := app.txt(p, 'what', true); v_name text := app.txt(p, 'name', true); v_on boolean := app.bool(p, 'is_active', true);
begin
  perform app.need(p_business, 'settings.manage');
  if v_what = 'payment_method' then
    if v_id is null then insert into public.payment_methods (business_id, code, name) values (p_business, left(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), 30), v_name) returning id into v_id;
    else update public.payment_methods set name = v_name, is_active = v_on where id = v_id and business_id = p_business; end if;
  elsif v_what = 'expense_category' then
    if not exists (select 1 from public.accounts where id = app.uid(p, 'account_id', true) and business_id = p_business and account_type in ('expense', 'cogs') and not is_control) then perform app.fail('Choose an expense account.'); end if;
    if v_id is null then insert into public.expense_categories (business_id, group_name, name, account_id) values (p_business, app.txt(p, 'group_name', true), v_name, app.uid(p, 'account_id')) returning id into v_id; end if;
    update public.expense_categories set name = v_name, group_name = app.txt(p, 'group_name', true), account_id = app.uid(p, 'account_id'), tax_treatment = coalesce(app.txt(p, 'tax_treatment'), tax_treatment), is_active = v_on where id = v_id and business_id = p_business;
  elsif v_what = 'activity' then update public.business_activities set name = v_name, description = coalesce(app.txt(p, 'description'), '') where id = v_id and business_id = p_business;
  else perform app.fail('Unknown list.'); end if;
  return v_id;
exception when unique_violation then perform app.fail('That name already exists.'); when check_violation then perform app.fail('Check the details and try again.');
end $$;

-- ------------------------------------------------------------------ files
create or replace function public.register_document(p_business uuid, p jsonb) returns uuid -- {document_type, file_path, file_name, mime_type, size_bytes, reference_type, reference_id}
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_type text := app.txt(p, 'document_type', true); v_path text := app.txt(p, 'file_path', true); v_id uuid;
begin
  perform app.need(p_business, variadic case v_type when 'receipt' then array['expenses.create'] when 'supplier_invoice' then array['purchases.create'] when 'product_photo' then array['inventory.manage'] when 'item_photo' then array['inventory.manage']
    when 'logo' then array['settings.manage'] when 'asset' then array['tax.manage'] when 'statement' then array['banking.manage'] else array['tax.manage', 'settings.manage'] end);
  if v_path not like p_business || '/' || v_type || '/%' or v_path like '%..%' then perform app.fail('Invalid file.'); end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'business-files' and o.name = v_path) then perform app.fail('The file did not finish uploading. Try again.'); end if;
  insert into public.documents (business_id, document_type, file_path, file_name, mime_type, size_bytes, reference_type, reference_id, uploaded_by, retain_until)
    values (p_business, v_type, v_path, coalesce(app.txt(p, 'file_name'), ''), coalesce(app.txt(p, 'mime_type'), ''), app.txt(p, 'size_bytes')::bigint, app.txt(p, 'reference_type'), app.uid(p, 'reference_id'), auth.uid(),
      -- counted from the end of the calendar year, to stay on the safe side of the retention rule
      (date_trunc('year', app.today()) + interval '1 year' - interval '1 day')::date + ((select retention_years from public.business_settings where business_id = p_business) || ' years')::interval) returning id into v_id;
  return v_id;
end $$;

-- ------------------------------------------------------------------ first-time set-up (service role only, once)
create or replace function public.create_business(p_owner uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare b uuid; x record;
begin
  perform pg_advisory_xact_lock(hashtext('create_business'));
  if exists (select 1 from public.businesses) then perform app.fail('The business is already set up. Ask the owner for an invitation.'); end if;
  if not exists (select 1 from public.profiles where id = p_owner) then perform app.fail('Create the owner''s login first.'); end if;
  insert into public.businesses (legal_name, trade_name, registration_number, phone, email) values (app.txt(p, 'legal_name', true), app.txt(p, 'trade_name'), app.txt(p, 'registration_number'), app.txt(p, 'phone'), lower(app.txt(p, 'email'))) returning id into b;
  insert into public.business_settings (business_id) values (b);
  insert into public.business_members (business_id, user_id, role) values (b, p_owner, 'owner');
  insert into public.business_activities (business_id, code, name, description, is_shared, sort) values
    (b, 'COACH', 'Golf Coaching', 'Private, group and on-course coaching, packages and programmes', false, 1),
    (b, 'NEW', 'New Golf Equipment', 'New clubs, balls, bags, apparel and training equipment', false, 2),
    (b, 'PRE', 'Preloved Golf Equipment', 'Second-hand and refurbished clubs, bags and accessories', false, 3),
    (b, 'GEN', 'Shared Overheads', 'Costs that serve the whole business, such as phone and bank fees', true, 9);
  insert into public.document_prefixes (business_id, doc_type, prefix) values (b,'journal','JV'),(b,'invoice','INV'),(b,'debit_note','DN'),(b,'credit_note','CN'),(b,'receipt','RCP'),(b,'payment','PAY'),(b,'refund','REF'),(b,'quotation','QUO'),(b,'sale','SO'),
    (b,'purchase','PO'),(b,'purchase_return','PR'),(b,'expense','EXP'),(b,'stock_count','SC'),(b,'asset','FA'),(b,'sku','SKU');
  insert into public.accounts (business_id, account_code, account_name, account_type, normal_balance, report_group, cash_flow_group, system_key, is_control, description) values
    (b,'1000','Cash on hand','asset','debit','current_asset','operating','cash',false,'Notes and coins'),
    (b,'1100','Accounts receivable','asset','debit','current_asset','operating','ar',true,'What customers owe'),
    (b,'1150','Supplier deposits and credits','asset','debit','current_asset','operating','supplier_prepay',true,'Paid to suppliers in advance'),
    (b,'1200','Prepaid expenses','asset','debit','current_asset','operating',null,false,'Paid now for later months'),
    (b,'1300','Inventory - New','asset','debit','current_asset','operating','inventory_new',true,'Cost of new stock on hand'),
    (b,'1310','Inventory - Preloved','asset','debit','current_asset','operating','inventory_preloved',true,'Cost of used and refurbished stock on hand'),
    (b,'1500','Equipment','asset','debit','non_current_asset','investing','equipment',true,'Coaching and office equipment kept for use'),
    (b,'1510','Other fixed assets','asset','debit','non_current_asset','investing','fixed_assets',true,'Vehicles, furniture and similar'),
    (b,'1590','Accumulated depreciation','asset','credit','non_current_asset','investing','accum_dep',true,'Value used up so far'),
    (b,'2000','Accounts payable','liability','credit','current_liability','operating','ap',true,'What we owe suppliers'),
    (b,'2100','Customer deposits','liability','credit','current_liability','operating','customer_deposits',true,'Customer money not yet used'),
    (b,'2110','Unearned coaching revenue','liability','credit','current_liability','operating','unearned_coaching',true,'Lessons sold but not yet given'),
    (b,'2200','SST payable','liability','credit','current_liability','operating','sst_payable',true,'Sales and service tax to pay to Customs'),
    (b,'2210','Tax payable','liability','credit','current_liability','operating',null,false,'Other tax owed'),
    (b,'2900','Other liabilities','liability','credit','current_liability','operating',null,false,'Anything else we owe'),
    (b,'3000','Owner capital','equity','credit','equity','financing','owner_capital',false,'Money the owner put in'),
    (b,'3100','Owner drawings','equity','debit','equity','financing','owner_drawings',false,'Money the owner took out'),
    (b,'3200','Retained earnings','equity','credit','equity','financing','retained_earnings',false,'Profit of earlier years, if brought forward by journal'),
    (b,'3900','Opening balance equity','equity','credit','equity','financing','opening_equity',false,'Balances when the portal was started'),
    (b,'4000','Coaching revenue','revenue','credit','revenue','operating','rev_coaching',false,'Lessons given'),
    (b,'4100','New equipment revenue','revenue','credit','revenue','operating','rev_new',false,'Sales of new products'),
    (b,'4200','Preloved equipment revenue','revenue','credit','revenue','operating','rev_preloved',false,'Sales of used products'),
    (b,'4900','Other income','revenue','credit','other_income','operating','other_income',false,'Interest and other income'),
    (b,'4910','Gain or loss on asset disposal','revenue','credit','other_income','investing','disposal',false,'Difference between price and book value of assets sold'),
    (b,'5000','New product COGS','cogs','debit','cogs','operating','cogs_new',false,'Cost of new products sold'),
    (b,'5100','Preloved product COGS','cogs','debit','cogs','operating','cogs_preloved',false,'Cost of used products sold'),
    (b,'5200','Direct refurbishment costs','cogs','debit','cogs','operating','refurb_direct',false,'Repairs not added to an item in stock'),
    (b,'5900','Stock adjustments and write-offs','cogs','debit','cogs','operating','stock_adjust',false,'Lost, damaged or found stock'),
    (b,'6000','Coaching expenses','expense','debit','operating_expense','operating',null,false,'Range, course and coaching tools'),
    (b,'6010','Academy commission','expense','debit','operating_expense','operating',null,false,'Share paid to an academy or range'),
    (b,'6100','Travel expenses','expense','debit','operating_expense','operating',null,false,'Travel for work'),
    (b,'6110','Petrol','expense','debit','operating_expense','operating',null,false,''),
    (b,'6120','Toll','expense','debit','operating_expense','operating',null,false,''),
    (b,'6130','Parking','expense','debit','operating_expense','operating',null,false,''),
    (b,'6140','Vehicle maintenance','expense','debit','operating_expense','operating',null,false,''),
    (b,'6200','Marketing','expense','debit','operating_expense','operating',null,false,'Marketing and advertising'),
    (b,'6300','Software subscriptions','expense','debit','operating_expense','operating',null,false,''),
    (b,'6310','Phone and internet','expense','debit','operating_expense','operating',null,false,''),
    (b,'6400','Repairs','expense','debit','operating_expense','operating',null,false,''),
    (b,'6500','Bank charges','expense','debit','operating_expense','operating','bank_charges',false,''),
    (b,'6600','Packaging and shipping','expense','debit','operating_expense','operating',null,false,''),
    (b,'6610','Marketplace fees','expense','debit','operating_expense','operating',null,false,''),
    (b,'6620','Supplier charges','expense','debit','operating_expense','operating',null,false,''),
    (b,'6700','Administrative expenses','expense','debit','operating_expense','operating',null,false,''),
    (b,'6800','Depreciation','expense','debit','operating_expense','operating','depreciation',false,'Yearly cost of equipment'),
    (b,'6900','Other operating expenses','expense','debit','operating_expense','operating',null,false,'');
  insert into public.bank_accounts (business_id, ledger_account_id, account_name, kind, opening_date) values (b, app.acc(b, 'cash'), 'Cash on hand', 'cash', app.today());
  insert into public.payment_methods (business_id, code, name, sort) values (b,'cash','Cash',1),(b,'duitnow_qr','DuitNow QR',2),(b,'bank_transfer','Bank transfer',3),(b,'card','Card',4),(b,'e_wallet','E-wallet',5);
  for x in select * from (values ('Coaching','Driving range','6000','COACH','deductible'),('Coaching','Golf course','6000','COACH','deductible'),('Coaching','Training equipment','6000','COACH','deductible'),('Coaching','Coaching tools','6000','COACH','deductible'),
      ('Coaching','Academy commission','6010','COACH','deductible'),('Coaching','Coaching travel','6100','COACH','deductible'),
      ('Trading','Product acquisition','6900',null,'deductible'),('Trading','Packaging','6600','NEW','deductible'),('Trading','Shipping','6600','NEW','deductible'),('Trading','Repairs','6400','PRE','deductible'),('Trading','Refurbishment','5200','PRE','deductible'),
      ('Trading','Marketplace fees','6610','PRE','deductible'),('Trading','Supplier charges','6620','NEW','deductible'),
      ('General','Petrol','6110','GEN','review'),('General','Toll','6120','GEN','review'),('General','Parking','6130','GEN','review'),('General','Vehicle maintenance','6140','GEN','review'),('General','Phone','6310','GEN','review'),('General','Internet','6310','GEN','review'),
      ('General','Software subscriptions','6300','GEN','deductible'),('General','Marketing','6200','GEN','deductible'),('General','Advertising','6200','GEN','deductible'),('General','Bank fees','6500','GEN','deductible'),('General','Administrative costs','6700','GEN','deductible'),('General','Other','6900','GEN','review')) v(g, n, code, act, tax) loop
    insert into public.expense_categories (business_id, group_name, name, account_id, default_activity_code, tax_treatment, use_purchases, sort) values (b, x.g, x.n, (select id from public.accounts where business_id = b and account_code = x.code), x.act, x.tax, x.n = 'Product acquisition',
      (select count(*) from public.expense_categories where business_id = b));
  end loop;
  insert into public.product_categories (business_id, name, sort) select b, n, o from unnest(array['Drivers','Fairway woods','Hybrids','Irons','Wedges','Putters','Golf clubs','Golf balls','Golf bags','Golf shoes','Gloves','Apparel','Training aids','Accessories','Other']) with ordinality u(n, o);
  insert into public.inventory_locations (business_id, location_name, is_default) values (b, 'Main store', true);
  insert into public.customers (business_id, name, is_walk_in) values (b, 'Walk-in customer', true);
  insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, duration_minutes, validity_days, sort) values
    (b,'Single lesson','private',1,250,60,null,1),(b,'5 lessons','private',5,1225,60,180,2),(b,'10 lessons','private',10,2200,60,365,3),(b,'9-hole coaching','on_course_9',1,500,150,null,4),(b,'18-hole coaching','on_course_18',1,900,300,null,5);
  insert into public.coaches (business_id, profile_id, display_name) select b, id, case when full_name = '' then 'Coach' else full_name end from public.profiles where id = p_owner;
  return b;
end $$;

-- >>> 20261224000800_reports.sql
-- Reports. Every figure is added up from posted journal lines. Reversed entries and their reversals are both included (they cancel out).

create or replace function app.sums(p_business uuid, p_from date, p_to date, p_activity uuid default null) returns table (account_id uuid, dr numeric, cr numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.account_id, sum(l.debit), sum(l.credit) from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id
  where e.business_id = p_business and e.status in ('posted', 'reversed') and (p_from is null or e.transaction_date >= p_from) and e.transaction_date <= p_to and (p_activity is null or l.business_activity_id = p_activity)
  group by l.account_id
$$;

create or replace function app.pl_totals(p_business uuid, p_from date, p_to date, p_activity uuid default null) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with g as (select a.report_group grp, sum(case when a.report_group in ('cogs', 'operating_expense') then s.dr - s.cr else s.cr - s.dr end) v
    from app.sums(p_business, p_from, p_to, p_activity) s join public.accounts a on a.id = s.account_id where a.report_group in ('revenue', 'other_income', 'cogs', 'operating_expense') group by 1),
  t as (select coalesce(sum(v) filter (where grp = 'revenue'), 0) rev, coalesce(sum(v) filter (where grp = 'cogs'), 0) cogs, coalesce(sum(v) filter (where grp = 'other_income'), 0) oth, coalesce(sum(v) filter (where grp = 'operating_expense'), 0) opex from g)
  select jsonb_build_object('revenue', rev, 'cogs', cogs, 'gross_profit', rev - cogs, 'other_income', oth, 'expenses', opex, 'net_profit', rev - cogs + oth - opex,
    'gross_margin', case when rev > 0 then round((rev - cogs) / rev * 100, 1) end, 'net_margin', case when rev > 0 then round((rev - cogs + oth - opex) / rev * 100, 1) end) from t
$$;

create or replace function public.report_profit_loss(p_business uuid, p_from date, p_to date, p_activity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view');
  return jsonb_build_object('totals', app.pl_totals(p_business, p_from, p_to, p_activity), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('group', a.report_group, 'account_id', a.id, 'code', a.account_code, 'name', a.account_name, 'amount', case when a.report_group in ('cogs', 'operating_expense') then s.dr - s.cr else s.cr - s.dr end) order by a.account_code), '[]')
    from app.sums(p_business, p_from, p_to, p_activity) s join public.accounts a on a.id = s.account_id where a.report_group in ('revenue', 'other_income', 'cogs', 'operating_expense') and s.dr <> s.cr));
end $$;

create or replace function public.report_activities(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view');
  return jsonb_build_object('total', app.pl_totals(p_business, p_from, p_to), 'rows', (select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'is_shared', b.is_shared) || app.pl_totals(p_business, p_from, p_to, b.id) order by b.sort) from public.business_activities b where b.business_id = p_business));
end $$;

create or replace function public.report_trial_balance(p_business uuid, p_as_of date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view', 'accounting.view');
  return (select jsonb_build_object('debit', coalesce(sum(greatest(dr - cr, 0)), 0), 'credit', coalesce(sum(greatest(cr - dr, 0)), 0), 'rows', coalesce(jsonb_agg(jsonb_build_object('account_id', a.id, 'code', a.account_code, 'name', a.account_name, 'debit', greatest(dr - cr, 0), 'credit', greatest(cr - dr, 0)) order by a.account_code) filter (where dr <> cr), '[]'))
    from app.sums(p_business, null, p_as_of) s join public.accounts a on a.id = s.account_id);
end $$;

create or replace function app.fy_start(p_business uuid, p_date date) returns date language sql stable security definer set search_path = public, pg_temp as $$
  select case when make_date(extract(year from p_date)::integer, financial_year_start, 1) <= p_date then make_date(extract(year from p_date)::integer, financial_year_start, 1) else make_date(extract(year from p_date)::integer - 1, financial_year_start, 1) end from public.businesses where id = p_business
$$;

-- Profit is not moved by a year-end journal: earlier years and the current year are worked out from the ledger each time.
create or replace function public.report_balance_sheet(p_business uuid, p_as_of date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_fy date := app.fy_start(p_business, p_as_of); v_cur numeric; v_prev numeric; r jsonb; ta numeric; tl numeric; te numeric;
begin
  perform app.need(p_business, 'reports.view');
  v_cur := (app.pl_totals(p_business, v_fy, p_as_of) ->> 'net_profit')::numeric; v_prev := (app.pl_totals(p_business, null, v_fy - 1) ->> 'net_profit')::numeric;
  select coalesce(jsonb_agg(jsonb_build_object('group', a.report_group, 'account_id', a.id, 'code', a.account_code, 'name', a.account_name, 'amount', case when a.account_type = 'asset' then dr - cr else cr - dr end) order by a.account_code) filter (where dr <> cr), '[]'),
    coalesce(sum(dr - cr) filter (where a.account_type = 'asset'), 0), coalesce(sum(cr - dr) filter (where a.account_type = 'liability'), 0), coalesce(sum(cr - dr) filter (where a.account_type = 'equity'), 0) into r, ta, tl, te
    from app.sums(p_business, null, p_as_of) s join public.accounts a on a.id = s.account_id where a.account_type in ('asset', 'liability', 'equity');
  return jsonb_build_object('rows', r, 'prior_earnings', v_prev, 'current_earnings', v_cur, 'fy_start', v_fy, 'assets', ta, 'liabilities', tl, 'equity', te + v_prev + v_cur, 'difference', ta - tl - te - v_prev - v_cur);
end $$;

-- Direct method: every entry that touches cash is split over the other accounts in it. The three groups always add up to the change in cash.
create or replace function public.report_cash_flow(p_business uuid, p_from date, p_to date, p_activity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_open numeric; v_rows jsonb; v_o numeric; v_i numeric; v_f numeric;
begin
  perform app.need(p_business, 'reports.view');
  select coalesce(sum(s.dr - s.cr), 0) into v_open from app.sums(p_business, null, p_from - 1, p_activity) s join public.bank_accounts b on b.ledger_account_id = s.account_id;
  with ent as (select distinct e.id from public.journal_entries e join public.journal_entry_lines l on l.journal_entry_id = e.id join public.bank_accounts b on b.ledger_account_id = l.account_id
      where e.business_id = p_business and e.status in ('posted', 'reversed') and e.transaction_date between p_from and p_to),
  x as (select a.cash_flow_group g, a.account_code c, a.account_name n, sum(l.credit - l.debit) v from ent join public.journal_entry_lines l on l.journal_entry_id = ent.id join public.accounts a on a.id = l.account_id
      where not exists (select 1 from public.bank_accounts b where b.ledger_account_id = a.id) and (p_activity is null or l.business_activity_id = p_activity) group by 1, 2, 3 having sum(l.credit - l.debit) <> 0)
  select coalesce(jsonb_agg(jsonb_build_object('group', g, 'code', c, 'name', case c when '1100' then 'Received from customers' when '2100' then 'Customer deposits, net' when '2000' then 'Paid to suppliers' when '1150' then 'Supplier deposits, net' else n end, 'amount', v) order by c), '[]'),
    coalesce(sum(v) filter (where g = 'operating'), 0), coalesce(sum(v) filter (where g = 'investing'), 0), coalesce(sum(v) filter (where g = 'financing'), 0) into v_rows, v_o, v_i, v_f from x;
  return jsonb_build_object('opening', v_open, 'operating', v_o, 'investing', v_i, 'financing', v_f, 'net', v_o + v_i + v_f, 'closing', v_open + v_o + v_i + v_f, 'rows', v_rows);
end $$;

create or replace function public.report_ledger(p_business uuid, p_account uuid, p_from date, p_to date, p_activity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.accounts; v_open numeric; v_sign integer;
begin
  perform app.need(p_business, 'reports.view', 'accounting.view');
  select * into a from public.accounts where id = p_account and business_id = p_business; if not found then perform app.fail('Choose an account.'); end if;
  v_sign := case a.normal_balance when 'debit' then 1 else -1 end;
  select coalesce(sum(dr - cr), 0) * v_sign into v_open from app.sums(p_business, null, p_from - 1, p_activity) s where s.account_id = a.id;
  return jsonb_build_object('account', jsonb_build_object('code', a.account_code, 'name', a.account_name, 'normal_balance', a.normal_balance), 'opening', v_open, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('journal_id', id, 'date', transaction_date, 'number', journal_number, 'description', description, 'activity', code, 'debit', debit, 'credit', credit, 'balance', v_open + run) order by transaction_date, created_at, line_no), '[]') from (
      select e.id, e.transaction_date, e.created_at, e.journal_number, coalesce(nullif(l.description, ''), e.description) || case when e.reversal_of is not null then ' (reversal)' else '' end description, l.line_no, l.debit, l.credit, b.code, sum((l.debit - l.credit) * v_sign) over (order by e.transaction_date, e.created_at, l.line_no) run
      from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id join public.business_activities b on b.id = l.business_activity_id
      where l.account_id = a.id and e.status in ('posted', 'reversed') and e.transaction_date between p_from and p_to and (p_activity is null or l.business_activity_id = p_activity)) q));
end $$;

create or replace function app.ageing(p_rows jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('total', coalesce(sum((x ->> 'balance')::numeric), 0), 'not_due', coalesce(sum((x ->> 'balance')::numeric) filter (where (x ->> 'days')::integer <= 0), 0), 'd30', coalesce(sum((x ->> 'balance')::numeric) filter (where (x ->> 'days')::integer between 1 and 30), 0),
    'd60', coalesce(sum((x ->> 'balance')::numeric) filter (where (x ->> 'days')::integer between 31 and 60), 0), 'd90', coalesce(sum((x ->> 'balance')::numeric) filter (where (x ->> 'days')::integer between 61 and 90), 0), 'over90', coalesce(sum((x ->> 'balance')::numeric) filter (where (x ->> 'days')::integer > 90), 0), 'rows', p_rows)
  from jsonb_array_elements(p_rows) x
$$;
create or replace function public.report_ageing(p_business uuid, p_side text, p_activity uuid default null) returns jsonb -- receivable | payable, as at today
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view');
  if p_side = 'receivable' then
    return app.ageing((select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'type', 'invoice', 'party', c.name, 'number', i.invoice_number, 'date', i.issue_date, 'due', i.due_date, 'balance', i.balance, 'days', app.today() - i.due_date) order by i.due_date), '[]') from public.invoices i join public.customers c on c.id = i.customer_id
      where i.business_id = p_business and i.balance > 0 and (p_activity is null or i.activity_id = p_activity)));
  end if;
  return app.ageing((select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'type', d.t, 'party', s.name, 'number', d.no, 'date', d.dt, 'due', d.due, 'balance', d.bal, 'days', app.today() - d.due) order by d.due), '[]') from (
      select id, 'purchase' t, supplier_id, activity_id, purchase_number no, purchase_date dt, due_date due, balance bal from public.purchases where business_id = p_business and balance > 0
      union all select id, 'expense', supplier_id, activity_id, expense_number, expense_date, coalesce(due_date, expense_date), balance from public.expenses where business_id = p_business and balance > 0) d left join public.suppliers s on s.id = d.supplier_id where p_activity is null or d.activity_id = p_activity));
end $$;

create or replace function public.report_inventory(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view', 'inventory.view');
  return (with r as (select p.id, p.sku, p.product_name, p.brand, p.model, p.classification, c.name category, p.minimum_stock, p.selling_price, p.track_individually, p.is_active, coalesce(sum(i.quantity), 0) q, coalesce(sum(i.total_cost), 0) v, min(i.acquired_at) filter (where i.quantity > 0) oldest
      from public.products p join public.product_categories c on c.id = p.category_id left join public.inventory_items i on i.product_id = p.id where p.business_id = p_business group by p.id, c.name)
    select jsonb_build_object('quantity', coalesce(sum(q), 0), 'value', coalesce(sum(v), 0), 'new_quantity', coalesce(sum(q) filter (where classification = 'new'), 0), 'new_value', coalesce(sum(v) filter (where classification = 'new'), 0), 'preloved_quantity', coalesce(sum(q) filter (where classification <> 'new'), 0), 'preloved_value', coalesce(sum(v) filter (where classification <> 'new'), 0),
      'low_stock', count(*) filter (where is_active and minimum_stock > 0 and q <= minimum_stock), 'unsold_90_value', coalesce(sum(v) filter (where oldest < app.today() - 90), 0),
      'rows', coalesce(jsonb_agg(jsonb_build_object('id', id, 'sku', sku, 'name', product_name, 'brand', brand, 'model', model, 'classification', classification, 'category', category, 'quantity', q, 'value', v, 'unit_cost', case when q > 0 then round(v / q, 2) end, 'selling_price', selling_price, 'minimum_stock', minimum_stock, 'low', is_active and minimum_stock > 0 and q <= minimum_stock, 'oldest', oldest, 'tracked', track_individually, 'is_active', is_active) order by product_name), '[]')) from r);
end $$;

create or replace function public.report_equity(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_open numeric; v_cap numeric; v_draw numeric; v_other numeric; v_profit numeric;
begin
  perform app.need(p_business, 'reports.view');
  select coalesce(sum(s.cr - s.dr), 0) + (app.pl_totals(p_business, null, p_from - 1) ->> 'net_profit')::numeric into v_open from app.sums(p_business, null, p_from - 1) s join public.accounts a on a.id = s.account_id where a.account_type = 'equity';
  select coalesce(sum(s.cr - s.dr) filter (where a.system_key = 'owner_capital'), 0), coalesce(sum(s.dr - s.cr) filter (where a.system_key = 'owner_drawings'), 0), coalesce(sum(s.cr - s.dr) filter (where a.system_key is null or a.system_key not in ('owner_capital', 'owner_drawings')), 0) into v_cap, v_draw, v_other
    from app.sums(p_business, p_from, p_to) s join public.accounts a on a.id = s.account_id where a.account_type = 'equity';
  v_profit := (app.pl_totals(p_business, p_from, p_to) ->> 'net_profit')::numeric;
  return jsonb_build_object('opening', v_open, 'capital', v_cap, 'profit', v_profit, 'drawings', v_draw, 'other', v_other, 'closing', v_open + v_cap + v_profit - v_draw + v_other);
end $$;

-- by: coach | student | location | lesson_type | month. Earned value of lessons given, plus what is still unpaid.
create or replace function public.report_coaching(p_business uuid, p_from date, p_to date, p_by text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid;
begin
  perform app.need(p_business, 'coaching.view');
  if not app.can(p_business, 'coaching.view_all') then v_me := coalesce(app.my_coach_id(p_business), gen_random_uuid()); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'lessons', n, 'revenue', v) order by case when p_by = 'month' then label end, v desc), '[]') from (
    select case p_by when 'coach' then c.display_name when 'student' then cu.name when 'location' then coalesce(nullif(s.location, ''), 'No location') when 'lesson_type' then s.lesson_type else to_char(s.lesson_date at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM') end label, count(*) n, sum(s.recognised_amount) v
    from public.coaching_sessions s join public.coaches c on c.id = s.coach_id join public.students st on st.id = s.student_id join public.customers cu on cu.id = st.customer_id
    where s.business_id = p_business and s.completed_at is not null and (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to and (v_me is null or s.coach_id = v_me) group by 1) q);
end $$;

create or replace function public.report_tax(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'tax.view');
  return jsonb_build_object(
    'profit_loss', app.pl_totals(p_business, p_from, p_to),
    'sst', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'description', description, 'rate', rate, 'taxable', net, 'tax', tax) order by code, rate), '[]') from (
      select coalesce(t.code, '-') code, coalesce(t.description, 'No tax code') description, x.tax_rate rate, sum(x.n) net, sum(x.t) tax from (
        select it.tax_code_id, it.tax_rate, it.net n, it.tax_amount t from public.invoice_items it join public.invoices i on i.id = it.invoice_id where i.business_id = p_business and i.status <> 'void' and i.issue_date between p_from and p_to
        union all select it.tax_code_id, it.tax_rate, -ci.net, -ci.tax_amount from public.credit_note_items ci join public.credit_notes c on c.id = ci.credit_note_id join public.invoice_items it on it.id = ci.invoice_item_id where c.business_id = p_business and c.issue_date between p_from and p_to) x left join public.tax_codes t on t.id = x.tax_code_id group by 1, 2, 3) q),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('category', c.name, 'group', c.group_name, 'treatment', c.tax_treatment, 'amount', q.v, 'count', q.n, 'without_receipt', q.nr) order by c.sort), '[]') from (select category_id, sum(amount) v, count(*) n, count(*) filter (where receipt_url is null) nr from public.expenses where business_id = p_business and approval_status = 'approved' and not capitalised and expense_date between p_from and p_to group by 1) q join public.expense_categories c on c.id = q.category_id),
    'assets', (select coalesce(jsonb_agg(to_jsonb(f) - 'business_id' order by f.acquired_on), '[]') from public.fixed_assets f where f.business_id = p_business and f.status <> 'void' and f.acquired_on <= p_to));
end $$;

create or replace function public.report_statement(p_business uuid, p_side text, p_party uuid, p_from date, p_to date) returns jsonb -- customer | supplier
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_open numeric; v_rows jsonb;
begin
  perform app.need(p_business, case p_side when 'customer' then 'customers.view' else 'suppliers.view' end);
  with m as (
    select issue_date d, created_at c, invoice_number no, case kind when 'debit_note' then 'Debit note' else 'Invoice' end what, total up, 0::numeric down from public.invoices where p_side = 'customer' and customer_id = p_party and business_id = p_business and status <> 'void'
    union all select issue_date, created_at, credit_note_number, 'Credit note', 0, total from public.credit_notes where p_side = 'customer' and customer_id = p_party and business_id = p_business
    union all select payment_date, created_at, payment_number, case kind when 'customer_receipt' then 'Payment received' when 'customer_refund' then 'Refund paid' when 'supplier_refund' then 'Refund received' else 'Payment made' end, case when kind in ('customer_refund', 'supplier_refund') then amount else 0 end, case when kind in ('customer_refund', 'supplier_refund') then 0 else amount end
      from public.payments where business_id = p_business and status = 'posted' and ((p_side = 'customer' and customer_id = p_party) or (p_side = 'supplier' and supplier_id = p_party))
    union all select r.receipt_date, r.created_at, u.purchase_number, 'Goods received', r.total, 0 from public.purchase_receipts r join public.purchases u on u.id = r.purchase_id where p_side = 'supplier' and u.supplier_id = p_party and u.business_id = p_business
    union all select return_date, created_at, return_number, 'Goods returned', 0, total from public.purchase_returns where p_side = 'supplier' and supplier_id = p_party and business_id = p_business
    union all select expense_date, created_at, expense_number, 'Expense', amount, case when paid_by_owner then amount else 0 end from public.expenses where p_side = 'supplier' and supplier_id = p_party and business_id = p_business and approval_status = 'approved'),
  o as (select coalesce(sum(up - down), 0) v from m where d < p_from)
  select o.v, (select coalesce(jsonb_agg(jsonb_build_object('date', d, 'number', no, 'what', what, 'charge', up, 'payment', down, 'balance', o.v + run) order by d, c), '[]') from (select m.*, sum(up - down) over (order by d, c, no) run from m where d between p_from and p_to) q) into v_open, v_rows from o;
  return jsonb_build_object('opening', v_open, 'rows', v_rows, 'closing', coalesce((v_rows -> -1 ->> 'balance')::numeric, v_open));
end $$;

-- Proves that every sub-ledger agrees with the general ledger. All differences must be zero.
create or replace function app.books_check(p_business uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with bal as (select a.system_key k, sum(s.dr - s.cr) v from app.sums(p_business, null, date '9999-12-31') s join public.accounts a on a.id = s.account_id where a.system_key is not null group by 1),
  c(sort, name, ledger, detail) as (values
    (1, 'Debits equal credits', (select coalesce(sum(dr), 0) from app.sums(p_business, null, date '9999-12-31')), (select coalesce(sum(cr), 0) from app.sums(p_business, null, date '9999-12-31'))),
    (2, 'Customer invoices', coalesce((select v from bal where k = 'ar'), 0), (select coalesce(sum(balance), 0) from public.invoices where business_id = p_business)),
    (3, 'Supplier bills', -coalesce((select v from bal where k = 'ap'), 0), (select coalesce(sum(balance), 0) from public.purchases where business_id = p_business) + (select coalesce(sum(balance), 0) from public.expenses where business_id = p_business)),
    (4, 'New stock value', coalesce((select v from bal where k = 'inventory_new'), 0), (select coalesce(sum(i.total_cost), 0) from public.inventory_items i join public.products p on p.id = i.product_id where i.business_id = p_business and p.classification = 'new')),
    (5, 'Preloved stock value', coalesce((select v from bal where k = 'inventory_preloved'), 0), (select coalesce(sum(i.total_cost), 0) from public.inventory_items i join public.products p on p.id = i.product_id where i.business_id = p_business and p.classification <> 'new')),
    (6, 'Customer deposits and credits', -coalesce((select v from bal where k = 'customer_deposits'), 0), (select coalesce(sum(unallocated_amount), 0) from public.payments where business_id = p_business and kind = 'customer_receipt') + (select coalesce(sum(unallocated_amount), 0) from public.credit_notes where business_id = p_business)),
    (7, 'Supplier deposits and credits', coalesce((select v from bal where k = 'supplier_prepay'), 0), (select coalesce(sum(unallocated_amount), 0) from public.payments where business_id = p_business and kind = 'supplier_payment') + (select coalesce(sum(unallocated_amount), 0) from public.purchase_returns where business_id = p_business)),
    (8, 'Lessons still to be given', -coalesce((select v from bal where k = 'unearned_coaching'), 0), (select coalesce(sum(net_amount - recognised_amount - released_amount), 0) from public.coaching_enrolments where business_id = p_business)),
    (9, 'Accumulated depreciation', -coalesce((select v from bal where k = 'accum_dep'), 0), (select coalesce(sum(accumulated_depreciation), 0) from public.fixed_assets where business_id = p_business and status = 'in_use')),
    (10, 'Stock movements equal stock on hand (quantity)', (select coalesce(sum(quantity), 0) from public.inventory_movements where business_id = p_business), (select coalesce(sum(quantity), 0) from public.inventory_items where business_id = p_business)),
    (11, 'Stock movements equal stock on hand (value)', (select coalesce(sum(total_cost), 0) from public.inventory_movements where business_id = p_business), (select coalesce(sum(total_cost), 0) from public.inventory_items where business_id = p_business)),
    (12, 'Payments equal their use', (select coalesce(sum(amount - unallocated_amount), 0) from public.payments where business_id = p_business and status = 'posted' and kind in ('customer_receipt', 'supplier_payment', 'expense_payment')), (select coalesce(sum(allocated_amount), 0) from public.payment_allocations where business_id = p_business and payment_id is not null and voided_at is null)))
  select jsonb_build_object('ok', bool_and(ledger = detail), 'checks', jsonb_agg(jsonb_build_object('name', name, 'ledger', ledger, 'detail', detail, 'difference', ledger - detail) order by sort)) from c
$$;
create or replace function public.report_books_check(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$ begin perform app.need(p_business, 'accounting.view', 'reports.view'); return app.books_check(p_business); end $$;

-- ------------------------------------------------------------------ dashboard
create or replace function public.dashboard(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb := '{}'; t date := app.today(); v_fy date := app.fy_start(p_business, app.today()); v_me uuid; m date;
begin
  perform app.need(p_business, 'dashboard.view');
  if app.can(p_business, 'finance.view') then
    m := (date_trunc('month', p_to) - interval '11 months')::date;
    r := r || jsonb_build_object('finance', jsonb_build_object(
      'today', app.pl_totals(p_business, t, t), 'month', app.pl_totals(p_business, date_trunc('month', t)::date, t), 'year', app.pl_totals(p_business, v_fy, t), 'fy_start', v_fy, 'period', app.pl_totals(p_business, p_from, p_to),
      'previous', app.pl_totals(p_business, p_from - (p_to - p_from + 1), p_from - 1),
      'activities', (select jsonb_agg(jsonb_build_object('code', b.code, 'name', b.name, 'is_shared', b.is_shared) || app.pl_totals(p_business, p_from, p_to, b.id) order by b.sort) from public.business_activities b where b.business_id = p_business),
      'cash', (select jsonb_build_object('bank', coalesce(sum(v) filter (where kind <> 'cash'), 0), 'cash', coalesce(sum(v) filter (where kind = 'cash'), 0)) from (select b.kind, coalesce((select sum(s.dr - s.cr) from app.sums(p_business, null, t) s where s.account_id = b.ledger_account_id), 0) v from public.bank_accounts b where b.business_id = p_business) q),
      'receivable', (select jsonb_build_object('total', coalesce(sum(balance), 0), 'count', count(*), 'overdue', coalesce(sum(balance) filter (where due_date < t), 0), 'overdue_count', count(*) filter (where due_date < t)) from public.invoices where business_id = p_business and balance > 0),
      'payable', (select coalesce(sum(balance), 0) from public.purchases where business_id = p_business) + (select coalesce(sum(balance), 0) from public.expenses where business_id = p_business),
      'unearned', (select coalesce(sum(net_amount - recognised_amount - released_amount), 0) from public.coaching_enrolments where business_id = p_business),
      'monthly', (select jsonb_agg(jsonb_build_object('month', to_char(g, 'YYYY-MM'), 'revenue', coalesce(x.rev, 0), 'cogs', coalesce(x.cogs, 0), 'expenses', coalesce(x.opex, 0), 'net_profit', coalesce(x.rev + x.oth - x.cogs - x.opex, 0), 'coaching', coalesce(x.coach, 0)) order by g)
        from generate_series(m, date_trunc('month', p_to), interval '1 month') g left join (
          select date_trunc('month', e.transaction_date) mo, coalesce(sum(l.credit - l.debit) filter (where a.report_group = 'revenue'), 0) rev, coalesce(sum(l.credit - l.debit) filter (where a.report_group = 'other_income'), 0) oth, coalesce(sum(l.debit - l.credit) filter (where a.report_group = 'cogs'), 0) cogs,
            coalesce(sum(l.debit - l.credit) filter (where a.report_group = 'operating_expense'), 0) opex, coalesce(sum(l.credit - l.debit) filter (where a.report_group = 'revenue' and b.code = 'COACH'), 0) coach
          from public.journal_entries e join public.journal_entry_lines l on l.journal_entry_id = e.id join public.accounts a on a.id = l.account_id join public.business_activities b on b.id = l.business_activity_id where e.business_id = p_business and e.status in ('posted', 'reversed') and e.transaction_date >= m and e.transaction_date <= p_to group by 1) x on x.mo = g),
      'expense_accounts', (select coalesce(jsonb_agg(jsonb_build_object('name', n, 'amount', v) order by v desc), '[]') from (select a.account_name n, s.dr - s.cr v from app.sums(p_business, p_from, p_to) s join public.accounts a on a.id = s.account_id where a.report_group = 'operating_expense' and s.dr > s.cr) q),
      'obligations', (select coalesce(jsonb_agg(to_jsonb(q) order by q.due), '[]') from (select * from (select u.id, 'purchase' type, u.purchase_number number, s.name party, u.due_date due, u.balance from public.purchases u join public.suppliers s on s.id = u.supplier_id where u.business_id = p_business and u.balance > 0
        union all select e.id, 'expense', e.expense_number, coalesce(s.name, e.description), coalesce(e.due_date, e.expense_date), e.balance from public.expenses e left join public.suppliers s on s.id = e.supplier_id where e.business_id = p_business and e.balance > 0) z order by due limit 6) q)));
  end if;
  if app.can(p_business, 'finance.view') or app.can(p_business, 'transactions.create') or app.can(p_business, 'accounting.view') then
    r := r || jsonb_build_object('recent', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (select e.id, e.journal_number number, e.transaction_date date, e.description, e.source_type, e.total, e.status, b.code activity from public.journal_entries e left join public.business_activities b on b.id = e.business_activity_id where e.business_id = p_business and e.status in ('posted', 'reversed') order by e.created_at desc limit 8) q));
  end if;
  if app.can(p_business, 'inventory.view') then
    r := r || jsonb_build_object('inventory', public.report_inventory(p_business) - 'rows', 'low_stock', (select coalesce(jsonb_agg(x), '[]') from (select x from jsonb_array_elements(public.report_inventory(p_business) -> 'rows') x where (x ->> 'low')::boolean limit 8) q));
  end if;
  if app.can(p_business, 'sales.view') then
    r := r || jsonb_build_object('top_products', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (select pr.product_name name, sum(si.quantity - si.returned_quantity) quantity, sum(ii.net - ii.credited_net) revenue, sum(ii.net - ii.credited_net - si.total_cost + si.returned_cost) profit
      from public.sale_items si join public.sales s on s.id = si.sale_id and s.status = 'invoiced' join public.products pr on pr.id = si.product_id join public.invoice_items ii on ii.id = si.invoice_item_id where s.business_id = p_business and s.sale_date between p_from and p_to group by pr.id having sum(ii.net - ii.credited_net) > 0 order by 3 desc limit 6) q));
  end if;
  if app.can(p_business, 'expenses.approve') then r := r || jsonb_build_object('pending_expenses', (select count(*) from public.expenses where business_id = p_business and approval_status = 'pending')); end if;
  if app.can(p_business, 'journals.approve') then r := r || jsonb_build_object('pending_journals', (select count(*) from public.journal_entries where business_id = p_business and status = 'pending')); end if;
  if app.can(p_business, 'coaching.view') then
    if not app.can(p_business, 'coaching.view_all') then v_me := coalesce(app.my_coach_id(p_business), gen_random_uuid()); end if;
    r := r || jsonb_build_object('lessons', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (select s.id, s.lesson_date, s.location, s.lesson_type, cu.name student, c.display_name coach from public.coaching_sessions s join public.students st on st.id = s.student_id join public.customers cu on cu.id = st.customer_id join public.coaches c on c.id = s.coach_id
      where s.business_id = p_business and s.status = 'scheduled' and s.lesson_date < (t + 8) and (v_me is null or s.coach_id = v_me) order by s.lesson_date limit 8) q));
  end if;
  return r;
end $$;

-- >>> 20261224000900_security.sql
-- Row Level Security, privileges and private storage. Nothing is readable or callable unless it is listed here.

-- Rows a coach may see
create or replace function app.my_students() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select s.id from public.students s join public.coaches c on c.business_id = s.business_id and c.profile_id = auth.uid() and c.status = 'active'
  where s.business_id in (select app.my_biz('coaching.view')) and (s.coach_id = c.id or exists (select 1 from public.coaching_sessions x where x.student_id = s.id and x.coach_id = c.id))
$$;
create or replace function app.my_student_customers() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select customer_id from public.students where id in (select app.my_students())
$$;

do $$
declare t record; v_check text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon, authenticated', t.tablename);
    execute format('grant select, insert, update, delete on public.%I to service_role', t.tablename);
  end loop;

  -- table -> any of these permissions
  for t in select * from (values
    ('business_settings', array['member']), ('business_activities', array['member']), ('payment_methods', array['member']), ('tax_codes', array['member']), ('tax_rules', array['member']), ('coaches', array['member']),
    ('document_prefixes', array['settings.manage']), ('user_invitations', array['users.manage']), ('audit_logs', array['audit.view']), ('compliance_rules', array['tax.view']),
    ('accounts', array['accounting.view', 'banking.view', 'expenses.view', 'reports.view']), ('fiscal_periods', array['accounting.view', 'periods.manage']), ('accounting_period_locks', array['accounting.view', 'periods.manage']),
    ('journal_entries', array['accounting.view', 'transactions.create']), ('journal_entry_lines', array['accounting.view', 'transactions.create']),
    ('suppliers', array['suppliers.view', 'purchases.view', 'expenses.create']), ('bank_accounts', array['banking.view']), ('bank_transactions', array['banking.view']), ('bank_imports', array['banking.view']), ('bank_matches', array['banking.view']), ('bank_reconciliations', array['banking.view']),
    ('coaching_packages', array['coaching.view']), ('coaching_locations', array['coaching.view']),
    ('products', array['inventory.view']), ('product_categories', array['inventory.view', 'tax.view']), ('inventory_locations', array['inventory.view']), ('inventory_items', array['inventory.view']), ('inventory_movements', array['inventory.view']), ('stock_counts', array['inventory.view']), ('stock_count_items', array['inventory.view']),
    ('sales', array['sales.view']), ('sale_items', array['sales.view']), ('purchases', array['purchases.view']), ('purchase_items', array['purchases.view']), ('purchase_receipts', array['purchases.view']), ('purchase_returns', array['purchases.view']),
    ('expense_categories', array['expenses.view', 'expenses.create']), ('fixed_assets', array['tax.view', 'accounting.view']), ('depreciation_runs', array['tax.view', 'accounting.view']),
    ('einvoice_documents', array['tax.view', 'sales.view']), ('einvoice_consolidated_items', array['tax.view', 'sales.view'])) v(tab, perms) loop
    select string_agg(format('business_id in (select app.my_biz(%L))', p), ' or ') into v_check from unnest(t.perms) p;
    execute format('grant select on public.%I to authenticated', t.tab);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t.tab || '_read', t.tab, v_check);
  end loop;
end $$;

grant select on public.businesses, public.profiles, public.business_members, public.permissions, public.role_permissions, public.member_permissions, public.customers, public.students, public.coaching_enrolments, public.coaching_sessions, public.coaching_session_events,
  public.invoices, public.invoice_items, public.credit_notes, public.credit_note_items, public.payments, public.payment_allocations, public.expenses, public.documents, public.document_versions to authenticated;

create policy businesses_read on public.businesses for select to authenticated using (id in (select app.my_biz('member')));
create policy profiles_read on public.profiles for select to authenticated using (id = (select auth.uid())
  or id in (select m.user_id from public.business_members m where m.business_id in (select app.my_biz('users.manage')) or m.business_id in (select app.my_biz('audit.view')) or m.business_id in (select app.my_biz('coaching.manage')) or m.business_id in (select app.my_biz('accounting.view'))));
create policy members_read on public.business_members for select to authenticated using (user_id = (select auth.uid()) or business_id in (select app.my_biz('users.manage')) or business_id in (select app.my_biz('audit.view')) or business_id in (select app.my_biz('coaching.manage')) or business_id in (select app.my_biz('accounting.view')));
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
create policy member_permissions_read on public.member_permissions for select to authenticated using (member_id in (select m.id from public.business_members m where m.user_id = (select auth.uid()) or m.business_id in (select app.my_biz('users.manage'))));

create policy customers_read on public.customers for select to authenticated using (business_id in (select app.my_biz('customers.view')) or business_id in (select app.my_biz('sales.view')) or business_id in (select app.my_biz('coaching.view_all')) or id in (select app.my_student_customers()));
create policy students_read on public.students for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or id in (select app.my_students()));
create policy enrolments_read on public.coaching_enrolments for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or student_id in (select app.my_students()));
create policy sessions_read on public.coaching_sessions for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or (business_id in (select app.my_biz('coaching.view')) and coach_id in (select c.id from public.coaches c where c.profile_id = (select auth.uid()))));
create policy session_events_read on public.coaching_session_events for select to authenticated using (session_id in (select id from public.coaching_sessions)); -- sessions policy applies

create policy invoices_read on public.invoices for select to authenticated using (business_id in (select app.my_biz('sales.view')) or business_id in (select app.my_biz('coaching.view_all')) and kind in ('coaching', 'package') or kind in ('coaching', 'package') and customer_id in (select app.my_student_customers()));
create policy invoice_items_read on public.invoice_items for select to authenticated using (invoice_id in (select id from public.invoices));
create policy credit_notes_read on public.credit_notes for select to authenticated using (invoice_id in (select id from public.invoices));
create policy credit_note_items_read on public.credit_note_items for select to authenticated using (credit_note_id in (select id from public.credit_notes));
create policy payments_read on public.payments for select to authenticated using (business_id in (select app.my_biz('payments.record')) or business_id in (select app.my_biz('banking.view')) or business_id in (select app.my_biz('accounting.view'))
  or (activity_id in (select a.id from public.business_activities a where a.code = 'COACH') and customer_id in (select app.my_student_customers())));
create policy allocations_read on public.payment_allocations for select to authenticated using (payment_id in (select id from public.payments) or credit_note_id in (select id from public.credit_notes) or purchase_return_id in (select id from public.purchase_returns));
create policy expenses_read on public.expenses for select to authenticated using (business_id in (select app.my_biz('expenses.view')) or (created_by = (select auth.uid()) and business_id in (select app.my_biz('expenses.create'))));
create policy documents_read on public.documents for select to authenticated using (business_id in (select app.my_biz('member')) and (uploaded_by = (select auth.uid()) or case document_type
  when 'logo' then true when 'product_photo' then business_id in (select app.my_biz('inventory.view')) when 'item_photo' then business_id in (select app.my_biz('inventory.view')) when 'receipt' then business_id in (select app.my_biz('expenses.view'))
  when 'supplier_invoice' then business_id in (select app.my_biz('purchases.view')) when 'statement' then business_id in (select app.my_biz('banking.view')) else business_id in (select app.my_biz('tax.view')) end));
create policy document_versions_read on public.document_versions for select to authenticated using (case document_type when 'invoice' then document_id in (select id from public.invoices) when 'credit_note' then document_id in (select id from public.credit_notes)
  when 'payment' then document_id in (select id from public.payments) when 'sale' then document_id in (select id from public.sales) when 'purchase' then document_id in (select id from public.purchases) when 'expense' then document_id in (select id from public.expenses) else false end);

-- ------------------------------------------------------------------ functions: closed by default
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app') and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' or f.proname in ('my_biz', 'can', 'is_owner', 'my_coach_id', 'my_student', 'my_students', 'my_student_customers') then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.nspname = 'app' and f.proname in ('my_biz', 'can', 'is_owner', 'my_coach_id', 'my_student', 'my_students', 'my_student_customers') then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.nspname = 'public' and f.proname not in ('create_business', 'check_rate_limit', 'einvoice_authority_update') then execute format('grant execute on function %s to authenticated', f.sig); end if; -- each one checks permissions itself
  end loop;
end $$;

-- ------------------------------------------------------------------ private files: <business id>/<type>/<random name>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('business-files', 'business-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) on conflict (id) do nothing;
create policy business_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'business-files' and array_length(storage.foldername(name), 1) = 2 and case (storage.foldername(name))[2]
  when 'receipt' then (storage.foldername(name))[1] in (select app.my_biz('expenses.create')::text) when 'supplier_invoice' then (storage.foldername(name))[1] in (select app.my_biz('purchases.create')::text)
  when 'product_photo' then (storage.foldername(name))[1] in (select app.my_biz('inventory.manage')::text) when 'item_photo' then (storage.foldername(name))[1] in (select app.my_biz('inventory.manage')::text)
  when 'logo' then (storage.foldername(name))[1] in (select app.my_biz('settings.manage')::text) when 'asset' then (storage.foldername(name))[1] in (select app.my_biz('tax.manage')::text) else false end);
create policy business_files_read on storage.objects for select to authenticated using (bucket_id = 'business-files' and (owner_id = (select auth.uid())::text or name in (select d.file_path from public.documents d)));
-- no update or delete policy: files kept as evidence cannot be replaced or removed from the app

-- >>> 20261224001000_costing_lock.sql
-- The stock cost method (weighted average or first in, first out) may change only while there has never been any stock:
-- changing it later would mix two methods in the same pile. The settings screen already says so; this makes it true.
create or replace function app.lock_costing_method() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.inventory_movements where business_id = new.business_id) then
    perform app.fail('The cost of stock can only change before you have stock.');
  end if;
  return new;
end $$;
revoke all on function app.lock_costing_method() from public, anon, authenticated;
drop trigger if exists costing_method_locked on public.business_settings;
create trigger costing_method_locked before update of costing_method on public.business_settings
  for each row when (old.costing_method is distinct from new.costing_method) execute function app.lock_costing_method();

-- >>> 20261224001100_opening_lessons.sql
-- Opening balances for lessons, from the MIY portal backup (Coaching > Students > Import from MIY portal).
-- Each package with lessons left, and each lesson given but not paid, becomes one opening invoice with its own numbers (OB-...).
--   lessons left:  Dr receivable (still to pay) + Dr opening balance equity (paid before)  /  Cr lessons still to be given (value)
--   lessons given: Dr receivable  /  Cr opening balance equity
-- So nothing counts as income of the new books until a lesson is given, and no money moves in any bank account.
alter table public.invoices add column if not exists opening_paid numeric(14,2) check (opening_paid >= 0 and opening_paid <= total); -- set = opening balance; the amount paid before the books started
alter table public.invoices add column if not exists opening_ref text check (char_length(opening_ref) between 1 and 120);            -- the record in the older system
create unique index if not exists invoices_opening_ref_key on public.invoices (business_id, opening_ref) where opening_ref is not null and status <> 'void';

-- p: {date, saved_on, items: [{customer_id, ref, kind: lessons|owed, name, bought, expires, lesson_type, left, of, value, paid, owed}]}
-- All or nothing. A record that was added before is left alone, so sending the list twice adds nothing twice.
create or replace function public.add_opening_lessons(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_date date := app.dt(p, 'date'); v_items jsonb := coalesce(p -> 'items', '[]'); x jsonb; s record; k record; v_act uuid; v_due date; v_policy text; v_from text; v_kind text; v_ref text; v_name text; v_when date; v_left integer; v_value numeric; v_paid numeric;
  v_id uuid; v_no text; v_je uuid; v_acc uuid; v_text text; v_exp date; v_type text; n_new integer := 0; n_same integer := 0; t_ahead numeric := 0; t_owed numeric := 0; t_left integer := 0;
begin
  perform app.need(p_business, 'coaching.manage'); perform app.need(p_business, 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'add_opening_lessons', p); if r is not null then return r; end if;
  v_from := to_char(v_date, 'FMDD Mon YYYY');
  if v_date <> app.fy_start(p_business, v_date) then perform app.fail('Opening balances belong on the first day of your financial year.'); end if;
  if v_date > app.today() then perform app.fail('You can add the opening balances from ' || v_from || '.'); end if;
  if app.dt(p, 'saved_on') < v_date - 1 then perform app.fail('This backup file is too old. Save a new one in MIY portal: lessons up to ' || to_char(v_date - 1, 'FMDD Mon YYYY') || ' must be in it.'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then perform app.fail('Choose what to add.'); end if;
  if jsonb_array_length(v_items) > 200 then perform app.fail('At most 200 lines at a time.'); end if;
  perform 1 from public.businesses where id = p_business for no key update; -- two people at once: one after the other
  if not exists (select 1 from public.document_prefixes where business_id = p_business and doc_type = 'opening') then
    insert into public.document_prefixes (business_id, doc_type, prefix) values (p_business, 'opening', case when exists (select 1 from public.document_prefixes where business_id = p_business and prefix = 'OB') then 'OPENING' else 'OB' end);
  end if;
  v_act := app.act(p_business, 'COACH');
  select v_date + invoice_due_days, coaching_recognition into v_due, v_policy from public.business_settings where business_id = p_business;
  for x in select * from jsonb_array_elements(v_items) loop
    v_ref := app.txt(x, 'ref', true); v_kind := app.txt(x, 'kind', true); v_name := left(app.txt(x, 'name', true), 90);
    if exists (select 1 from public.invoices where business_id = p_business and opening_ref = v_ref and status <> 'void') then n_same := n_same + 1; continue; end if;
    select st.id, st.customer_id, st.coach_id, c.name into s from public.students st join public.customers c on c.id = st.customer_id where st.customer_id = app.uid(x, 'customer_id', true) and st.business_id = p_business;
    if not found then perform app.fail('Add the student of "' || v_name || '" first.'); end if;
    v_when := app.dt(x, 'bought', v_date); if v_when > v_date then perform app.fail(s.name || ': ' || v_name || ' is dated after ' || v_from || '.'); end if;
    if v_kind = 'lessons' then
      v_left := app.qty(x, 'left')::integer; v_value := app.money(x, 'value'); v_paid := app.money(x, 'paid', 0); v_acc := app.acc(p_business, 'unearned_coaching');
      if v_left not between 1 and 400 or v_value <= 0 or v_paid > v_value then perform app.fail(s.name || ': check the lessons left and the amounts of ' || v_name || '.'); end if;
      v_text := v_name || ', ' || v_left || case when v_left = 1 then ' lesson' else ' lessons' end || ' left on ' || v_from;
    elsif v_kind = 'owed' then
      v_value := app.money(x, 'owed'); v_paid := 0; v_acc := app.acc(p_business, 'opening_equity');
      if v_value <= 0 then perform app.fail(s.name || ': check the amount owed for ' || v_name || '.'); end if;
      v_text := 'Owed for lessons before ' || v_from || ': ' || v_name || case when app.txt(x, 'bought') is not null then ', ' || to_char(v_when, 'FMDD Mon YYYY') else '' end;
    else perform app.fail('Unknown kind of opening balance.'); end if;

    v_id := gen_random_uuid(); v_no := app.next_number(p_business, 'opening', v_date);
    insert into public.invoices (id, business_id, customer_id, activity_id, kind, invoice_number, issue_date, due_date, subtotal, total, amount_paid, opening_paid, opening_ref, notes, created_by)
      values (v_id, p_business, s.customer_id, v_act, case v_kind when 'lessons' then 'package' else 'coaching' end, v_no, v_date, v_due, v_value, v_value, v_paid, v_paid, v_ref, 'Balance from before ' || v_from || ', from MIY portal', auth.uid());
    insert into public.invoice_items (invoice_id, business_id, line_no, activity_id, account_id, description, quantity, unit_price, net, total) values (v_id, p_business, 1, v_act, v_acc, v_text, 1, v_value, v_value, v_value);
    v_je := app.post(p_business, v_date, 'invoice', v_id, 'Opening balance ' || v_no || ': ' || s.name || ', ' || v_text, v_no, v_act,
      jsonb_build_array(app.ln(app.acc(p_business, 'ar'), v_value - v_paid, 0, v_act, v_no), app.ln(app.acc(p_business, 'opening_equity'), v_paid, 0, v_act, 'Paid before ' || v_from), app.ln(v_acc, 0, v_value, v_act, v_text)));
    update public.invoices set journal_entry_id = v_je where id = v_id;
    perform app.refresh_invoice(v_id);
    if v_kind = 'lessons' then
      select id, lesson_type into k from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
      if not found then -- a package that is not sold here: a hidden one stands in for it
        insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'Brought forward', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
        select id, lesson_type into k from public.coaching_packages where business_id = p_business and package_name = 'Brought forward';
        v_type := app.txt(x, 'lesson_type'); if v_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom') then k.lesson_type := v_type; end if;
      end if;
      v_exp := case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end; if v_exp < v_date then v_exp := null; end if; -- ticked although expired: they may still use it
      insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, net_amount, recognition_policy)
        values (p_business, s.id, k.id, s.coach_id, v_id, v_name || ' (from before ' || v_from || ')', k.lesson_type, v_when, v_exp, v_left, v_value, v_policy);
      t_left := t_left + v_left; t_ahead := t_ahead + v_paid;
    end if;
    perform app.snapshot('invoice', v_id);
    n_new := n_new + 1; t_owed := t_owed + v_value - v_paid;
  end loop;
  return app.idem_end(p_business, p_key, jsonb_build_object('added', n_new, 'same', n_same, 'lessons', t_left, 'paid_ahead', t_ahead, 'owed', t_owed));
end $$;
revoke all on function public.add_opening_lessons(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.add_opening_lessons(uuid, jsonb, uuid) to authenticated, service_role;

-- An opening invoice can be voided although part of it was paid before the start (a mistake: void it and add it again).
create or replace function app.void_invoice(p_business uuid, p_id uuid, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.invoices; si record; e public.coaching_enrolments;
begin
  select * into i from public.invoices where id = p_id and business_id = p_business for update;
  if not found or i.status = 'void' then perform app.fail('Invoice not found or already void.'); end if;
  if i.amount_paid > coalesce(i.opening_paid, 0) or i.amount_credited > 0 then perform app.fail('This invoice has payments or credits. Use a credit note, or void the payment first.'); end if;
  if exists (select 1 from public.einvoice_documents where invoice_id = i.id and validation_status in ('submitted', 'valid')) then perform app.fail('This invoice was sent to LHDN. Cancel the e-Invoice first or use a credit note.'); end if;
  if i.kind = 'package' then
    select * into e from public.coaching_enrolments where invoice_id = i.id for update;
    if e.completed_sessions > 0 then perform app.fail('Sessions of this package were already used. End the package instead.'); end if;
    update public.coaching_sessions set status = 'cancelled' where enrolment_id = e.id and status = 'scheduled';
    update public.coaching_enrolments set status = 'cancelled', released_amount = net_amount where id = e.id;
  elsif i.kind = 'coaching' and exists (select 1 from public.coaching_sessions where invoice_id = i.id) then
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognised_amount = 0 where invoice_id = i.id;
  elsif i.kind = 'sale' then
    for si in select s.*, pr.track_individually from public.sale_items s join public.products pr on pr.id = s.product_id where s.sale_id = (select id from public.sales where invoice_id = i.id) order by s.product_id loop
      if si.track_individually then
        update public.inventory_items set quantity = 1, total_cost = si.total_cost, status = 'available', final_selling_price = null where id = si.inventory_item_id and quantity = 0;
        if not found then perform app.fail(si.description || ' is already in stock.'); end if;
        perform app.move(si.inventory_item_id, 'sale_void', 1, si.total_cost, 'invoice', i.id, p_date, p_reason);
      else perform app.stock_in(p_business, si.product_id, si.location_id, si.quantity, si.total_cost, 'sale_void', 'invoice', i.id, p_date, p_reason); end if;
    end loop;
    update public.sales set status = 'void' where invoice_id = i.id;
  end if;
  perform app.reverse(i.journal_entry_id, p_date, p_reason);
  update public.invoices set status = 'void' where id = i.id;
end $$;

-- Opening balances are not sales of this period: left out of the SST summary.
create or replace function public.report_tax(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'tax.view');
  return jsonb_build_object(
    'profit_loss', app.pl_totals(p_business, p_from, p_to),
    'sst', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'description', description, 'rate', rate, 'taxable', net, 'tax', tax) order by code, rate), '[]') from (
      select coalesce(t.code, '-') code, coalesce(t.description, 'No tax code') description, x.tax_rate rate, sum(x.n) net, sum(x.t) tax from (
        select it.tax_code_id, it.tax_rate, it.net n, it.tax_amount t from public.invoice_items it join public.invoices i on i.id = it.invoice_id where i.business_id = p_business and i.status <> 'void' and i.opening_paid is null and i.issue_date between p_from and p_to
        union all select it.tax_code_id, it.tax_rate, -ci.net, -ci.tax_amount from public.credit_note_items ci join public.credit_notes c on c.id = ci.credit_note_id join public.invoice_items it on it.id = ci.invoice_item_id join public.invoices i on i.id = c.invoice_id where c.business_id = p_business and i.opening_paid is null and c.issue_date between p_from and p_to) x left join public.tax_codes t on t.id = x.tax_code_id group by 1, 2, 3) q),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('category', c.name, 'group', c.group_name, 'treatment', c.tax_treatment, 'amount', q.v, 'count', q.n, 'without_receipt', q.nr) order by c.sort), '[]') from (select category_id, sum(amount) v, count(*) n, count(*) filter (where receipt_url is null) nr from public.expenses where business_id = p_business and approval_status = 'approved' and not capitalised and expense_date between p_from and p_to group by 1) q join public.expense_categories c on c.id = q.category_id),
    'assets', (select coalesce(jsonb_agg(to_jsonb(f) - 'business_id' order by f.acquired_on), '[]') from public.fixed_assets f where f.business_id = p_business and f.status <> 'void' and f.acquired_on <= p_to));
end $$;

-- On a customer's statement only the part that is still to pay is charged.
create or replace function public.report_statement(p_business uuid, p_side text, p_party uuid, p_from date, p_to date) returns jsonb -- customer | supplier
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_open numeric; v_rows jsonb;
begin
  perform app.need(p_business, case p_side when 'customer' then 'customers.view' else 'suppliers.view' end);
  with m as (
    select issue_date d, created_at c, invoice_number no, case when opening_paid is not null then 'Balance brought forward' when kind = 'debit_note' then 'Debit note' else 'Invoice' end what, total - coalesce(opening_paid, 0) up, 0::numeric down from public.invoices where p_side = 'customer' and customer_id = p_party and business_id = p_business and status <> 'void' and total > coalesce(opening_paid, 0)
    union all select issue_date, created_at, credit_note_number, 'Credit note', 0, total from public.credit_notes where p_side = 'customer' and customer_id = p_party and business_id = p_business
    union all select payment_date, created_at, payment_number, case kind when 'customer_receipt' then 'Payment received' when 'customer_refund' then 'Refund paid' when 'supplier_refund' then 'Refund received' else 'Payment made' end, case when kind in ('customer_refund', 'supplier_refund') then amount else 0 end, case when kind in ('customer_refund', 'supplier_refund') then 0 else amount end
      from public.payments where business_id = p_business and status = 'posted' and ((p_side = 'customer' and customer_id = p_party) or (p_side = 'supplier' and supplier_id = p_party))
    union all select r.receipt_date, r.created_at, u.purchase_number, 'Goods received', r.total, 0 from public.purchase_receipts r join public.purchases u on u.id = r.purchase_id where p_side = 'supplier' and u.supplier_id = p_party and u.business_id = p_business
    union all select return_date, created_at, return_number, 'Goods returned', 0, total from public.purchase_returns where p_side = 'supplier' and supplier_id = p_party and business_id = p_business
    union all select expense_date, created_at, expense_number, 'Expense', amount, case when paid_by_owner then amount else 0 end from public.expenses where p_side = 'supplier' and supplier_id = p_party and business_id = p_business and approval_status = 'approved'),
  o as (select coalesce(sum(up - down), 0) v from m where d < p_from)
  select o.v, (select coalesce(jsonb_agg(jsonb_build_object('date', d, 'number', no, 'what', what, 'charge', up, 'payment', down, 'balance', o.v + run) order by d, c), '[]') from (select m.*, sum(up - down) over (order by d, c, no) run from m where d between p_from and p_to) q) into v_open, v_rows from o;
  return jsonb_build_object('opening', v_open, 'rows', v_rows, 'closing', coalesce((v_rows -> -1 ->> 'balance')::numeric, v_open));
end $$;

-- Nor are they put into e-Invoice records.
create or replace function public.prepare_einvoice(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_kind text := app.txt(p, 'kind', true); v_id uuid := gen_random_uuid(); v_doc uuid := app.uid(p, 'id'); i public.invoices; c public.credit_notes; u public.purchases; v_ids uuid[]; v_total numeric; v_last date; n integer;
begin
  perform app.need(p_business, 'tax.manage');
  r := app.idem_begin(p_business, p_key, 'prepare_einvoice', p); if r is not null then return r; end if;
  if v_kind = 'invoice' then
    select * into i from public.invoices where id = v_doc and business_id = p_business and status <> 'void'; if not found then perform app.fail('Invoice not found.'); end if;
    if i.opening_paid is not null then perform app.fail('This is a balance from before you started here, not a new sale. It is left out of e-Invoices.'); end if;
    if exists (select 1 from public.einvoice_consolidated_items x join public.einvoice_documents d on d.id = x.einvoice_id where x.invoice_id = i.id and d.validation_status not in ('rejected', 'cancelled')) then perform app.fail('This invoice is already in a consolidated e-Invoice.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, invoice_id, document_date, total, created_by) values (v_id, p_business, case i.kind when 'debit_note' then 'debit_note' else 'invoice' end, case i.kind when 'debit_note' then '03' else '01' end, i.id, i.issue_date, i.total, auth.uid());
  elsif v_kind in ('credit_note', 'refund_note') then
    select * into c from public.credit_notes where id = v_doc and business_id = p_business; if not found then perform app.fail('Credit note not found.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, credit_note_id, document_date, total, created_by) values (v_id, p_business, v_kind, case v_kind when 'credit_note' then '02' else '04' end, c.id, c.issue_date, c.total, auth.uid());
  elsif v_kind = 'self_billed_invoice' then
    select * into u from public.purchases where id = v_doc and business_id = p_business and received_total > 0; if not found then perform app.fail('Purchase not found.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, purchase_id, document_date, total, created_by) values (v_id, p_business, v_kind, '11', u.id, u.purchase_date, u.received_total, auth.uid());
  elsif v_kind = 'consolidated' then
    select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'invoice_ids', '[]')) x;
    perform 1 from public.businesses where id = p_business for no key update;
    select sum(total), max(issue_date), count(*) into v_total, v_last, n from public.invoices where id = any (v_ids) and business_id = p_business and status <> 'void' and kind <> 'debit_note';
    if n = 0 or n is distinct from array_length(v_ids, 1) then perform app.fail('Choose the invoices to combine.'); end if;
    if exists (select 1 from public.invoices where id = any (v_ids) and opening_paid is not null) then perform app.fail('This is a balance from before you started here, not a new sale. It is left out of e-Invoices.'); end if;
    if (select count(distinct date_trunc('month', issue_date)) from public.invoices where id = any (v_ids)) > 1 then perform app.fail('Combine invoices of one month only.'); end if;
    if exists (select 1 from public.einvoice_documents where invoice_id = any (v_ids) and validation_status not in ('rejected', 'cancelled'))
       or exists (select 1 from public.einvoice_consolidated_items x join public.einvoice_documents d on d.id = x.einvoice_id where x.invoice_id = any (v_ids) and d.validation_status not in ('rejected', 'cancelled')) then perform app.fail('One of these invoices already has an e-Invoice record.'); end if;
    insert into public.einvoice_documents (id, business_id, document_kind, type_code, document_date, total, created_by) values (v_id, p_business, 'consolidated', '01', v_last, v_total, auth.uid());
    insert into public.einvoice_consolidated_items select v_id, p_business, x from unnest(v_ids) x;
  else perform app.fail('Choose the type of e-Invoice.'); end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
exception when unique_violation then perform app.fail('This document already has an e-Invoice record.');
end $$;

-- >>> 20261225000100_coach_link.sql
-- Link with the MIY coach portal: one way, from there to here. The server reads the coach portal and sends what changed to
-- public.coach_sync, which posts each record once. Nothing is ever written to the coach portal.
--   coach_link     one row: the sign-in (encrypted by the server; no browser can read this table), the start day and the accounts to use
--   coach_units    one row per student, package, single lesson and expense: done, waiting for the owner, or left out
--   coach_records  what was posted for it (a sale, a lesson, a payment ...), so that nothing is posted twice and changes can be followed
create table public.coach_link (
  business_id uuid primary key references public.businesses (id),
  coach_user uuid, email text not null default '', session text,
  start_date date not null,
  coach_id uuid,
  accounts jsonb not null default '{}',      -- payment type in the coach portal > bank or cash account
  expense_from text not null default '',     -- bank or cash account, or 'owner'
  categories jsonb not null default '{}',    -- expense type in the coach portal > expense category
  seen timestamptz,                          -- how new the last records were; older ones are refused
  done timestamptz, ran_at timestamptz, busy_until timestamptz, error text, held integer not null default 0, late integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (business_id, coach_id) references public.coaches (business_id, id)
);
create table public.coach_units (
  business_id uuid not null references public.businesses (id),
  unit text not null check (char_length(unit) between 1 and 120),
  kind text not null check (kind in ('student', 'package', 'lesson', 'expense')),
  label text not null default '', hash text not null default '',
  state text not null check (state in ('ok', 'issue', 'ignored')),
  message text not null default '', data jsonb not null default '{}', updated_at timestamptz not null default now(),
  primary key (business_id, unit)
);
create table public.coach_records (
  business_id uuid not null references public.businesses (id),
  ref text not null check (char_length(ref) between 1 and 160),
  unit text not null, kind text not null check (kind in ('student', 'sale', 'size', 'lesson', 'pay', 'end', 'refund', 'expense')),
  hash text not null, target uuid, n numeric(8,2) not null default 0, created_at timestamptz not null default now(),
  primary key (business_id, ref)
);
create index coach_records_unit on public.coach_records (business_id, unit);
create index coach_records_target on public.coach_records (target);
do $$ declare t text; begin
  foreach t in array array['coach_link', 'coach_units', 'coach_records'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t); -- no policy: only the server and the functions below
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ half and double lessons
alter table public.coaching_enrolments alter column purchased_sessions type numeric(8,2), alter column completed_sessions type numeric(8,2);
alter table public.coaching_sessions add column units numeric(6,2) not null default 1 check (units > 0); -- package lessons it uses
alter table public.coaching_enrolments add column paid_sessions numeric(8,2) check (paid_sessions > 0); -- lessons the price was for, when some were added for free later; empty = all of them

create or replace function app.earn_lesson(p_session uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_amt numeric; v_k numeric; v_je uuid; v_act uuid; v_inv uuid; v_cust uuid; d record; v_bal numeric; v_who text;
begin
  select * into s from public.coaching_sessions where id = p_session for update;
  select st.customer_id, c.name into v_cust, v_who from public.students st join public.customers c on c.id = st.customer_id where st.id = s.student_id;
  v_act := s.activity_id;
  if s.enrolment_id is not null then
    select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
    if e.status <> 'active' or e.completed_sessions + s.units > e.purchased_sessions then perform app.fail('This package has no sessions left.'); end if;
    v_k := e.completed_sessions + s.units;
    v_amt := case when v_k = e.purchased_sessions then e.net_amount - e.recognised_amount - e.released_amount
                  when e.recognition_policy = 'on_completion' then 0
                  else greatest(least(round(e.net_amount * v_k / coalesce(e.paid_sessions, e.purchased_sessions), 2), e.net_amount - e.released_amount) - e.recognised_amount, 0) end; -- 0 for lessons added for free
    if v_amt > 0 then
      v_je := app.post(s.business_id, p_date, 'lesson', s.id, 'Lesson ' || trim_scale(v_k) || ' of ' || trim_scale(e.purchased_sessions) || ', ' || e.package_name || ', ' || v_who, null, v_act,
        jsonb_build_array(app.ln(app.acc(s.business_id, 'unearned_coaching'), v_amt, 0), app.ln(app.acc(s.business_id, 'rev_coaching'), 0, v_amt)));
    end if;
    update public.coaching_enrolments set completed_sessions = v_k, recognised_amount = recognised_amount + v_amt, status = case when v_k = purchased_sessions then 'completed' else 'active' end where id = e.id;
    update public.coaching_sessions set recognised_amount = v_amt, recognition_entry_id = v_je where id = s.id;
  elsif s.fee > 0 then
    v_inv := app.make_invoice(s.business_id, v_cust, v_act, 'coaching', p_date, null, app.price_lines(s.business_id, jsonb_build_array(jsonb_build_object(
      'description', case s.lesson_type when 'private' then 'Private lesson' when 'group' then 'Group lesson' when 'on_course_9' then '9-hole on-course coaching' when 'on_course_18' then '18-hole on-course coaching' when 'programme' then 'Training programme' else 'Coaching' end
        || ', ' || to_char(s.lesson_date at time zone 'Asia/Kuala_Lumpur', 'DD Mon YYYY') || case when s.location <> '' then ', ' || s.location else '' end,
      'quantity', '1', 'unit_price', s.fee, 'activity_id', v_act, 'account_id', app.acc(s.business_id, 'rev_coaching'), 'tax_applies', 'coaching')), 0, p_date), '');
    update public.coaching_sessions set invoice_id = v_inv, recognised_amount = (select total - tax_amount from public.invoices where id = v_inv) where id = s.id;
    for d in select id, unallocated_amount from public.payments where session_id = s.id and status = 'posted' and unallocated_amount > 0 order by payment_date loop -- deposits taken for this lesson
      select balance into v_bal from public.invoices where id = v_inv;
      exit when v_bal = 0;
      perform app.apply(s.business_id, 'payment', d.id, 'invoice', v_inv, least(v_bal, d.unallocated_amount), p_date);
    end loop;
    perform app.receive_many(s.business_id, v_inv, p_date, p_payments);
  end if;
end $$;

create or replace function public.update_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; s public.coaching_sessions; v_action text := app.txt(p, 'action', true); v_day date; v_new timestamptz; v_reason text := app.txt(p, 'reason'); v_inv public.invoices; e public.coaching_enrolments;
begin
  s := app.need_session(p_business, app.uid(p, 'session_id', true));
  r := app.idem_begin(p_business, p_key, 'update_lesson', p); if r is not null then return r; end if;
  v_day := (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date;
  if v_action = 'notes' then update public.coaching_sessions set coaching_notes = coalesce(app.txt(p, 'notes'), '') where id = s.id; return app.idem_end(p_business, p_key, jsonb_build_object('id', s.id)); end if;
  if exists (select 1 from public.coach_records where business_id = p_business and target = s.id and kind = 'lesson') then perform app.fail('This lesson comes from MIY portal. Change it there: it is updated here by itself.'); end if;
  if v_action in ('complete', 'cancel', 'no_show', 'reschedule') and s.status <> 'scheduled' then perform app.fail('This lesson is already ' || replace(s.status, '_', ' ') || '.'); end if;
  if v_action = 'complete' or (v_action = 'no_show' and app.bool(p, 'charge')) then
    if v_day > app.today() then perform app.fail('A future lesson cannot be closed yet.'); end if;
    if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
    perform app.earn_lesson(s.id, app.dt(p, 'date', v_day), p -> 'payments');
    update public.coaching_sessions set status = case v_action when 'complete' then 'completed' else 'no_show' end, completed_at = now(), coaching_notes = coalesce(app.txt(p, 'notes'), coaching_notes) where id = s.id;
  elsif v_action in ('cancel', 'no_show') then
    if v_action = 'cancel' and v_reason is null then perform app.fail('Give a reason.'); end if;
    update public.coaching_sessions set status = case v_action when 'cancel' then 'cancelled' else 'no_show' end where id = s.id;
  elsif v_action = 'reschedule' then
    begin v_new := app.txt(p, 'new_at', true)::timestamptz; exception when others then perform app.fail('Enter the new date and time.'); end;
    update public.coaching_sessions set lesson_date = v_new, location = coalesce(app.txt(p, 'location'), location) where id = s.id;
  elsif v_action = 'reopen' then -- undo a mistake: the accounting is reversed, never erased
    perform app.need(p_business, 'journals.reverse', 'coaching.manage');
    if s.status = 'scheduled' then perform app.fail('This lesson is still open.'); end if;
    if v_reason is null then perform app.fail('Give a reason.'); end if;
    if s.invoice_id is not null then
      select * into v_inv from public.invoices where id = s.invoice_id for update;
      if v_inv.amount_paid > 0 or v_inv.amount_credited > 0 then perform app.fail('Invoice ' || v_inv.invoice_number || ' has payments or credits. Void those first.'); end if;
      perform app.reverse(v_inv.journal_entry_id, greatest(app.today(), v_inv.issue_date), v_reason);
      update public.invoices set status = 'void' where id = v_inv.id;
    elsif s.enrolment_id is not null and s.completed_at is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed.'); end if;
      if s.recognised_amount > 0 and exists (select 1 from public.coaching_sessions x where x.enrolment_id = e.id and x.completed_at > s.completed_at) then perform app.fail('Reopen the latest lesson of this package first.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, app.today(), v_reason); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - s.units, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  else perform app.fail('Unknown action.');
  end if;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, new_date, reason, created_by)
    values (p_business, s.id, case v_action when 'complete' then 'completed' when 'cancel' then 'cancelled' when 'reschedule' then 'rescheduled' when 'reopen' then 'reopened' else 'no_show' end, s.lesson_date, v_new, v_reason, auth.uid());
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status, 'invoice_id', invoice_id) from public.coaching_sessions where id = s.id));
end $$;

create or replace function public.add_opening_lessons(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_date date := app.dt(p, 'date'); v_items jsonb := coalesce(p -> 'items', '[]'); x jsonb; s record; k record; v_act uuid; v_due date; v_policy text; v_from text; v_kind text; v_ref text; v_name text; v_when date; v_left numeric; v_value numeric; v_paid numeric;
  v_id uuid; v_no text; v_je uuid; v_acc uuid; v_text text; v_exp date; v_type text; n_new integer := 0; n_same integer := 0; t_ahead numeric := 0; t_owed numeric := 0; t_left numeric := 0;
begin
  perform app.need(p_business, 'coaching.manage'); perform app.need(p_business, 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'add_opening_lessons', p); if r is not null then return r; end if;
  v_from := to_char(v_date, 'FMDD Mon YYYY');
  if v_date <> app.fy_start(p_business, v_date) then perform app.fail('Opening balances belong on the first day of your financial year.'); end if;
  if v_date > app.today() then perform app.fail('You can add the opening balances from ' || v_from || '.'); end if;
  if app.dt(p, 'saved_on') < v_date - 1 then perform app.fail('This backup file is too old. Save a new one in MIY portal: lessons up to ' || to_char(v_date - 1, 'FMDD Mon YYYY') || ' must be in it.'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then perform app.fail('Choose what to add.'); end if;
  if jsonb_array_length(v_items) > 200 then perform app.fail('At most 200 lines at a time.'); end if;
  perform 1 from public.businesses where id = p_business for no key update; -- two people at once: one after the other
  if not exists (select 1 from public.document_prefixes where business_id = p_business and doc_type = 'opening') then
    insert into public.document_prefixes (business_id, doc_type, prefix) values (p_business, 'opening', case when exists (select 1 from public.document_prefixes where business_id = p_business and prefix = 'OB') then 'OPENING' else 'OB' end);
  end if;
  v_act := app.act(p_business, 'COACH');
  select v_date + invoice_due_days, coaching_recognition into v_due, v_policy from public.business_settings where business_id = p_business;
  for x in select * from jsonb_array_elements(v_items) loop
    v_ref := app.txt(x, 'ref', true); v_kind := app.txt(x, 'kind', true); v_name := left(app.txt(x, 'name', true), 90);
    if exists (select 1 from public.invoices where business_id = p_business and opening_ref = v_ref and status <> 'void') then n_same := n_same + 1; continue; end if;
    select st.id, st.customer_id, st.coach_id, c.name into s from public.students st join public.customers c on c.id = st.customer_id where st.customer_id = app.uid(x, 'customer_id', true) and st.business_id = p_business;
    if not found then perform app.fail('Add the student of "' || v_name || '" first.'); end if;
    v_when := app.dt(x, 'bought', v_date); if v_when > v_date then perform app.fail(s.name || ': ' || v_name || ' is dated after ' || v_from || '.'); end if;
    if v_kind = 'lessons' then
      v_left := trim_scale(app.qty(x, 'left')); v_value := app.money(x, 'value'); v_paid := app.money(x, 'paid', 0); v_acc := app.acc(p_business, 'unearned_coaching');
      if v_left not between 0.1 and 400 or v_value <= 0 or v_paid > v_value then perform app.fail(s.name || ': check the lessons left and the amounts of ' || v_name || '.'); end if;
      v_text := v_name || ', ' || v_left || case when v_left = 1 then ' lesson' else ' lessons' end || ' left on ' || v_from;
    elsif v_kind = 'owed' then
      v_value := app.money(x, 'owed'); v_paid := 0; v_acc := app.acc(p_business, 'opening_equity');
      if v_value <= 0 then perform app.fail(s.name || ': check the amount owed for ' || v_name || '.'); end if;
      v_text := 'Owed for lessons before ' || v_from || ': ' || v_name || case when app.txt(x, 'bought') is not null then ', ' || to_char(v_when, 'FMDD Mon YYYY') else '' end;
    else perform app.fail('Unknown kind of opening balance.'); end if;

    v_id := gen_random_uuid(); v_no := app.next_number(p_business, 'opening', v_date);
    insert into public.invoices (id, business_id, customer_id, activity_id, kind, invoice_number, issue_date, due_date, subtotal, total, amount_paid, opening_paid, opening_ref, notes, created_by)
      values (v_id, p_business, s.customer_id, v_act, case v_kind when 'lessons' then 'package' else 'coaching' end, v_no, v_date, v_due, v_value, v_value, v_paid, v_paid, v_ref, 'Balance from before ' || v_from || ', from MIY portal', auth.uid());
    insert into public.invoice_items (invoice_id, business_id, line_no, activity_id, account_id, description, quantity, unit_price, net, total) values (v_id, p_business, 1, v_act, v_acc, v_text, 1, v_value, v_value, v_value);
    v_je := app.post(p_business, v_date, 'invoice', v_id, 'Opening balance ' || v_no || ': ' || s.name || ', ' || v_text, v_no, v_act,
      jsonb_build_array(app.ln(app.acc(p_business, 'ar'), v_value - v_paid, 0, v_act, v_no), app.ln(app.acc(p_business, 'opening_equity'), v_paid, 0, v_act, 'Paid before ' || v_from), app.ln(v_acc, 0, v_value, v_act, v_text)));
    update public.invoices set journal_entry_id = v_je where id = v_id;
    perform app.refresh_invoice(v_id);
    if v_kind = 'lessons' then
      select id, lesson_type into k from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
      if not found then -- a package that is not sold here: a hidden one stands in for it
        insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'Brought forward', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
        select id, lesson_type into k from public.coaching_packages where business_id = p_business and package_name = 'Brought forward';
        v_type := app.txt(x, 'lesson_type'); if v_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom') then k.lesson_type := v_type; end if;
      end if;
      v_exp := case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end; if v_exp < v_date then v_exp := null; end if; -- ticked although expired: they may still use it
      insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, net_amount, recognition_policy)
        values (p_business, s.id, k.id, s.coach_id, v_id, v_name || ' (from before ' || v_from || ')', k.lesson_type, v_when, v_exp, v_left, v_value, v_policy);
      t_left := t_left + v_left; t_ahead := t_ahead + v_paid;
    end if;
    perform app.snapshot('invoice', v_id);
    n_new := n_new + 1; t_owed := t_owed + v_value - v_paid;
  end loop;
  return app.idem_end(p_business, p_key, jsonb_build_object('added', n_new, 'same', n_same, 'lessons', t_left, 'paid_ahead', t_ahead, 'owed', t_owed));
end $$;

-- ------------------------------------------------------------------ helpers
create or replace function app.coach_need(p_business uuid) returns public.coach_link
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link;
begin
  if auth.uid() is null or not app.is_owner(p_business) then raise exception 'Only the owner can do this.' using errcode = '42501'; end if;
  select * into l from public.coach_link where business_id = p_business for update; -- one at a time
  if not found then perform app.fail('MIY portal is not linked.'); end if;
  return l;
end $$;

-- The student here for a student there. x: {key, name, phone, since, notes, customer_id?}
create or replace function app.coach_student(p_business uuid, p_coach uuid, x jsonb, p_hash text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ref text := 'student:' || app.txt(x, 'key', true); v_id uuid; v_cust uuid := app.uid(x, 'customer_id'); v_name text := left(app.txt(x, 'name', true), 160); v_phone text := app.txt(x, 'phone');
begin
  select target into v_id from public.coach_records where business_id = p_business and ref = v_ref;
  if v_id is not null then -- the name or phone was changed there
    select customer_id into v_cust from public.students where id = v_id;
    update public.customers set name = v_name where id = v_cust and name <> v_name;
    begin update public.customers set phone = v_phone where id = v_cust and v_phone is not null and phone is distinct from v_phone; exception when unique_violation or check_violation then null; end;
    update public.coach_records set hash = p_hash where business_id = p_business and ref = v_ref;
    return v_id;
  end if;
  if v_cust is null then v_cust := app.save_contact('customers', p_business, jsonb_build_object('name', v_name, 'phone', v_phone));
  elsif not exists (select 1 from public.customers where id = v_cust and business_id = p_business and not is_walk_in) then perform app.fail('Choose a customer.'); end if;
  select id into v_id from public.students where customer_id = v_cust;
  if v_id is null then
    insert into public.students (business_id, customer_id, coach_id, registration_date, notes) values (p_business, v_cust, p_coach, least(app.dt(x, 'since', app.today()), app.today()), coalesce(app.txt(x, 'notes'), '')) returning id into v_id;
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target) values (p_business, v_ref, v_ref, 'student', p_hash, v_id);
  return v_id;
end $$;

-- The invoices of a package or single lesson: posted by this link, or brought in as an opening balance.
create or replace function app.coach_invoices(p_business uuid, p_unit text) returns setof public.invoices
language sql stable security definer set search_path = public, pg_temp as $$
  select i.* from public.invoices i where i.business_id = p_business and i.status <> 'void' and (i.opening_ref in (p_unit, p_unit || ':owed')
    or i.id in (select r.target from public.coach_records r where r.business_id = p_business and r.unit = p_unit and r.kind = 'sale')
    or i.id in (select s.invoice_id from public.coach_records r join public.coaching_sessions s on s.id = r.target where r.business_id = p_business and r.unit = p_unit and r.kind = 'lesson'))
$$;
create or replace function app.coach_enrolment(p_business uuid, p_unit text) returns public.coaching_enrolments
language sql stable security definer set search_path = public, pg_temp as $$
  select e.* from public.coaching_enrolments e join app.coach_invoices(p_business, p_unit) i on i.id = e.invoice_id limit 1
$$;

-- Takes one posted record out again, dated on its own day, so that the month it belongs to is right.
create or replace function app.coach_unpost(p_business uuid, k public.coach_records) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_why text := 'Changed in MIY portal';
begin
  if k.kind = 'pay' then perform app.void_payment(p_business, k.target, (select payment_date from public.payments where id = k.target), v_why);
  elsif k.kind = 'expense' then perform app.void_expense(p_business, k.target, (select expense_date from public.expenses where id = k.target), v_why);
  elsif k.kind = 'sale' then perform app.void_invoice(p_business, k.target, (select issue_date from public.invoices where id = k.target), v_why);
  elsif k.kind = 'lesson' then
    select * into s from public.coaching_sessions where id = k.target for update;
    if s.invoice_id is not null then perform app.void_invoice(p_business, s.invoice_id, (select issue_date from public.invoices where id = s.invoice_id), v_why);
    elsif s.enrolment_id is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed here.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date, v_why); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - s.units, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'cancelled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  elsif k.kind <> 'size' then perform app.fail('Ended packages and refunds are changed by hand.');
  end if;
  if k.kind <> 'size' then delete from public.coach_records where business_id = p_business and ref = k.ref; end if;
end $$;

-- Posts one record. x: see src/lib/coach/plan.ts
create or replace function app.coach_post(p_business uuid, l public.coach_link, u jsonb, x jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := u ->> 'unit'; v_kind text := x ->> 'kind'; v_date date := app.dt(x, 'date', app.today()); v_act uuid := app.act(p_business, 'COACH'); v_st public.students; v_target uuid; v_n numeric := 0; v_lines jsonb; v_pk uuid; e public.coaching_enrolments; v_type text := coalesce(app.txt(x, 'type'), 'private');
  v_at timestamptz; v_amt numeric; v_left numeric; v_keep numeric; v_credit numeric; r record; v_use numeric; v_allocs jsonb := '[]'; v_name text := left(app.txt(x, 'name'), 120);
begin
  if v_date < l.start_date then perform app.fail('Dated before ' || to_char(l.start_date, 'FMDD Mon YYYY') || ', the first day of these books. Enter it by hand if it belongs here.'); end if;
  if v_date > app.today() then perform app.fail('The date is in the future.'); end if;
  if v_kind <> 'expense' then
    select s.* into v_st from public.students s join public.coach_records k on k.target = s.id where k.business_id = p_business and k.ref = 'student:' || (u ->> 'student');
    if not found then perform app.fail('The student is not linked yet.'); end if;
    if app.bool(u, 'old') and not exists (select 1 from app.coach_invoices(p_business, v_unit)) then perform app.fail('Add the opening balances first (Import from MIY portal): this began before ' || to_char(l.start_date, 'FMDD Mon YYYY') || '.'); end if;
  end if;

  if v_kind = 'sale' then
    v_n := app.qty(x, 'size');
    v_lines := app.price_lines(p_business, jsonb_build_array(jsonb_build_object('description', v_name || ' (' || trim_scale(v_n) || case when v_n = 1 then ' session)' else ' sessions)' end, 'quantity', '1', 'unit_price', x ->> 'price',
      'activity_id', v_act, 'account_id', app.acc(p_business, 'unearned_coaching'), 'tax_applies', 'coaching')), 0, v_date);
    v_target := app.make_invoice(p_business, v_st.customer_id, v_act, 'package', v_date, null, v_lines, 'From MIY portal');
    select id into v_pk from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
    if v_pk is null then -- a package that is not in the price list here: a hidden one stands in for it
      insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'From MIY portal', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
      select id into v_pk from public.coaching_packages where business_id = p_business and package_name = 'From MIY portal';
    end if;
    insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, paid_sessions, net_amount, recognition_policy)
      values (p_business, v_st.id, v_pk, l.coach_id, v_target, v_name, v_type, v_date, case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end, v_n, v_n, app.sum_of(v_lines, 'net'), (select coaching_recognition from public.business_settings where business_id = p_business));

  elsif v_kind = 'size' then -- lessons added to or taken from a package; n = in total since it was sold (or since the opening balance)
    v_n := (x ->> 'n')::numeric; e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_left := e.purchased_sessions + v_n - coalesce((select n from public.coach_records where business_id = p_business and ref = x ->> 'ref'), 0);
    if v_left < e.completed_sessions or v_left <= 0 or (v_left = e.completed_sessions and e.recognised_amount + e.released_amount < e.net_amount) then perform app.fail('No lessons are left after this change. End the package in MIY portal instead.'); end if;
    update public.coaching_enrolments set paid_sessions = coalesce(paid_sessions, purchased_sessions), purchased_sessions = v_left, status = case when v_left > completed_sessions then 'active' else 'completed' end where id = e.id;

  elsif v_kind = 'lesson' then
    if l.coach_id is null then perform app.fail('Choose the coach of these lessons under Set-up.'); end if;
    v_at := ((v_date::text || ' ' || coalesce(app.txt(x, 'time'), '00:00'))::timestamp at time zone 'Asia/Kuala_Lumpur');
    if x ->> 'mode' = 'package' then e := app.coach_enrolment(p_business, v_unit); if e.id is null then perform app.fail('The package of this lesson is not here.'); end if; end if;
    insert into public.coaching_sessions (business_id, student_id, coach_id, enrolment_id, activity_id, lesson_type, location, lesson_date, duration, fee, units, created_by)
      values (p_business, v_st.id, l.coach_id, e.id, v_act, v_type, left(coalesce(app.txt(x, 'place'), ''), 120), v_at, least(greatest(app.qty(x, 'mins', 60)::integer, 15), 720), case when x ->> 'mode' = 'fee' then app.money(x, 'fee') else 0 end, app.qty(x, 'units', 1), auth.uid()) returning id into v_target;
    perform app.earn_lesson(v_target, v_date, null);
    update public.coaching_sessions set status = case when app.bool(x, 'noshow') then 'no_show' else 'completed' end, completed_at = now() where id = v_target;

  elsif v_kind = 'pay' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select id, balance from app.coach_invoices(p_business, v_unit) where balance > 0 and issue_date <= v_date order by coalesce(opening_ref like '%:owed', false) desc, issue_date, created_at loop
      v_use := least(v_amt, r.balance); exit when v_use <= 0; v_amt := v_amt - v_use; v_allocs := v_allocs || jsonb_build_object('invoice_id', r.id, 'amount', v_use::text);
    end loop;
    v_target := app.receive(p_business, v_st.customer_id, v_date, x || '{"notes":"From MIY portal"}', v_allocs, v_act);

  elsif v_kind = 'end' then -- stopped early: price = what the package costs in the end
    e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_credit := app.money(x, 'was') - app.money(x, 'price'); v_left := e.net_amount - e.recognised_amount - e.released_amount; v_target := e.id;
    if v_credit < 0 then perform app.fail('More was kept than the package price. Add the difference by hand.'); end if;
    if v_credit > 0 then perform app.make_credit_note(p_business, e.invoice_id, v_date, 'Stopped early (MIY portal)', jsonb_build_array(jsonb_build_object('invoice_item_id', (select id from public.invoice_items where invoice_id = e.invoice_id limit 1), 'amount', v_credit::text)), false); end if;
    v_keep := v_left - v_credit; -- below zero: less was kept than the lessons already counted as income
    if v_keep <> 0 then perform app.post(p_business, v_date, 'package_end', e.id, 'Package ended: ' || e.package_name, null, v_act, jsonb_build_array(app.ln(app.acc(p_business, 'unearned_coaching'), greatest(v_keep, 0), greatest(-v_keep, 0)), app.ln(app.acc(p_business, 'rev_coaching'), greatest(-v_keep, 0), greatest(v_keep, 0)))); end if;
    update public.coaching_enrolments set recognised_amount = recognised_amount + v_keep, released_amount = released_amount + v_credit, status = 'cancelled' where id = e.id;

  elsif v_kind = 'refund' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select 'credit_note' t, c.id, c.unallocated_amount a from public.credit_notes c where c.invoice_id in (select id from app.coach_invoices(p_business, v_unit)) and c.unallocated_amount > 0
      union all select 'payment', y.id, y.unallocated_amount from public.payments y join public.coach_records k on k.target = y.id where k.business_id = p_business and k.unit = v_unit and k.kind = 'pay' and y.status = 'posted' and y.unallocated_amount > 0 loop
      v_use := least(v_amt, r.a); exit when v_use <= 0; v_amt := v_amt - v_use;
      v_target := (public.record_refund(p_business, x || jsonb_build_object('source_type', r.t, 'source_id', r.id, 'amount', v_use::text, 'notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    end loop;
    if v_amt > 0 then perform app.fail(app.rm(v_amt) || ' given back is more than this student has as credit here. Record this refund by hand.'); end if;

  elsif v_kind = 'expense' then
    if app.uid(x, 'category_id') is null then perform app.fail('Choose the category for "' || coalesce(app.txt(x, 'cat'), 'Other') || '" under Set-up.'); end if;
    if l.expense_from = '' then perform app.fail('Choose where expenses are paid from under Set-up.'); end if;
    v_target := (public.create_expense(p_business, x || jsonb_build_object('notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    if (select approval_status from public.expenses where id = v_target) <> 'approved' then perform app.fail('The expense was not approved.'); end if;
  else perform app.fail('Unknown record.');
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target, n) values (p_business, app.txt(x, 'ref', true), v_unit, v_kind, app.txt(x, 'hash', true), v_target, v_n)
    on conflict (business_id, ref) do update set hash = excluded.hash, n = excluded.n where coach_records.kind = 'size';
  if not found then perform app.fail('This record was already posted.'); end if;
end $$;

-- Brings one package, single lesson or expense in line: takes out what changed, then posts what is missing.
create or replace function app.coach_unit(p_business uuid, l public.coach_link, u jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := app.txt(u, 'unit', true); k public.coach_records; x jsonb; v_gone text[]; y record; i record; v_free numeric;
begin
  select coalesce(array_agg(r.ref), '{}') into v_gone from public.coach_records r where r.business_id = p_business and r.unit = v_unit
    and not exists (select 1 from jsonb_array_elements(u -> 'records') w where w ->> 'ref' = r.ref and w ->> 'hash' = r.hash);
  if cardinality(v_gone) > 0 then
    if exists (select 1 from public.coach_records where business_id = p_business and unit = v_unit and kind in ('end', 'refund') and (ref = any (v_gone) or exists (select 1 from public.coach_records g where g.ref = any (v_gone) and g.business_id = p_business and g.kind <> 'pay'))) then
      perform app.fail('This package was already ended here, and changed in MIY portal after that. Correct it by hand, then leave it out.');
    end if;
    -- the sale itself changed: take everything of it out and start again
    if exists (select 1 from public.coach_records r where r.business_id = p_business and r.ref = any (v_gone) and (r.kind = 'sale' or (r.kind = 'lesson' and exists (select 1 from public.coaching_sessions s where s.id = r.target and s.invoice_id is not null)))) then
      select array_agg(ref) into v_gone from public.coach_records where business_id = p_business and unit = v_unit;
    end if;
    for k in select * from public.coach_records where business_id = p_business and ref = any (v_gone) order by case kind when 'pay' then 1 when 'lesson' then 2 when 'size' then 3 else 4 end, created_at desc loop
      perform app.coach_unpost(p_business, k);
      if k.kind = 'size' and exists (select 1 from public.coach_records where business_id = p_business and unit = v_unit and kind = 'sale' and ref = any (v_gone)) then delete from public.coach_records where business_id = p_business and ref = k.ref; end if;
    end loop;
  end if;
  for x in select * from jsonb_array_elements(u -> 'records') loop
    if not exists (select 1 from public.coach_records where business_id = p_business and ref = x ->> 'ref' and hash = x ->> 'hash') then perform app.coach_post(p_business, l, u, x); end if;
  end loop;
  -- money that came in before the lesson or package was there
  for y in select p.id, p.unallocated_amount, p.payment_date from public.payments p join public.coach_records r on r.target = p.id where r.business_id = p_business and r.unit = v_unit and r.kind = 'pay' and p.status = 'posted' and p.unallocated_amount > 0 order by p.payment_date loop
    v_free := y.unallocated_amount;
    for i in select id, balance, issue_date from app.coach_invoices(p_business, v_unit) where balance > 0 order by coalesce(opening_ref like '%:owed', false) desc, issue_date loop
      exit when v_free <= 0;
      perform app.apply(p_business, 'payment', y.id, 'invoice', i.id, least(v_free, i.balance), greatest(y.payment_date, i.issue_date)); v_free := v_free - least(v_free, i.balance);
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ called by the server, signed in as the owner
-- What is here already: {units: {unit: {h: hash, s: state}}, records: {ref: [unit, hash, target]}}
create or replace function public.coach_state(p_business uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage'); perform app.coach_need(p_business);
  return jsonb_build_object('units', (select coalesce(jsonb_object_agg(unit, jsonb_build_object('h', hash, 's', state)), '{}') from public.coach_units where business_id = p_business),
    'records', (select coalesce(jsonb_object_agg(ref, jsonb_build_array(unit, hash)), '{}') from public.coach_records where business_id = p_business));
end $$;

-- p: {seen, units: [{unit, kind, student, label, hash, old, problem?, data?, records: [...]}]}. Each one on its own: a problem in one never stops the others.
create or replace function public.coach_sync(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link; u jsonb; v_state text; v_msg text; v_seen timestamptz := (p ->> 'seen')::timestamptz; n_ok integer := 0; n_bad integer := 0;
begin
  perform app.need(p_business, 'settings.manage'); l := app.coach_need(p_business);
  if v_seen < l.seen then perform app.fail('Newer records were already read. Try again.'); end if;
  if (select sst_registered from public.business_settings where business_id = p_business) then perform app.fail('SST is switched on here. The link does not work with SST yet, so nothing was posted.'); end if;
  if jsonb_array_length(coalesce(p -> 'units', '[]')) > 50 then perform app.fail('Too many at a time.'); end if;
  update public.coach_link set seen = greatest(seen, v_seen) where business_id = p_business;
  for u in select * from jsonb_array_elements(coalesce(p -> 'units', '[]')) loop
    if exists (select 1 from public.coach_units where business_id = p_business and unit = u ->> 'unit' and state = 'ignored') then continue; end if;
    v_state := 'ok'; v_msg := '';
    if app.txt(u, 'problem') is not null then v_state := 'issue'; v_msg := u ->> 'problem';
    else
      begin
        if u ->> 'kind' = 'student' then perform app.coach_student(p_business, l.coach_id, u -> 'data', u ->> 'hash'); else perform app.coach_unit(p_business, l, u); end if;
      exception when serialization_failure or deadlock_detected then raise;
        when others then v_state := 'issue'; v_msg := case when sqlstate = 'P0001' then sqlerrm else 'This could not be saved (' || sqlstate || ').' end;
      end;
    end if;
    if v_state = 'ok' then n_ok := n_ok + 1; else n_bad := n_bad + 1; end if;
    if v_state = 'ok' and u ->> 'kind' <> 'student' and not exists (select 1 from public.coach_records where business_id = p_business and unit = u ->> 'unit') then delete from public.coach_units where business_id = p_business and unit = u ->> 'unit'; continue; end if;
    insert into public.coach_units (business_id, unit, kind, label, hash, state, message, data) values (p_business, app.txt(u, 'unit', true), u ->> 'kind', left(coalesce(u ->> 'label', ''), 300), coalesce(u ->> 'hash', ''), v_state, left(v_msg, 500), case when v_state = 'issue' then coalesce(u -> 'data', '{}') else '{}' end)
      on conflict (business_id, unit) do update set label = coalesce(nullif(excluded.label, ''), coach_units.label), hash = excluded.hash, state = excluded.state, message = excluded.message, data = excluded.data, updated_at = now();
  end loop;
  return jsonb_build_object('ok', n_ok, 'issues', n_bad);
end $$;

-- The owner's answer in the "Please check" list. p: {unit, action: ignore|retry|same|new}
create or replace function public.coach_decide(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link; k public.coach_units; v_act text := app.txt(p, 'action', true); d jsonb;
begin
  perform app.need(p_business, 'settings.manage'); l := app.coach_need(p_business);
  select * into k from public.coach_units where business_id = p_business and unit = app.txt(p, 'unit', true) for update;
  if not found or k.state = 'ok' then perform app.fail('This was already settled.'); end if;
  if v_act = 'ignore' then update public.coach_units set state = 'ignored', updated_at = now() where business_id = p_business and unit = k.unit;
  elsif v_act = 'retry' then update public.coach_units set state = 'issue', hash = '', updated_at = now() where business_id = p_business and unit = k.unit;
  elsif v_act in ('same', 'new') and k.kind = 'student' and k.state = 'issue' then
    d := k.data;
    if v_act = 'same' then d := d || jsonb_build_object('customer_id', app.txt(d, 'like_id', true));
    elsif app.txt(d, 'phone') is not null and exists (select 1 from public.customers where business_id = p_business and phone_key = right(regexp_replace(d ->> 'phone', '\D', '', 'g'), 9)) then
      d := d || jsonb_build_object('phone', '', 'notes', concat_ws(E'\n', 'Same phone as someone else here: ' || (d ->> 'phone'), app.txt(d, 'notes'))); -- a parent's number, for example
    end if;
    perform app.coach_student(p_business, l.coach_id, d, k.hash);
    update public.coach_units set state = 'ok', message = '', data = '{}', updated_at = now() where business_id = p_business and unit = k.unit;
  else perform app.fail('Unknown answer.'); end if;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'coach\_%' and n.nspname in ('app', 'public') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- >>> 20261226000100_run_the_business.sql
-- Running the business on top of the books: what needs doing, who owes money, what comes next, month end, targets.
-- Nothing here posts by itself. A regular bill is posted through create_expense when a person presses Record.

alter table public.business_settings
  add column if not exists tax_reserve_percent numeric(5,2) not null default 0 check (tax_reserve_percent between 0 and 60),  -- part of this year's profit to keep aside for tax
  add column if not exists reserve_months numeric(3,1) not null default 1 check (reserve_months between 0 and 12);              -- months of running costs to keep in the bank

-- New documents use the green of the logo, unless another colour was chosen. Documents already issued keep theirs.
alter table public.business_settings alter column document_accent set default '#1f5b3a';
update public.business_settings set document_accent = '#1f5b3a' where document_accent = '#14213d';

-- ------------------------------------------------------------------ tables
create table if not exists public.regular_bills (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null check (char_length(name) between 2 and 200),
  category_id uuid not null, activity_id uuid, supplier_id uuid,          -- no activity = the usual one of the category
  amount numeric(14,2) not null check (amount > 0),
  every_months smallint not null default 1 check (every_months in (1, 2, 3, 6, 12)),
  next_due date not null, due_day smallint not null check (due_day between 1 and 31), ends_on date,
  pay text not null default 'bank' check (pay in ('bank', 'owner', 'later')), bank_account_id uuid, method text,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, id),
  check (pay <> 'bank' or (bank_account_id is not null and method is not null)), check (pay <> 'later' or supplier_id is not null),
  foreign key (business_id, category_id) references public.expense_categories (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
-- One line per bill and due date, so that the same bill cannot be recorded twice for one month.
create table if not exists public.regular_bill_runs (
  business_id uuid not null references public.businesses (id),
  bill_id uuid not null, due_date date not null,
  expense_id uuid,                                                          -- empty = skipped
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  primary key (bill_id, due_date),
  foreign key (business_id, bill_id) references public.regular_bills (business_id, id),
  foreign key (business_id, expense_id) references public.expenses (business_id, id)
);
create table if not exists public.monthly_targets (
  business_id uuid not null references public.businesses (id),
  kind text not null check (kind in ('revenue', 'expense')),                -- revenue: one activity, expense: one account
  ref uuid not null, amount numeric(14,2) not null check (amount > 0), updated_at timestamptz not null default now(),
  primary key (business_id, kind, ref)
);
create table if not exists public.customer_reminders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null, amount numeric(14,2) not null check (amount > 0),
  sent_by uuid references public.profiles (id), sent_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references public.customers (business_id, id)
);
create index if not exists customer_reminders_customer on public.customer_reminders (business_id, customer_id, sent_at desc);
create index if not exists regular_bills_next on public.regular_bills (business_id, next_due) where is_active;

do $$ declare t text; begin
  foreach t in array array['regular_bills', 'regular_bill_runs', 'monthly_targets', 'customer_reminders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['regular_bills', 'monthly_targets'] loop
    execute format('create or replace trigger %1$s_touch before update on public.%1$s for each row execute function app.touch()', t);
  end loop;
  create or replace trigger regular_bills_audit after insert or update or delete on public.regular_bills for each row execute function app.audit_row();
  create or replace trigger regular_bills_no_delete before delete on public.regular_bills for each row execute function app.forbid_change();
end $$;
drop policy if exists regular_bills_read on public.regular_bills; create policy regular_bills_read on public.regular_bills for select to authenticated using (business_id in (select app.my_biz('expenses.view')));
drop policy if exists regular_bill_runs_read on public.regular_bill_runs; create policy regular_bill_runs_read on public.regular_bill_runs for select to authenticated using (business_id in (select app.my_biz('expenses.view')));
drop policy if exists monthly_targets_read on public.monthly_targets; create policy monthly_targets_read on public.monthly_targets for select to authenticated using (business_id in (select app.my_biz('finance.view')));
drop policy if exists customer_reminders_read on public.customer_reminders; create policy customer_reminders_read on public.customer_reminders for select to authenticated using (business_id in (select app.my_biz('payments.record')));

-- ------------------------------------------------------------------ regular bills
-- The same day some months later; the 31st becomes the last day of a shorter month and goes back to the 31st afterwards.
create or replace function app.month_add(p_date date, p_months integer, p_day integer) returns date language sql immutable as $$
  select m + least(p_day, extract(day from (m + interval '1 month' - interval '1 day'))::integer) - 1 from (select (date_trunc('month', p_date) + make_interval(months => p_months))::date m) x
$$;
create or replace function public.save_regular_bill(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.regular_bills; v_id uuid := app.uid(p, 'id'); v_due date := app.dt(p, 'next_due');
begin
  perform app.need(p_business, 'expenses.approve');
  if v_id is not null then select * into b from public.regular_bills where id = v_id and business_id = p_business for update; if not found then perform app.fail('Bill not found.'); end if; end if;
  b.name := app.txt(p, 'name', true); b.category_id := app.uid(p, 'category_id', true); b.supplier_id := app.uid(p, 'supplier_id'); b.amount := app.money(p, 'amount');
  b.every_months := coalesce(app.txt(p, 'every_months'), '1')::smallint; b.ends_on := case when app.txt(p, 'ends_on') is not null then app.dt(p, 'ends_on') end; b.pay := coalesce(app.txt(p, 'pay'), 'bank');
  if not exists (select 1 from public.expense_categories where id = b.category_id and business_id = p_business and is_active and not use_purchases) then perform app.fail('Choose a category.'); end if;
  b.activity_id := case when app.txt(p, 'activity_id') is not null then app.act_in(p_business, p) end;
  if b.activity_id is null and (select default_activity_code from public.expense_categories where id = b.category_id) is null then perform app.fail('Choose a business activity.'); end if;
  if b.supplier_id is not null and not exists (select 1 from public.suppliers where id = b.supplier_id and business_id = p_business) then perform app.fail('Choose a supplier from the list.'); end if;
  if b.amount <= 0 then perform app.fail('Enter an amount above zero.'); end if;
  if b.pay = 'bank' then b.bank_account_id := app.uid(p, 'bank_account_id', true); perform app.bank_ledger(p_business, b.bank_account_id); b.method := app.method(p_business, p); else b.bank_account_id := null; b.method := null; end if;
  if b.pay = 'later' and b.supplier_id is null then perform app.fail('Choose the supplier you owe.'); end if;
  if b.ends_on < v_due then perform app.fail('The last date is before the next due date.'); end if;
  if v_id is null then
    if v_due < app.today() - 366 then perform app.fail('The next due date is too long ago.'); end if;
    insert into public.regular_bills (business_id, name, category_id, activity_id, supplier_id, amount, every_months, next_due, due_day, ends_on, pay, bank_account_id, method, created_by)
      values (p_business, b.name, b.category_id, b.activity_id, b.supplier_id, b.amount, b.every_months, v_due, extract(day from v_due), b.ends_on, b.pay, b.bank_account_id, b.method, auth.uid()) returning id into v_id;
  else
    if exists (select 1 from public.regular_bill_runs where bill_id = v_id and due_date >= v_due) then perform app.fail('That date was already recorded or skipped. Choose a later one.'); end if;
    update public.regular_bills set name = b.name, category_id = b.category_id, activity_id = b.activity_id, supplier_id = b.supplier_id, amount = b.amount, every_months = b.every_months, next_due = v_due,
      due_day = case when v_due = next_due then due_day else extract(day from v_due) end, ends_on = b.ends_on, pay = b.pay, bank_account_id = b.bank_account_id, method = b.method, is_active = app.bool(p, 'is_active', true) where id = v_id;
  end if;
  return v_id;
exception when check_violation then perform app.fail('Check the details and try again.'); return null;
end $$;

-- {id, due, date, amount, reference, receipt_path, skip}: posts the expense (or skips this time) and moves the bill to its next date.
create or replace function public.record_regular_bill(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; b public.regular_bills; e jsonb := '{}'; v_next date;
begin
  perform app.need(p_business, 'expenses.create'); perform app.need(p_business, 'expenses.view');
  r := app.idem_begin(p_business, p_key, 'record_regular_bill', p); if r is not null then return r; end if;
  select * into b from public.regular_bills where id = app.uid(p, 'id', true) and business_id = p_business for update;
  if not found or not b.is_active or b.next_due > coalesce(b.ends_on, b.next_due) then perform app.fail('This bill has ended.'); end if;
  if b.next_due <> app.dt(p, 'due') then perform app.fail('This bill was already recorded or skipped for ' || to_char(app.dt(p, 'due'), 'FMDD Mon YYYY') || '.'); end if;
  if not app.bool(p, 'skip') then
    e := public.create_expense(p_business, jsonb_build_object('category_id', b.category_id, 'activity_id', b.activity_id, 'supplier_id', b.supplier_id, 'description', b.name, 'amount', app.money(p, 'amount', b.amount)::text,
      'date', app.dt(p, 'date', least(app.today(), b.next_due)), 'due_date', case when b.pay = 'later' then greatest(b.next_due, app.dt(p, 'date', least(app.today(), b.next_due))) end, 'pay', b.pay, 'bank_account_id', b.bank_account_id, 'method', b.method,
      'reference', app.txt(p, 'reference'), 'receipt_path', app.txt(p, 'receipt_path')), gen_random_uuid());
  end if;
  insert into public.regular_bill_runs (business_id, bill_id, due_date, expense_id, created_by) values (p_business, b.id, b.next_due, (e ->> 'id')::uuid, auth.uid());
  v_next := app.month_add(b.next_due, b.every_months, b.due_day);
  update public.regular_bills set next_due = v_next, is_active = v_next <= coalesce(ends_on, v_next) where id = b.id;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', b.id, 'expense_id', e ->> 'id', 'number', e ->> 'number', 'status', e ->> 'status', 'next_due', v_next));
end $$;

-- Every time a regular bill falls due up to a day. A date that has passed counts as today.
create or replace function app.bills_ahead(p_business uuid, p_to date) returns table (bill_id uuid, name text, amount numeric, due date)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.id, b.name, b.amount, d.due from public.regular_bills b cross join lateral generate_series(0, 60) n cross join lateral (select app.month_add(b.next_due, n * b.every_months, b.due_day) due) d
  where b.business_id = p_business and b.is_active and d.due <= p_to and d.due <= coalesce(b.ends_on, d.due)
$$;

-- ------------------------------------------------------------------ targets, plan settings, reminders
create or replace function public.save_targets(p_business uuid, p jsonb) returns void -- {items: [{kind, ref, amount}]}: an empty or zero amount removes the target
language plpgsql security definer set search_path = public, pg_temp as $$
declare x jsonb; v numeric;
begin
  perform app.need(p_business, 'settings.manage');
  for x in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) loop
    v := app.money(x, 'amount', 0);
    if x ->> 'kind' = 'revenue' then if not exists (select 1 from public.business_activities where id = app.uid(x, 'ref', true) and business_id = p_business) then perform app.fail('Choose a business activity.'); end if;
    elsif x ->> 'kind' = 'expense' then if not exists (select 1 from public.accounts where id = app.uid(x, 'ref', true) and business_id = p_business and report_group = 'operating_expense') then perform app.fail('Choose an expense account.'); end if;
    else perform app.fail('Unknown target.'); end if;
    if v = 0 then delete from public.monthly_targets where business_id = p_business and kind = x ->> 'kind' and ref = app.uid(x, 'ref');
    else insert into public.monthly_targets (business_id, kind, ref, amount) values (p_business, x ->> 'kind', app.uid(x, 'ref'), v) on conflict (business_id, kind, ref) do update set amount = excluded.amount; end if;
  end loop;
  perform app.log(p_business, 'targets.saved', 'business', p_business, p);
end $$;
create or replace function public.save_plan(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage');
  update public.business_settings set tax_reserve_percent = app.money(p, 'tax_reserve_percent', 0), reserve_months = app.money(p, 'reserve_months', 0) where business_id = p_business;
exception when check_violation or numeric_value_out_of_range then perform app.fail('Keep the tax part between 0 and 60 percent, and the reserve between 0 and 12 months.');
end $$;
create or replace function public.log_reminder(p_business uuid, p jsonb) returns void -- a note that a reminder was opened in WhatsApp; the app cannot know whether it was sent
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := app.uid(p, 'customer_id', true);
begin
  perform app.need(p_business, 'payments.record');
  if not exists (select 1 from public.customers where id = v and business_id = p_business) then perform app.fail('Customer not found.'); end if;
  insert into public.customer_reminders (business_id, customer_id, amount, sent_by) values (p_business, v, app.money(p, 'amount'), auth.uid());
exception when check_violation then perform app.fail('There is nothing to remind about.');
end $$;

-- ------------------------------------------------------------------ who owes money
create or replace function public.customers_owing(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t date := app.today();
begin
  perform app.need(p_business, 'payments.record');
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.oldest, q.total desc), '[]') from (
    select c.id, c.name, c.phone, c.is_walk_in, sum(i.balance) total, coalesce(sum(i.balance) filter (where i.due_date < t), 0) overdue, min(i.due_date) oldest, greatest(t - min(i.due_date), 0) days,
      (select max(sent_at) from public.customer_reminders r where r.business_id = p_business and r.customer_id = c.id and (r.sent_at at time zone 'Asia/Kuala_Lumpur')::date >= min(i.issue_date)) reminded_at,
      (select count(*) from public.customer_reminders r where r.business_id = p_business and r.customer_id = c.id and (r.sent_at at time zone 'Asia/Kuala_Lumpur')::date >= min(i.issue_date)) reminders,
      (select coalesce(sum(unallocated_amount), 0) from public.payments where business_id = p_business and customer_id = c.id and kind = 'customer_receipt' and status = 'posted') + (select coalesce(sum(unallocated_amount), 0) from public.credit_notes where business_id = p_business and customer_id = c.id) credit,
      jsonb_agg(jsonb_build_object('id', i.id, 'number', i.invoice_number, 'date', i.issue_date, 'due', i.due_date, 'balance', i.balance, 'total', i.total, 'kind', i.kind, 'activity', a.code,
        'coach_link', exists (select 1 from public.coach_link l where l.business_id = p_business and l.session is not null) and i.kind in ('coaching', 'package') and (i.opening_ref is not null
          or exists (select 1 from public.coach_records k where k.business_id = p_business and k.target = i.id) or exists (select 1 from public.coaching_sessions s join public.coach_records k on k.target = s.id where s.business_id = p_business and s.invoice_id = i.id))) order by i.due_date, i.invoice_number) invoices
    from public.invoices i join public.customers c on c.id = i.customer_id join public.business_activities a on a.id = i.activity_id where i.business_id = p_business and i.balance > 0 group by c.id) q);
end $$;

-- ------------------------------------------------------------------ what comes next
create or replace function public.business_plan(p_business uuid, p_days integer default 91) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t date := app.today(); v_to date := app.today() + least(greatest(p_days, 7), 366); m0 date := date_trunc('month', app.today())::date; v_first date; v_from date; n integer; s public.business_settings;
  v_cash numeric; v_owe numeric; v_sst numeric; v_held numeric; v_dep numeric; v_profit numeric; v_tax numeric; v_avg numeric; v_reg numeric; v_month numeric; v_buf numeric;
begin
  perform app.need(p_business, 'finance.view');
  select * into s from public.business_settings where business_id = p_business;
  select coalesce(sum(x.dr - x.cr), 0) into v_cash from app.sums(p_business, null, t) x join public.bank_accounts b on b.ledger_account_id = x.account_id;
  v_owe := (select coalesce(sum(balance), 0) from public.purchases where business_id = p_business) + (select coalesce(sum(balance), 0) from public.expenses where business_id = p_business);
  select greatest(coalesce(sum(x.cr - x.dr), 0), 0) into v_sst from app.sums(p_business, null, t) x join public.accounts a on a.id = x.account_id where a.system_key = 'sst_payable';
  -- Money already received for lessons still to be given. The unpaid part of a package is not in the bank, so it is not counted.
  select coalesce(sum(greatest(e.net_amount - e.recognised_amount - e.released_amount - i.balance, 0)), 0) into v_held from public.coaching_enrolments e join public.invoices i on i.id = e.invoice_id where e.business_id = p_business;
  v_dep := (select coalesce(sum(unallocated_amount), 0) from public.payments where business_id = p_business and kind = 'customer_receipt') + (select coalesce(sum(unallocated_amount), 0) from public.credit_notes where business_id = p_business);
  v_profit := (app.pl_totals(p_business, app.fy_start(p_business, t), t) ->> 'net_profit')::numeric; v_tax := round(greatest(v_profit, 0) * s.tax_reserve_percent / 100, 2);
  -- Running costs of a normal month: the last three full months (fewer when the books are younger), without depreciation, which is not paid.
  select date_trunc('month', min(transaction_date))::date into v_first from public.journal_entries where business_id = p_business and status in ('posted', 'reversed') and source_type <> 'opening_balance';
  v_from := greatest((m0 - interval '3 months')::date, coalesce(v_first, m0)); n := greatest((extract(year from m0) * 12 + extract(month from m0) - extract(year from v_from) * 12 - extract(month from v_from))::integer, 0);
  select greatest(coalesce(sum(x.dr - x.cr), 0), 0) into v_avg from app.sums(p_business, case when n = 0 then m0 else v_from end, case when n = 0 then t else m0 - 1 end) x join public.accounts a on a.id = x.account_id where a.report_group = 'operating_expense' and a.system_key is distinct from 'depreciation';
  v_avg := round(v_avg / greatest(n, 1), 2);
  select coalesce(sum(round(amount / every_months, 2)), 0) into v_reg from public.regular_bills where business_id = p_business and is_active;
  v_month := greatest(v_avg, v_reg); v_buf := round(v_month * s.reserve_months, 2);
  return jsonb_build_object('today', t, 'to', v_to, 'cash', v_cash, 'owe', v_owe, 'sst', v_sst, 'held', v_held, 'deposits', v_dep, 'profit', v_profit, 'tax', v_tax, 'tax_percent', s.tax_reserve_percent, 'month_cost', v_month, 'regular', v_reg,
    'reserve_months', s.reserve_months, 'buffer', v_buf, 'safe', v_cash - v_owe - v_sst - v_held - v_dep - v_tax - v_buf,
    'overdue_in', (select coalesce(sum(balance), 0) from public.invoices where business_id = p_business and balance > 0 and due_date < t),
    'events', (select coalesce(jsonb_agg(to_jsonb(q) order by q.date, q.amount desc), '[]') from (
      select i.due_date date, 'invoice' kind, i.id, c.name label, i.invoice_number number, i.balance amount from public.invoices i join public.customers c on c.id = i.customer_id where i.business_id = p_business and i.balance > 0 and i.due_date between t and v_to
      union all select greatest(u.due_date, t), 'purchase', u.id, x.name, u.purchase_number, -u.balance from public.purchases u join public.suppliers x on x.id = u.supplier_id where u.business_id = p_business and u.balance > 0 and u.due_date <= v_to
      union all select greatest(coalesce(e.due_date, e.expense_date), t), 'expense', e.id, coalesce(x.name, e.description), e.expense_number, -e.balance from public.expenses e left join public.suppliers x on x.id = e.supplier_id where e.business_id = p_business and e.balance > 0 and coalesce(e.due_date, e.expense_date) <= v_to
      union all select greatest(d.due, t), 'regular', d.bill_id, d.name, '', -d.amount from app.bills_ahead(p_business, v_to) d) q));
end $$;

-- ------------------------------------------------------------------ what needs doing (each part only for people who may do it)
create or replace function public.attention(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t date := app.today(); r jsonb := '{}'; m date := (date_trunc('month', app.today()) - interval '1 month')::date; v_me uuid; fy date := app.fy_start(p_business, app.today());
begin
  perform app.need(p_business, 'dashboard.view');
  if app.can(p_business, 'payments.record') then
    r := r || jsonb_build_object('overdue', (select jsonb_build_object('invoices', count(*), 'customers', count(distinct customer_id), 'total', coalesce(sum(balance), 0), 'days', coalesce(max(t - due_date), 0)) from public.invoices where business_id = p_business and balance > 0 and due_date < t));
  end if;
  if app.can(p_business, 'expenses.view') and app.can(p_business, 'expenses.create') then
    r := r || jsonb_build_object('regular', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'amount', amount, 'due', next_due) order by next_due), '[]') from public.regular_bills where business_id = p_business and is_active and next_due <= t + 7),
      'receipts', (select count(*) from public.expenses where business_id = p_business and approval_status in ('approved', 'pending') and receipt_url is null and expense_date >= greatest(fy, t - 60) and not exists (select 1 from public.coach_records k where k.target = expenses.id)));
  end if;
  if app.can(p_business, 'finance.view') then
    r := r || jsonb_build_object('bills', (select jsonb_build_object('n', count(*), 'total', coalesce(sum(b), 0), 'late', count(*) filter (where due < t)) from (select balance b, due_date due from public.purchases where business_id = p_business and balance > 0
      union all select balance, coalesce(due_date, expense_date) from public.expenses where business_id = p_business and balance > 0) q where due <= t + 7));
  end if;
  if app.can(p_business, 'coaching.view_all') then
    r := r || jsonb_build_object('renew', (select coalesce(jsonb_agg(to_jsonb(q) order by q.left_, q.expiry nulls last), '[]') from (select e.student_id id, c.name, c.phone, e.package_name package, trim_scale(e.purchased_sessions - e.completed_sessions) left_, e.expiry_date expiry
      from public.coaching_enrolments e join public.students s on s.id = e.student_id join public.customers c on c.id = s.customer_id where e.business_id = p_business and e.status = 'active' and s.is_active and (e.purchased_sessions - e.completed_sessions <= 1 or e.expiry_date <= t + 14)
        and not exists (select 1 from public.coaching_enrolments o where o.student_id = e.student_id and o.status = 'active' and o.id <> e.id and o.purchased_sessions - o.completed_sessions > 1 and coalesce(o.expiry_date, t + 99) > t + 14) limit 20) q));
  end if;
  if app.can(p_business, 'coaching.record') then
    if not app.can(p_business, 'coaching.view_all') then v_me := coalesce(app.my_coach_id(p_business), gen_random_uuid()); end if;
    r := r || jsonb_build_object('lessons', (select count(*) from public.coaching_sessions where business_id = p_business and status = 'scheduled' and lesson_date < now() - interval '1 hour' and (v_me is null or coach_id = v_me)));
  end if;
  if app.can(p_business, 'sales.create') then r := r || jsonb_build_object('quotes', (select count(*) from public.sales where business_id = p_business and status = 'quotation' and sale_date <= t - 3)); end if;
  if app.can(p_business, 'banking.reconcile') then r := r || jsonb_build_object('bank', (select count(*) from public.bank_transactions where business_id = p_business and reconciliation_status = 'unmatched')); end if;
  if app.can(p_business, 'periods.manage') then
    r := r || jsonb_build_object('close', (select to_char(m, 'YYYY-MM-DD') where exists (select 1 from public.journal_entries where business_id = p_business and status in ('posted', 'reversed') and transaction_date between m and date_trunc('month', t)::date - 1)
      and not exists (select 1 from public.fiscal_periods where business_id = p_business and period_start = m and status = 'closed')));
  end if;
  if app.is_owner(p_business) then
    r := r || jsonb_build_object('link', (select count(*) from public.coach_units where business_id = p_business and state = 'issue'),
      'setup', (select jsonb_build_object('bank', not exists (select 1 from public.bank_accounts where business_id = p_business and kind = 'bank' and is_active), 'pay', (select payment_instructions = '' from public.business_settings where business_id = p_business),
        'opening', t < fy + 45 and exists (select 1 from public.coach_link where business_id = p_business and session is not null and start_date <= t) and not exists (select 1 from public.invoices where business_id = p_business and opening_ref is not null))));
  end if;
  return r;
end $$;

-- ------------------------------------------------------------------ month end: what is still open in one month
create or replace function public.month_end(p_business uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a date := date_trunc('month', p_month)::date; z date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
begin
  perform app.need(p_business, 'accounting.view');
  return jsonb_build_object('month', a, 'end', z, 'over', z < app.today(), 'closed', exists (select 1 from public.fiscal_periods where business_id = p_business and period_start = a and status = 'closed'),
    'entries', (select count(*) from public.journal_entries where business_id = p_business and status in ('posted', 'reversed') and transaction_date between a and z),
    'expenses', (select count(*) from public.expenses where business_id = p_business and approval_status = 'pending' and expense_date between a and z),
    'journals', (select count(*) from public.journal_entries where business_id = p_business and status in ('draft', 'pending') and transaction_date between a and z),
    'receipts', (select count(*) from public.expenses where business_id = p_business and approval_status = 'approved' and receipt_url is null and expense_date between a and z and not exists (select 1 from public.coach_records k where k.target = expenses.id)),
    'regular', (select count(*) from app.bills_ahead(p_business, z)),
    'lessons', (select count(*) from public.coaching_sessions where business_id = p_business and status = 'scheduled' and lesson_date < now() and (lesson_date at time zone 'Asia/Kuala_Lumpur')::date between a and z),
    'link', (select count(*) from public.coach_units where business_id = p_business and state = 'issue'),
    'banks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.account_name, 'unmatched', (select count(*) from public.bank_transactions x where x.bank_account_id = b.id and x.reconciliation_status = 'unmatched' and x.transaction_date between a and z),
      'lines', (select count(*) from public.bank_transactions x where x.bank_account_id = b.id and x.transaction_date between a and z), 'reconciled', exists (select 1 from public.bank_reconciliations y where y.bank_account_id = b.id and y.status = 'completed' and y.period_end >= z),
      'moved', exists (select 1 from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id where e.business_id = p_business and l.account_id = b.ledger_account_id and e.status in ('posted', 'reversed') and e.transaction_date between a and z)) order by b.account_name), '[]')
      from public.bank_accounts b where b.business_id = p_business and b.kind <> 'cash' and b.is_active),
    'depreciation', (select count(*) from public.fixed_assets f where f.business_id = p_business and f.status = 'in_use' and f.acquired_on <= z and f.accumulated_depreciation < f.cost - f.residual_value and not exists (select 1 from public.depreciation_runs d join public.journal_entries e on e.id = d.journal_entry_id where d.business_id = p_business and d.period_end >= z and e.status = 'posted')),
    'stock', (select coalesce(sum(total_cost), 0) from public.inventory_items where business_id = p_business), 'counted', exists (select 1 from public.stock_counts where business_id = p_business and count_date between a and z + 7),
    'books', (app.books_check(p_business) ->> 'ok')::boolean,
    'result', app.pl_totals(p_business, a, z), 'before', app.pl_totals(p_business, (a - interval '1 month')::date, a - 1));
end $$;

-- ------------------------------------------------------------------ reports
create or replace function public.report_targets(p_business uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a date := date_trunc('month', p_month)::date; z date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
begin
  perform app.need(p_business, 'finance.view');
  return jsonb_build_object('month', a, 'days', z - a + 1, 'gone', greatest(least(app.today(), z) - a + 1, 0), 'rows', (select coalesce(jsonb_agg(to_jsonb(q) order by q.kind desc, q.sort), '[]') from (
    select 'revenue' kind, b.id ref, b.code, b.name, b.sort::text sort, coalesce(g.amount, 0) target, (app.pl_totals(p_business, a, z, b.id) ->> 'revenue')::numeric actual, round((app.pl_totals(p_business, (a - interval '3 months')::date, a - 1, b.id) ->> 'revenue')::numeric / 3, 2) usual
      from public.business_activities b left join public.monthly_targets g on g.business_id = p_business and g.kind = 'revenue' and g.ref = b.id where b.business_id = p_business and not b.is_shared
    union all select 'expense', c.id, c.account_code, c.account_name, c.account_code, coalesce(g.amount, 0), coalesce((select s.dr - s.cr from app.sums(p_business, a, z) s where s.account_id = c.id), 0), round(coalesce((select s.dr - s.cr from app.sums(p_business, (a - interval '3 months')::date, a - 1) s where s.account_id = c.id), 0) / 3, 2)
      from public.accounts c left join public.monthly_targets g on g.business_id = p_business and g.kind = 'expense' and g.ref = c.id where c.business_id = p_business and c.report_group = 'operating_expense' and (c.is_active or g.amount is not null)) q));
end $$;
-- Profit and Loss, twelve months side by side.
create or replace function public.report_months(p_business uuid, p_to date, p_activity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a date := (date_trunc('month', p_to) - interval '11 months')::date;
begin
  perform app.need(p_business, 'reports.view');
  return jsonb_build_object('from', a, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('account_id', q.id, 'code', q.account_code, 'name', q.account_name, 'group', q.report_group, 'months', q.v) order by q.account_code), '[]') from (
    select c.id, c.account_code, c.account_name, c.report_group, (select jsonb_agg(coalesce(x.v, 0) order by n) from generate_series(0, 11) n left join lateral (
        select sum(case when c.report_group in ('cogs', 'operating_expense') then l.debit - l.credit else l.credit - l.debit end) v from public.journal_entry_lines l join public.journal_entries e on e.id = l.journal_entry_id
        where l.account_id = c.id and e.status in ('posted', 'reversed') and e.transaction_date >= (a + make_interval(months => n))::date and e.transaction_date < (a + make_interval(months => n + 1))::date and e.transaction_date <= p_to and (p_activity is null or l.business_activity_id = p_activity)) x on true) v
    from public.accounts c where c.business_id = p_business and c.report_group in ('revenue', 'other_income', 'cogs', 'operating_expense')) q where exists (select 1 from jsonb_array_elements_text(q.v) y where y::numeric <> 0)));
end $$;
-- Sales by customer: invoices of the period less credit notes, before SST. Opening balances are not sales.
create or replace function public.report_customers(p_business uuid, p_from date, p_to date, p_activity uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'reports.view');
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.sales desc, q.name), '[]') from (
    select c.id, c.name, count(*) invoices, sum(i.total - i.tax_amount - coalesce(n.net, 0)) sales, max(i.issue_date) last, sum(i.balance) owes
    from public.invoices i join public.customers c on c.id = i.customer_id left join lateral (select sum(ci.net) net from public.credit_note_items ci join public.credit_notes cn on cn.id = ci.credit_note_id where cn.invoice_id = i.id) n on true
    where i.business_id = p_business and i.status <> 'void' and i.opening_paid is null and i.issue_date between p_from and p_to and (p_activity is null or i.activity_id = p_activity) group by c.id) q);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'app' and p.proname in ('month_add', 'bills_ahead'))
    or (n.nspname = 'public' and p.proname in ('save_regular_bill', 'record_regular_bill', 'save_targets', 'save_plan', 'log_reminder', 'customers_owing', 'business_plan', 'attention', 'month_end', 'report_targets', 'report_months', 'report_customers')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated, service_role', f.sig); end if; -- each one checks permissions itself
  end loop;
end $$;

-- >>> 20270101000100_coach_drawings.sql
-- MIY portal link: what the owner takes as own pay there ("My pay") comes in as an owner drawing.
-- Only the three functions below change: the same as in 20261225000100_coach_link.sql, plus the kind 'drawing'.
alter table public.coach_records drop constraint coach_records_kind_check;
alter table public.coach_records add constraint coach_records_kind_check check (kind in ('student', 'sale', 'size', 'lesson', 'pay', 'end', 'refund', 'expense', 'drawing'));

create or replace function app.coach_unpost(p_business uuid, k public.coach_records) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_why text := 'Changed in MIY portal';
begin
  if k.kind = 'pay' then perform app.void_payment(p_business, k.target, (select payment_date from public.payments where id = k.target), v_why);
  elsif k.kind = 'expense' then perform app.void_expense(p_business, k.target, (select expense_date from public.expenses where id = k.target), v_why);
  elsif k.kind = 'drawing' then -- reversed here by hand already: nothing is left to take out
    if exists (select 1 from public.journal_entries where id = k.target and status = 'posted') then perform app.reverse(k.target, (select transaction_date from public.journal_entries where id = k.target), v_why); end if;
  elsif k.kind = 'sale' then perform app.void_invoice(p_business, k.target, (select issue_date from public.invoices where id = k.target), v_why);
  elsif k.kind = 'lesson' then
    select * into s from public.coaching_sessions where id = k.target for update;
    if s.invoice_id is not null then perform app.void_invoice(p_business, s.invoice_id, (select issue_date from public.invoices where id = s.invoice_id), v_why);
    elsif s.enrolment_id is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed here.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date, v_why); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - s.units, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'cancelled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  elsif k.kind <> 'size' then perform app.fail('Ended packages and refunds are changed by hand.');
  end if;
  if k.kind <> 'size' then delete from public.coach_records where business_id = p_business and ref = k.ref; end if;
end $$;

create or replace function app.coach_post(p_business uuid, l public.coach_link, u jsonb, x jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := u ->> 'unit'; v_kind text := x ->> 'kind'; v_date date := app.dt(x, 'date', app.today()); v_act uuid := app.act(p_business, 'COACH'); v_st public.students; v_target uuid; v_n numeric := 0; v_lines jsonb; v_pk uuid; e public.coaching_enrolments; v_type text := coalesce(app.txt(x, 'type'), 'private');
  v_at timestamptz; v_amt numeric; v_left numeric; v_keep numeric; v_credit numeric; r record; v_use numeric; v_allocs jsonb := '[]'; v_name text := left(app.txt(x, 'name'), 120);
begin
  if v_date < l.start_date then perform app.fail('Dated before ' || to_char(l.start_date, 'FMDD Mon YYYY') || ', the first day of these books. Enter it by hand if it belongs here.'); end if;
  if v_date > app.today() then perform app.fail('The date is in the future.'); end if;
  if v_kind not in ('expense', 'drawing') then
    select s.* into v_st from public.students s join public.coach_records k on k.target = s.id where k.business_id = p_business and k.ref = 'student:' || (u ->> 'student');
    if not found then perform app.fail('The student is not linked yet.'); end if;
    if app.bool(u, 'old') and not exists (select 1 from app.coach_invoices(p_business, v_unit)) then perform app.fail('Add the opening balances first (Import from MIY portal): this began before ' || to_char(l.start_date, 'FMDD Mon YYYY') || '.'); end if;
  end if;

  if v_kind = 'sale' then
    v_n := app.qty(x, 'size');
    v_lines := app.price_lines(p_business, jsonb_build_array(jsonb_build_object('description', v_name || ' (' || trim_scale(v_n) || case when v_n = 1 then ' session)' else ' sessions)' end, 'quantity', '1', 'unit_price', x ->> 'price',
      'activity_id', v_act, 'account_id', app.acc(p_business, 'unearned_coaching'), 'tax_applies', 'coaching')), 0, v_date);
    v_target := app.make_invoice(p_business, v_st.customer_id, v_act, 'package', v_date, null, v_lines, 'From MIY portal');
    select id into v_pk from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
    if v_pk is null then -- a package that is not in the price list here: a hidden one stands in for it
      insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'From MIY portal', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
      select id into v_pk from public.coaching_packages where business_id = p_business and package_name = 'From MIY portal';
    end if;
    insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, paid_sessions, net_amount, recognition_policy)
      values (p_business, v_st.id, v_pk, l.coach_id, v_target, v_name, v_type, v_date, case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end, v_n, v_n, app.sum_of(v_lines, 'net'), (select coaching_recognition from public.business_settings where business_id = p_business));

  elsif v_kind = 'size' then -- lessons added to or taken from a package; n = in total since it was sold (or since the opening balance)
    v_n := (x ->> 'n')::numeric; e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_left := e.purchased_sessions + v_n - coalesce((select n from public.coach_records where business_id = p_business and ref = x ->> 'ref'), 0);
    if v_left < e.completed_sessions or v_left <= 0 or (v_left = e.completed_sessions and e.recognised_amount + e.released_amount < e.net_amount) then perform app.fail('No lessons are left after this change. End the package in MIY portal instead.'); end if;
    update public.coaching_enrolments set paid_sessions = coalesce(paid_sessions, purchased_sessions), purchased_sessions = v_left, status = case when v_left > completed_sessions then 'active' else 'completed' end where id = e.id;

  elsif v_kind = 'lesson' then
    if l.coach_id is null then perform app.fail('Choose the coach of these lessons under Set-up.'); end if;
    v_at := ((v_date::text || ' ' || coalesce(app.txt(x, 'time'), '00:00'))::timestamp at time zone 'Asia/Kuala_Lumpur');
    if x ->> 'mode' = 'package' then e := app.coach_enrolment(p_business, v_unit); if e.id is null then perform app.fail('The package of this lesson is not here.'); end if; end if;
    insert into public.coaching_sessions (business_id, student_id, coach_id, enrolment_id, activity_id, lesson_type, location, lesson_date, duration, fee, units, created_by)
      values (p_business, v_st.id, l.coach_id, e.id, v_act, v_type, left(coalesce(app.txt(x, 'place'), ''), 120), v_at, least(greatest(app.qty(x, 'mins', 60)::integer, 15), 720), case when x ->> 'mode' = 'fee' then app.money(x, 'fee') else 0 end, app.qty(x, 'units', 1), auth.uid()) returning id into v_target;
    perform app.earn_lesson(v_target, v_date, null);
    update public.coaching_sessions set status = case when app.bool(x, 'noshow') then 'no_show' else 'completed' end, completed_at = now() where id = v_target;

  elsif v_kind = 'pay' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select id, balance from app.coach_invoices(p_business, v_unit) where balance > 0 and issue_date <= v_date order by coalesce(opening_ref like '%:owed', false) desc, issue_date, created_at loop
      v_use := least(v_amt, r.balance); exit when v_use <= 0; v_amt := v_amt - v_use; v_allocs := v_allocs || jsonb_build_object('invoice_id', r.id, 'amount', v_use::text);
    end loop;
    v_target := app.receive(p_business, v_st.customer_id, v_date, x || '{"notes":"From MIY portal"}', v_allocs, v_act);

  elsif v_kind = 'end' then -- stopped early: price = what the package costs in the end
    e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_credit := app.money(x, 'was') - app.money(x, 'price'); v_left := e.net_amount - e.recognised_amount - e.released_amount; v_target := e.id;
    if v_credit < 0 then perform app.fail('More was kept than the package price. Add the difference by hand.'); end if;
    if v_credit > 0 then perform app.make_credit_note(p_business, e.invoice_id, v_date, 'Stopped early (MIY portal)', jsonb_build_array(jsonb_build_object('invoice_item_id', (select id from public.invoice_items where invoice_id = e.invoice_id limit 1), 'amount', v_credit::text)), false); end if;
    v_keep := v_left - v_credit; -- below zero: less was kept than the lessons already counted as income
    if v_keep <> 0 then perform app.post(p_business, v_date, 'package_end', e.id, 'Package ended: ' || e.package_name, null, v_act, jsonb_build_array(app.ln(app.acc(p_business, 'unearned_coaching'), greatest(v_keep, 0), greatest(-v_keep, 0)), app.ln(app.acc(p_business, 'rev_coaching'), greatest(-v_keep, 0), greatest(v_keep, 0)))); end if;
    update public.coaching_enrolments set recognised_amount = recognised_amount + v_keep, released_amount = released_amount + v_credit, status = 'cancelled' where id = e.id;

  elsif v_kind = 'refund' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select 'credit_note' t, c.id, c.unallocated_amount a from public.credit_notes c where c.invoice_id in (select id from app.coach_invoices(p_business, v_unit)) and c.unallocated_amount > 0
      union all select 'payment', y.id, y.unallocated_amount from public.payments y join public.coach_records k on k.target = y.id where k.business_id = p_business and k.unit = v_unit and k.kind = 'pay' and y.status = 'posted' and y.unallocated_amount > 0 loop
      v_use := least(v_amt, r.a); exit when v_use <= 0; v_amt := v_amt - v_use;
      v_target := (public.record_refund(p_business, x || jsonb_build_object('source_type', r.t, 'source_id', r.id, 'amount', v_use::text, 'notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    end loop;
    if v_amt > 0 then perform app.fail(app.rm(v_amt) || ' given back is more than this student has as credit here. Record this refund by hand.'); end if;

  elsif v_kind = 'expense' then
    if app.uid(x, 'category_id') is null then perform app.fail('Choose the category for "' || coalesce(app.txt(x, 'cat'), 'Other') || '" under Set-up.'); end if;
    if l.expense_from = '' then perform app.fail('Choose where expenses are paid from under Set-up.'); end if;
    v_target := (public.create_expense(p_business, x || jsonb_build_object('notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    if (select approval_status from public.expenses where id = v_target) <> 'approved' then perform app.fail('The expense was not approved.'); end if;
  elsif v_kind = 'drawing' then -- the owner's own pay: out of the bank, never an expense
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose in MIY portal which account the money came from.'); end if;
    v_target := (public.record_transaction(p_business, jsonb_build_object('type', 'drawing', 'date', v_date, 'amount', x ->> 'amount', 'bank_account_id', x ->> 'bank_account_id', 'description', x ->> 'description', 'reference', 'MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
  else perform app.fail('Unknown record.');
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target, n) values (p_business, app.txt(x, 'ref', true), v_unit, v_kind, app.txt(x, 'hash', true), v_target, v_n)
    on conflict (business_id, ref) do update set hash = excluded.hash, n = excluded.n where coach_records.kind = 'size';
  if not found then perform app.fail('This record was already posted.'); end if;
end $$;

-- 'drawings' tells the server that this update is in place
create or replace function public.coach_state(p_business uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage'); perform app.coach_need(p_business);
  return jsonb_build_object('drawings', true, 'units', (select coalesce(jsonb_object_agg(unit, jsonb_build_object('h', hash, 's', state)), '{}') from public.coach_units where business_id = p_business),
    'records', (select coalesce(jsonb_object_agg(ref, jsonb_build_array(unit, hash)), '{}') from public.coach_records where business_id = p_business));
end $$;
