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
