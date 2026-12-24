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
