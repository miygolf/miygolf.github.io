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
