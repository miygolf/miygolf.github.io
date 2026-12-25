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
