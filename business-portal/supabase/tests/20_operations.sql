-- Everything between the acceptance scenarios: deposits, refunds, returns, voids, part deliveries, stock, assets, tax, closed months.
create function test.rpc(p_fn text, p jsonb, p_key uuid default gen_random_uuid()) returns jsonb language plpgsql as $$ declare r jsonb; begin execute format('select to_jsonb(public.%I($1, $2, $3))', p_fn) into r using test.biz(), p, p_key; return r; end $$;
create function test.set(p_fn text, p jsonb) returns text language plpgsql as $$ declare r text; begin execute format('select public.%I($1, $2)::text', p_fn) into r using test.biz(), p; return trim(both '"' from r); end $$;
create function test.call(p_fn text, p jsonb, p_key text default 'gen_random_uuid()') returns text language sql as $$ select format('select public.%I(%L::uuid, %L::jsonb, %s)', p_fn, test.biz(), p, p_key) $$;
create function test.inv(p_id text) returns public.invoices language sql security definer as $$ select i from public.invoices i where id = p_id::uuid $$;
create function test.jrn(p_type text, p_source text) returns text language sql as $$ select test.id(format('select id from public.journal_entries where source_type = %L and source_id = %L and status = ''posted'' and reversal_of is null order by created_at desc limit 1', p_type, p_source)) $$;
-- The tests share one business that already has stock, so FIFO is switched on past the lock, as the database owner.
create function test.force_fifo() returns void language plpgsql security definer as $$ begin set local session_replication_role = replica; update public.business_settings set costing_method = 'fifo' where business_id = test.biz(); set local session_replication_role = origin; end $$;
grant execute on all functions in schema test to authenticated, anon, service_role;

