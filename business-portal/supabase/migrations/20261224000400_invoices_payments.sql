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
