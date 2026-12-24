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