begin;
select test.as('owner');
do $$ declare r jsonb; a text; c text; d text; k uuid := gen_random_uuid(); c0 numeric; c1 numeric; begin
  perform test.set('save_settings', '{"costing_method":"fifo"}'); perform test.eq('cost method changes while there is no stock', test.id('select costing_method from public.business_settings'), 'fifo'); perform test.set('save_settings', '{"costing_method":"weighted_average"}');
  -- ---------------------------------------------------------------- deposit, use, refund
  r := test.rpc('receive_payment', jsonb_build_object('customer_id', test.cust('Beng'), 'activity_id', 'COACH', 'amount', '300', 'method', 'cash', 'bank_account_id', test.bank())); a := r ->> 'id';
  perform test.eq('deposit is a liability', test.bal('customer_deposits'), -300.00); perform test.eq('deposit is not income', test.pl('revenue'), 0.00);
  r := public.create_coaching_invoice(test.biz(), jsonb_build_object('customer_id', test.cust('Beng'), 'items', '[{"description":"Clinic","quantity":"2","unit_price":"100"}]'::jsonb), k); c := r ->> 'id';
  perform test.eq('same key returns the same invoice', public.create_coaching_invoice(test.biz(), jsonb_build_object('customer_id', test.cust('Beng'), 'items', '[{"description":"Clinic","quantity":"2","unit_price":"100"}]'::jsonb), k) ->> 'id', c);
  perform test.no('same key with other content', test.call('create_coaching_invoice', jsonb_build_object('customer_id', test.cust('Beng'), 'items', '[{"description":"Clinic","quantity":"3","unit_price":"100"}]'::jsonb), format('%L::uuid', k)));
  perform test.no('use more deposit than there is', test.call('apply_credit', jsonb_build_object('source_type', 'payment', 'source_id', a, 'document_type', 'invoice', 'document_id', c, 'amount', '301')));
  perform test.rpc('apply_credit', jsonb_build_object('source_type', 'payment', 'source_id', a, 'document_type', 'invoice', 'document_id', c, 'amount', '200'));
  perform test.eq('deposit pays the invoice', (test.inv(c)).status, 'paid'); perform test.books('deposit used');
  perform test.no('refund more than is left', test.call('record_refund', jsonb_build_object('source_type', 'payment', 'source_id', a, 'amount', '100.01', 'method', 'cash', 'bank_account_id', test.bank())));
  perform test.rpc('record_refund', jsonb_build_object('source_type', 'payment', 'source_id', a, 'amount', '100', 'method', 'cash', 'bank_account_id', test.bank()));
  perform test.eq('deposit refunded', test.bal('customer_deposits'), 0.00); perform test.eq('bank keeps 200', test.bankbal(), 10200.00); perform test.books('refund');
  perform test.no('pay an invoice twice', test.call('receive_payment', jsonb_build_object('customer_id', test.cust('Beng'), 'amount', '1', 'method', 'cash', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', c, 'amount', '1')))));
  perform test.no('another customer''s invoice', test.call('receive_payment', jsonb_build_object('customer_id', test.cust('Ahmad'), 'amount', '1', 'method', 'cash', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', c, 'amount', '1')))));
  perform test.no('negative payment', test.call('receive_payment', jsonb_build_object('customer_id', test.cust('Ahmad'), 'activity_id', 'COACH', 'amount', '-5', 'method', 'cash', 'bank_account_id', test.bank())));
  perform test.no('three decimals', test.call('receive_payment', jsonb_build_object('customer_id', test.cust('Ahmad'), 'activity_id', 'COACH', 'amount', '5.005', 'method', 'cash', 'bank_account_id', test.bank())));
  -- credit note on a paid invoice becomes customer credit, then is refunded
  r := test.rpc('create_credit_note', jsonb_build_object('invoice_id', c, 'reason', 'Half cancelled', 'items', jsonb_build_array(jsonb_build_object('invoice_item_id', test.id('select id from public.invoice_items where invoice_id=''' || c || ''''), 'quantity', '1')))); d := r ->> 'id';
  perform test.eq('credit note lowers revenue', test.pl('revenue', 'COACH'), 100.00); perform test.eq('credit is owed back', test.bal('customer_deposits'), -100.00); perform test.books('credit note');
  perform test.rpc('record_refund', jsonb_build_object('source_type', 'credit_note', 'source_id', d, 'amount', '100', 'method', 'cash', 'bank_account_id', test.bank())); perform test.books('credit note refund');
  perform test.no('credit more than was invoiced', test.call('create_credit_note', jsonb_build_object('invoice_id', c, 'reason', 'x', 'items', jsonb_build_array(jsonb_build_object('invoice_item_id', test.id('select id from public.invoice_items where invoice_id=''' || c || ''''), 'quantity', '2')))));
  r := test.rpc('create_debit_note', jsonb_build_object('invoice_id', c, 'reason', 'Range balls', 'amount', '20')); perform test.eq('debit note raises revenue', test.pl('revenue', 'COACH'), 120.00); perform test.books('debit note');

  -- ---------------------------------------------------------------- purchases in parts, supplier money, returns
  r := test.rpc('create_purchase', jsonb_build_object('supplier_id', test.supp('Golf'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '3', 'unit_cost', '1000', 'tax_amount', '1')))); a := r ->> 'id';
  c := test.id('select id from public.purchase_items where purchase_id=''' || a || '''');
  perform test.eq('an order alone changes nothing', test.bal('inventory_new') + test.bal('ap'), 0.00);
  perform test.rpc('update_purchase', jsonb_build_object('purchase_id', a, 'action', 'receive', 'items', jsonb_build_array(jsonb_build_object('purchase_item_id', c, 'quantity', '2'))));
  perform test.eq('two of three arrive', test.bal('inventory_new'), 2000.67); perform test.eq('owed for two', test.bal('ap'), -2000.67); perform test.books('part delivery');
  perform test.no('receive more than ordered', test.call('update_purchase', jsonb_build_object('purchase_id', a, 'action', 'receive', 'items', jsonb_build_array(jsonb_build_object('purchase_item_id', c, 'quantity', '2')))));
  perform test.rpc('update_purchase', jsonb_build_object('purchase_id', a, 'action', 'receive')); perform test.eq('cents land exactly', test.bal('inventory_new'), 3001.00);
  perform test.rpc('pay_supplier', jsonb_build_object('supplier_id', test.supp('Golf'), 'amount', '3100', 'method', 'bank_transfer', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('document_type', 'purchase', 'document_id', a, 'amount', '3001'))));
  perform test.eq('bill paid', test.bal('ap'), 0.00); perform test.eq('overpaid part is an asset', test.bal('supplier_prepay'), 99.00); perform test.books('supplier payment');
  r := test.rpc('return_purchase', jsonb_build_object('purchase_id', a, 'reason', 'Cracked head', 'items', jsonb_build_array(jsonb_build_object('purchase_item_id', c, 'quantity', '1')))); d := r ->> 'id';
  perform test.eq('returned at purchase cost', test.bal('supplier_prepay'), 1099.33); perform test.books('purchase return');
  perform test.rpc('record_refund', jsonb_build_object('source_type', 'purchase_return', 'source_id', d, 'amount', '1000', 'method', 'bank_transfer', 'bank_account_id', test.bank())); perform test.books('supplier refund');

  -- ---------------------------------------------------------------- weighted average, sale, return to stock, void
  perform test.rpc('adjust_stock', jsonb_build_object('kind', 'in', 'product_id', test.prod('DRV-X'), 'quantity', '2', 'unit_cost', '700', 'reason', 'Found'));
  c0 := test.bal('inventory_new'); -- 4 drivers
  r := test.rpc('create_sale', jsonb_build_object('customer_id', test.cust('Beng'), 'discount', '100', 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '2', 'unit_price', '1500')))); a := r ->> 'id'; c := r ->> 'invoice_id';
  perform test.eq('two at average cost', c0 - test.bal('inventory_new'), round(c0 / 2, 2)); perform test.eq('sale after discount', (test.inv(c)).total, 2900.00); perform test.books('sale');
  perform test.no('sell more than there is', test.call('create_sale', jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '3', 'unit_price', '1500')))), 'stock');
  c1 := test.bal('inventory_new');
  r := test.rpc('create_credit_note', jsonb_build_object('invoice_id', c, 'reason', 'Returned', 'restock', true, 'items', jsonb_build_array(jsonb_build_object('invoice_item_id', test.id('select id from public.invoice_items where invoice_id=''' || c || ''''), 'quantity', '1'))));
  perform test.eq('half the invoice is credited', (test.inv(c)).balance, 1450.00); perform test.eq('stock is back at its cost', test.bal('inventory_new') - c1, round(c0 / 4, 2)); perform test.books('return to stock');
  r := test.rpc('create_sale', jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_price', '1500')), 'payments', test.pay(500))); c := r ->> 'invoice_id'; c1 := test.bal('inventory_new');
  perform test.no('void an invoice with money on it', test.call('reverse_transaction', jsonb_build_object('journal_id', test.jrn('invoice', c), 'reason', 'Mistake')), 'payment');
  d := test.id('select payment_id from public.payment_allocations where document_id=''' || c || '''');
  perform test.rpc('reverse_transaction', jsonb_build_object('journal_id', test.id('select journal_entry_id from public.payments where id=''' || d || ''''), 'reason', 'Bounced'));
  perform test.eq('bounced payment reopens the invoice', (test.inv(c)).balance, 1500.00);
  perform test.rpc('reverse_transaction', jsonb_build_object('journal_id', test.jrn('invoice', c), 'reason', 'Mistake')); perform test.eq('voided', (test.inv(c)).status, 'void'); perform test.books('voided sale');

  -- ---------------------------------------------------------------- order reserves a used club; quotation does nothing
  perform test.rpc('create_purchase', jsonb_build_object('supplier_id', test.supp('Pak'), 'receive_now', true, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('USED-IRON'), 'quantity', '1', 'unit_cost', '400', 'serial_number', 'SN-9', 'condition', 'fair')), 'payments', '[]'::jsonb));
  d := test.id('select id from public.inventory_items where serial_number=''SN-9''');
  r := test.rpc('create_sale', jsonb_build_object('stage', 'quotation', 'customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('USED-IRON'), 'inventory_item_id', d, 'quantity', '1', 'unit_price', '700')))); a := r ->> 'id';
  perform test.eq('quoted club stays available', test.id('select status from public.inventory_items where id=''' || d || ''''), 'available');
  perform test.rpc('update_sale', jsonb_build_object('sale_id', a, 'action', 'order')); perform test.eq('ordered club is reserved', test.id('select status from public.inventory_items where id=''' || d || ''''), 'reserved');
  perform test.no('reserved club to someone else', test.call('create_sale', jsonb_build_object('customer_id', test.cust('Ahmad'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('USED-IRON'), 'inventory_item_id', d, 'quantity', '1', 'unit_price', '900')))));
  perform test.rpc('update_sale', jsonb_build_object('sale_id', a, 'action', 'invoice', 'payments', test.pay(700))); perform test.eq('order invoiced', test.pl('gross_profit', 'PRE'), 300.00); perform test.books('order to invoice');
  perform test.no('invoice an order twice', test.call('update_sale', jsonb_build_object('sale_id', a, 'action', 'invoice')));

  -- ---------------------------------------------------------------- stock movements
  a := test.set('save_inventory_setup', '{"what":"location","name":"Range shop"}'); d := test.id('select id from public.inventory_locations where is_default'); c0 := test.bal('inventory_new');
  a := test.id('select id from public.inventory_locations where location_name=''Range shop''');
  perform test.rpc('transfer_stock', jsonb_build_object('product_id', test.prod('DRV-X'), 'from_location_id', d, 'to_location_id', a, 'quantity', '1')); perform test.eq('moving stock changes no value', test.bal('inventory_new'), c0); perform test.books('transfer');
  perform test.no('move more than there is', test.call('transfer_stock', jsonb_build_object('product_id', test.prod('DRV-X'), 'from_location_id', d, 'to_location_id', a, 'quantity', '50')));
  perform test.rpc('record_stock_count', jsonb_build_object('location_id', a, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'counted', '0')))); perform test.eq('count writes off what is missing', test.bal('inventory_new') < c0, true); perform test.books('stock count');
  perform test.rpc('record_stock_count', jsonb_build_object('location_id', d, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'counted', '5')))); perform test.books('count gain');
  perform test.rpc('adjust_stock', jsonb_build_object('kind', 'write_off', 'product_id', test.prod('DRV-X'), 'quantity', '5', 'reason', 'Flood')); perform test.eq('all written off, no value left', test.bal('inventory_new'), 0.00); perform test.books('write off');
  -- first in, first out
  perform test.no('change the cost method once there has been stock', format('select public.save_settings(%L, %L)', test.biz(), '{"costing_method":"fifo"}'), 'before you have stock');
  perform test.set('save_settings', '{"costing_method":"weighted_average","invoice_due_days":"14"}'); -- saving the same method again is no change
  perform test.force_fifo();
  perform test.rpc('adjust_stock', jsonb_build_object('kind', 'in', 'product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_cost', '100', 'reason', 'a', 'date', test.today() - 2)); perform test.rpc('adjust_stock', jsonb_build_object('kind', 'in', 'product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_cost', '900', 'reason', 'b'));
  perform test.rpc('create_sale', jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_price', '1500')))); perform test.eq('FIFO sells the RM100 one first', test.bal('inventory_new'), 900.00); perform test.books('fifo');
end $$;
commit;

begin;
select test.as('owner');
do $$ declare r jsonb; a text; s text; e text; l text; c0 numeric; co text; begin
  -- ---------------------------------------------------------------- lessons and packages
  co := test.id('select id from public.coaches limit 1'); s := test.set('save_student', jsonb_build_object('name', 'Nadia New', 'phone', '0133334444', 'coach_id', co)); s := test.id('select s.id from public.students s join public.customers c on c.id=s.customer_id where c.name=''Nadia New''');
  r := test.rpc('sell_package', jsonb_build_object('student_id', s, 'package_id', test.id('select id from public.coaching_packages where package_name=''5 lessons'''), 'payments', test.pay(1225))); e := r ->> 'id'; c0 := test.pl('revenue', 'COACH');
  r := test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(s), 'coach_id', co, 'use_package', true, 'enrolment_id', e, 'lesson_type', 'private', 'lesson_at', now() + interval '2 days')); l := test.id('select id from public.coaching_sessions where enrolment_id=''' || e || '''');
  perform test.eq('a booked lesson earns nothing', test.pl('revenue', 'COACH'), c0);
  perform test.no('complete a lesson in the future', test.call('update_lesson', jsonb_build_object('session_id', l, 'action', 'complete')));
  perform test.no('reschedule needs a reason or time', test.call('update_lesson', jsonb_build_object('session_id', l, 'action', 'reschedule')));
  perform test.rpc('update_lesson', jsonb_build_object('session_id', l, 'action', 'reschedule', 'new_at', now() - interval '3 hours', 'reason', 'Rain'));
  perform test.rpc('update_lesson', jsonb_build_object('session_id', l, 'action', 'complete')); perform test.eq('one of five earned', test.pl('revenue', 'COACH') - c0, 245.00); perform test.books('lesson done');
  perform test.no('complete it twice', test.call('update_lesson', jsonb_build_object('session_id', l, 'action', 'complete')));
  perform test.rpc('update_lesson', jsonb_build_object('session_id', l, 'action', 'reopen', 'reason', 'Wrong day')); perform test.eq('reopened: income taken back', test.pl('revenue', 'COACH'), c0); perform test.books('lesson reopened');
  perform test.rpc('update_lesson', jsonb_build_object('session_id', l, 'action', 'no_show', 'charge', true, 'reason', 'Did not come')); perform test.eq('charged no-show uses a session', test.pl('revenue', 'COACH') - c0, 245.00);
  for i in 1..4 loop perform test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(s), 'coach_id', co, 'use_package', true, 'enrolment_id', e, 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour' * i, 'completed', true)); end loop;
  perform test.eq('all five earn exactly the price', test.pl('revenue', 'COACH') - c0, 1225.00); perform test.eq('package is finished', test.id('select status from public.coaching_enrolments where id=''' || e || ''''), 'completed'); perform test.books('package used up');
  perform test.no('a sixth lesson', test.call('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(s), 'coach_id', co, 'use_package', true, 'enrolment_id', e, 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour', 'completed', true)));
  -- expired package: rest becomes income. refunded package: credit note
  r := test.rpc('sell_package', jsonb_build_object('student_id', s, 'package_id', test.id('select id from public.coaching_packages where package_name=''5 lessons''')));
  perform test.rpc('end_package', jsonb_build_object('enrolment_id', r ->> 'id', 'mode', 'expire', 'reason', 'Expired')); perform test.eq('expired value is income', test.bal('unearned_coaching'), 0.00); perform test.books('package expired');
  r := test.rpc('sell_package', jsonb_build_object('student_id', s, 'package_id', test.id('select id from public.coaching_packages where package_name=''10 lessons'''), 'payments', test.pay(2200))); c0 := test.pl('revenue', 'COACH');
  perform test.rpc('end_package', jsonb_build_object('enrolment_id', r ->> 'id', 'mode', 'refund', 'refund_amount', '2000', 'reason', 'Moving away')); perform test.eq('RM200 kept as income', test.pl('revenue', 'COACH') - c0, 200.00); perform test.eq('RM2,000 owed back', test.bal('customer_deposits'), -2000.00); perform test.books('package refunded');
  -- single paid lesson with a group
  r := test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(s), 'coach_id', co, 'fee', '250', 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour', 'completed', true, 'payments', test.pay(250))); perform test.books('single lesson');
  r := test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(s), 'coach_id', co, 'fee', '250', 'lesson_type', 'private', 'lesson_at', now() + interval '1 day')); l := test.id('select id from public.coaching_sessions where status=''scheduled'' order by created_at desc limit 1');
  perform test.rpc('update_lesson', jsonb_build_object('session_id', l, 'action', 'cancel', 'reason', 'Sick')); perform test.eq('cancelled is recorded', test.id('select status from public.coaching_sessions where id=''' || l || ''''), 'cancelled'); perform test.books('cancelled lesson');
  perform test.rpc('receive_payment', jsonb_build_object('customer_id', test.cust('Nadia'), 'activity_id', 'COACH', 'amount', '100', 'method', 'cash', 'bank_account_id', test.cash()));
end $$;
commit;

begin;
select test.as('owner');
do $$ declare r jsonb; a text; b text; c0 numeric; m date := (date_trunc('month', test.today()) - interval '1 month')::date; begin
  -- ---------------------------------------------------------------- expenses: approval, owner paid, pay later, void
  perform test.set('save_settings', '{"expense_approval_required":true}');
  perform test.as('sales'); r := test.rpc('create_expense', jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Petrol'''), 'activity_id', 'PRE', 'description', 'Pick-up trip', 'amount', '80', 'pay', 'owner')); a := r ->> 'id';
  perform test.eq('waits for approval', test.id('select approval_status from public.expenses where id=''' || a || ''''), 'pending'); perform test.eq('nothing posted yet', test.pl('expenses', 'PRE'), 0.00);
  perform test.no('staff cannot approve', test.call('decide_expense', jsonb_build_object('id', a, 'approve', true)));
  perform test.as('owner'); perform test.rpc('decide_expense', jsonb_build_object('id', a, 'approve', true)); perform test.eq('approved and posted', test.pl('expenses', 'PRE'), 80.00); perform test.books('approved expense');
  perform test.no('approve twice', test.call('decide_expense', jsonb_build_object('id', a, 'approve', true)));
  r := test.rpc('create_expense', jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Repairs'''), 'supplier_id', test.supp('Pak'), 'description', 'Net repair', 'amount', '120', 'pay', 'later', 'activity_id', 'COACH')); a := r ->> 'id';
  if test.id('select approval_status from public.expenses where id=''' || a || '''') = 'pending' then perform test.rpc('decide_expense', jsonb_build_object('id', a, 'approve', true)); end if;
  perform test.rpc('pay_supplier', jsonb_build_object('supplier_id', test.supp('Pak'), 'amount', '120', 'method', 'cash', 'bank_account_id', test.cash(), 'allocations', jsonb_build_array(jsonb_build_object('document_type', 'expense', 'document_id', a, 'amount', '120')))); perform test.eq('bill paid', test.id('select payment_status from public.expenses where id=''' || a || ''''), 'paid'); perform test.books('bill paid later');
  perform test.set('save_settings', '{"expense_approval_required":false}');
  r := test.rpc('create_expense', jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Petrol'''), 'activity_id', 'PRE', 'description', 'Wrong', 'amount', '10', 'pay', 'bank', 'method', 'cash', 'bank_account_id', test.bank())); c0 := test.bankbal();
  perform test.rpc('reverse_transaction', jsonb_build_object('journal_id', test.id('select journal_entry_id from public.expenses where id=''' || (r ->> 'id') || ''''), 'reason', 'Wrong')); perform test.eq('voided expense gives the money back', test.bankbal(), c0 + 10); perform test.books('voided expense');

  -- ---------------------------------------------------------------- owner money, transfers, assets
  perform test.rpc('record_transaction', jsonb_build_object('type', 'capital', 'amount', '5000', 'bank_account_id', test.bank())); perform test.rpc('record_transaction', jsonb_build_object('type', 'transfer', 'amount', '200', 'fee', '1', 'bank_account_id', test.bank(), 'to_bank_account_id', test.cash()));
  perform test.rpc('record_transaction', jsonb_build_object('type', 'income', 'amount', '12.34', 'bank_account_id', test.bank(), 'activity_id', 'GEN', 'account_id', test.id('select id from public.accounts where report_group=''other_income'' limit 1'))); perform test.books('money movements');
  perform test.no('transfer to the same account', test.call('record_transaction', jsonb_build_object('type', 'transfer', 'amount', '1', 'bank_account_id', test.bank(), 'to_bank_account_id', test.bank())));
  r := test.rpc('add_asset', jsonb_build_object('name', 'Launch monitor', 'account', 'equipment', 'activity_id', 'COACH', 'date', m - 40, 'cost', '1200', 'residual_value', '0', 'useful_life_months', '12', 'pay', 'bank', 'bank_account_id', test.bank())); a := r ->> 'id';
  c0 := test.pl('expenses', 'COACH'); perform test.rpc('run_depreciation', jsonb_build_object('month', m)); perform test.eq('RM100 a month', mod(test.pl('expenses', 'COACH') - c0, 100), 0.00); perform test.eq('depreciation is charged', test.pl('expenses', 'COACH') > c0, true); perform test.books('depreciation');
  perform test.no('same month twice', test.call('run_depreciation', jsonb_build_object('month', m)));
  perform test.rpc('dispose_asset', jsonb_build_object('id', a, 'proceeds', '900', 'bank_account_id', test.bank())); perform test.eq('nothing left of the asset', test.bal('accum_dep'), 0.00); perform test.books('disposal');

  -- ---------------------------------------------------------------- manual journals
  perform test.no('manual journal to receivables', test.call('create_journal', jsonb_build_object('date', test.today(), 'description', 'x', 'activity_id', 'GEN', 'lines', jsonb_build_array(jsonb_build_object('account_id', test.id('select id from public.accounts where system_key=''ar'''), 'debit', '5'), jsonb_build_object('account_id', test.id('select id from public.accounts where system_key=''owner_capital'''), 'credit', '5')))));
  perform test.as('accountant'); r := test.rpc('create_journal', jsonb_build_object('date', test.today(), 'description', 'Accrual', 'activity_id', 'GEN', 'lines', jsonb_build_array(jsonb_build_object('account_id', test.id('select id from public.accounts where account_code=''6900'''), 'debit', '55.55'), jsonb_build_object('account_id', test.id('select id from public.accounts where system_key=''owner_capital'''), 'credit', '55.55'))));
  perform test.eq('journal made', r ? 'id', true); perform test.as('owner');
  if test.id('select status from public.journal_entries where id=''' || (r ->> 'id') || '''') = 'pending' then perform test.rpc('decide_journal', jsonb_build_object('id', r ->> 'id', 'approve', true)); end if; perform test.books('manual journal');

  -- ---------------------------------------------------------------- closed month
  perform test.set('set_period_status', jsonb_build_object('month', m, 'close', true));
  perform test.no('post into a closed month', test.call('record_transaction', jsonb_build_object('type', 'drawing', 'amount', '5', 'date', m + 3, 'bank_account_id', test.bank())), 'closed');
  perform test.set('set_period_status', jsonb_build_object('month', m, 'close', false, 'reason', 'Late bill')); perform test.rpc('record_transaction', jsonb_build_object('type', 'drawing', 'amount', '5', 'date', m + 3, 'bank_account_id', test.bank()));
  perform test.no('post into the future', test.call('record_transaction', jsonb_build_object('type', 'drawing', 'amount', '5', 'date', test.today() + 5, 'bank_account_id', test.bank())));

  -- ---------------------------------------------------------------- SST only when switched on, with dates
  perform test.set('save_tax_code', jsonb_build_object('code', 'SV8', 'description', 'Service tax', 'tax_type', 'service_tax', 'rate', '8', 'effective_from', test.today() - 5)); perform test.set('save_tax_rule', jsonb_build_object('applies_to', 'coaching', 'tax_code', 'SV8', 'effective_from', test.today() - 5, 'verified_note', 'Test only'));
  r := public.create_coaching_invoice(test.biz(), jsonb_build_object('customer_id', test.cust('Beng'), 'items', '[{"description":"Clinic","quantity":"1","unit_price":"100"}]'::jsonb), gen_random_uuid()); perform test.eq('not registered: no tax', (test.inv(r ->> 'id')).tax_amount, 0.00);
  perform test.no('switch SST on without a number', format('select public.save_settings(%L, %L)', test.biz(), '{"sst_registered":true}'));
  perform test.set('save_business', test.id('select to_jsonb(b) from public.businesses b')::jsonb || '{"sst_number":"W10-1808-12345678"}'); perform test.set('save_settings', '{"sst_registered":true}');
  r := public.create_coaching_invoice(test.biz(), jsonb_build_object('customer_id', test.cust('Beng'), 'items', '[{"description":"Clinic","quantity":"1","unit_price":"100"}]'::jsonb), gen_random_uuid()); perform test.eq('registered: RM8 tax', (test.inv(r ->> 'id')).tax_amount, 8.00); perform test.eq('tax is owed, not income', test.bal('sst_payable'), -8.00); a := r ->> 'id';
  r := public.create_coaching_invoice(test.biz(), jsonb_build_object('customer_id', test.cust('Beng'), 'date', test.today() - 10, 'items', '[{"description":"Clinic","quantity":"1","unit_price":"100"}]'::jsonb), gen_random_uuid()); perform test.eq('before the start date: no tax', (test.inv(r ->> 'id')).tax_amount, 0.00);
  perform test.rpc('record_transaction', jsonb_build_object('type', 'sst_payment', 'amount', '8', 'bank_account_id', test.bank())); perform test.eq('tax paid', test.bal('sst_payable'), 0.00); perform test.books('sst');

  -- ---------------------------------------------------------------- e-Invoice records can never be made "valid" here
  r := test.rpc('prepare_einvoice', jsonb_build_object('kind', 'invoice', 'id', a)); b := r ->> 'id'; perform test.eq('prepared only', test.id('select validation_status from public.einvoice_documents where id=''' || b || ''''), 'pending');
  perform test.no('mark valid by hand', format('select public.update_einvoice(%L, %L)', test.biz(), jsonb_build_object('id', b, 'action', 'valid')));
  perform test.throws('authority update is server only', format('select public.einvoice_authority_update(%L, ''valid'', ''x'', now(), ''{}'')', b));
end $$;
do $$ declare b uuid := test.biz(); f date := '2026-01-01'; t date := test.today(); r jsonb; x text; begin -- every report runs and ties together
  r := public.report_trial_balance(b, t); perform test.eq('trial balance', r ->> 'debit', r ->> 'credit');
  perform test.eq('balance sheet', (public.report_balance_sheet(b, t) ->> 'difference')::numeric, 0.00);
  r := public.report_cash_flow(b, '2025-01-01', t); perform test.eq('cash flow ends at the cash balance', (r ->> 'closing')::numeric, (select sum(l.debit - l.credit) from public.journal_entry_lines l join public.bank_accounts k on k.ledger_account_id = l.account_id));
  r := public.report_equity(b, f, t); perform test.eq('equity statement = balance sheet', (r ->> 'closing')::numeric, (public.report_balance_sheet(b, t) ->> 'equity')::numeric);
  perform test.eq('receivables ageing = ledger', (public.report_ageing(b, 'receivable') ->> 'total')::numeric, test.bal('ar')); perform test.eq('payables ageing = ledger', (public.report_ageing(b, 'payable') ->> 'total')::numeric, -test.bal('ap'));
  perform test.eq('stock report = ledger', (public.report_inventory(b) ->> 'value')::numeric, test.bal('inventory_new') + test.bal('inventory_preloved'));
  foreach x in array array['coach', 'student', 'location', 'lesson_type', 'month'] loop perform public.report_coaching(b, f, t, x); end loop;
  perform public.report_tax(b, f, t); r := public.report_statement(b, 'customer', test.cust('Beng')::uuid, f, t);
  perform test.eq('customer statement = open balance', (r ->> 'closing')::numeric, (select sum(balance) from public.invoices where customer_id = test.cust('Beng')::uuid) - (select coalesce(sum(unallocated_amount), 0) from public.payments where customer_id = test.cust('Beng')::uuid) - (select coalesce(sum(unallocated_amount), 0) from public.credit_notes where customer_id = test.cust('Beng')::uuid));
  r := public.report_statement(b, 'supplier', test.supp('Golf')::uuid, f, t); perform test.eq('supplier statement', (r ->> 'closing')::numeric, (select sum(balance) from public.purchases where supplier_id = test.supp('Golf')::uuid) - (select coalesce(sum(unallocated_amount), 0) from public.payments where supplier_id = test.supp('Golf')::uuid) - (select coalesce(sum(unallocated_amount), 0) from public.purchase_returns where supplier_id = test.supp('Golf')::uuid));
  r := public.dashboard(b, date_trunc('month', t)::date, t); perform test.eq('dashboard = profit and loss', (r -> 'finance' -> 'period' ->> 'net_profit'), (public.report_profit_loss(b, date_trunc('month', t)::date, t) -> 'totals' ->> 'net_profit'));
end $$;
commit;
-- Even the database owner cannot rewrite history
do $$ begin
  perform test.throws('edit a posted line', 'update public.journal_entry_lines set debit = debit + 1 where debit > 0'); perform test.throws('delete a posted entry', 'delete from public.journal_entries where status = ''posted'''); perform test.throws('delete an invoice', 'delete from public.invoices');
  perform test.throws('edit the audit log', 'update public.audit_logs set action = ''x'''); perform test.throws('delete the audit log', 'delete from public.audit_logs');
end $$;
