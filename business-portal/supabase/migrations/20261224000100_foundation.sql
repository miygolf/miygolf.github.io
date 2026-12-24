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
