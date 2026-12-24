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
