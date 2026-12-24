-- The acceptance scenarios of the specification (1-6 and 8-13; 7 and 14 also run in the browser test).
begin;
select test.as('owner');
do $$ declare r jsonb; v_inv text; v_item text; v_j text; n int; x numeric; v_enr text; v_line text; r2 jsonb; c0 numeric; e0 numeric; b uuid := test.biz(); begin
  -- TEST 1 coaching invoice RM250, paid
  r := public.create_coaching_invoice(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'items', '[{"description":"Private lesson","quantity":"1","unit_price":"250"}]'::jsonb), test.k());
  perform test.eq('T1 invoice raises receivable', test.bal('ar'), 250.00); perform test.eq('T1 coaching revenue', test.bal('rev_coaching'), -250.00);
  perform public.receive_payment(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'amount', '250', 'method', 'duitnow_qr', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', r ->> 'id', 'amount', '250'))), test.k());
  perform test.eq('T1 receivable cleared', test.bal('ar'), 0.00); perform test.eq('T1 bank up by 250', test.bankbal(), 10250.00);
  perform test.eq('T1 invoice paid', (select status from public.invoices where id = (r ->> 'id')::uuid), 'paid'); perform test.books('T1');

  -- TEST 2 buy at 1,000, sell at 1,500
  perform public.create_purchase(b, jsonb_build_object('supplier_id', test.supp('Golf'), 'receive_now', true, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_cost', '1000')), 'payments', test.pay(1000)), test.k());
  perform test.eq('T2 stock value', test.bal('inventory_new'), 1000.00); perform test.eq('T2 supplier paid', test.bal('ap'), 0.00);
  r := public.create_sale(b, jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_price', '1500')), 'payments', test.pay(1500)), test.k());
  perform test.eq('T2 gross profit RM500', test.pl('gross_profit', 'NEW'), 500.00); perform test.eq('T2 stock is gone', test.bal('inventory_new'), 0.00); perform test.books('T2');

  -- TEST 3 preloved 500 + 50 refurbishment, sold at 800
  perform public.create_purchase(b, jsonb_build_object('supplier_id', test.supp('Pak'), 'receive_now', true, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('USED-IRON'), 'quantity', '1', 'unit_cost', '500', 'serial_number', 'SN-1', 'condition', 'good', 'seller_name', 'Pak Man')), 'payments', test.pay(500)), test.k());
  v_item := test.id('select id from public.inventory_items where serial_number = ''SN-1''');
  perform public.create_expense(b, jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Refurbishment'''), 'inventory_item_id', v_item, 'description', 'New grips', 'amount', '50', 'pay', 'bank', 'method', 'cash', 'bank_account_id', test.bank()), test.k());
  perform test.eq('T3 item cost 550', (select total_cost from public.inventory_items where id = v_item::uuid), 550.00); perform test.eq('T3 ledger stock 550', test.bal('inventory_preloved'), 550.00);
  perform public.create_sale(b, jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('USED-IRON'), 'inventory_item_id', v_item, 'quantity', '1', 'unit_price', '800')), 'payments', test.pay(800)), test.k());
  perform test.eq('T3 gross profit RM250', test.pl('gross_profit', 'PRE'), 250.00); perform test.eq('T3 item is sold', (select status from public.inventory_items where id = v_item::uuid), 'sold'); perform test.books('T3');

  -- TEST 4 petrol RM100 under coaching
  c0 := test.pl('net_profit', 'NEW');
  perform public.create_expense(b, jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Petrol'''), 'activity_id', 'COACH', 'description', 'Petrol to range', 'amount', '100', 'pay', 'bank', 'method', 'card', 'bank_account_id', test.bank()), test.k());
  perform test.eq('T4 expense in coaching', test.pl('expenses', 'COACH'), 100.00); perform test.eq('T4 not in new equipment', test.pl('net_profit', 'NEW'), c0);
  perform test.eq('T4 petrol line in the report', (select (y ->> 'amount')::numeric from jsonb_array_elements(public.report_profit_loss(b, '2026-01-01', test.today(), (select id from public.business_activities where code = 'COACH')) -> 'rows') y where y ->> 'name' = 'Petrol'), 100.00);

  -- TEST 5 drawing RM500
  c0 := test.bankbal(); e0 := test.pl('net_profit');
  perform public.record_transaction(b, jsonb_build_object('type', 'drawing', 'amount', '500', 'bank_account_id', test.bank()), test.k());
  perform test.eq('T5 cash down', test.bankbal(), c0 - 500); perform test.eq('T5 profit unchanged', test.pl('net_profit'), e0); perform test.eq('T5 equity down', test.bal('owner_drawings'), 500.00);
  perform test.eq('T5 balance sheet balances', (public.report_balance_sheet(b, test.today()) ->> 'difference')::numeric, 0.00);

  -- TEST 6 part payment
  r := public.create_coaching_invoice(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'items', '[{"description":"Programme","quantity":"1","unit_price":"1000"}]'::jsonb, 'payments', test.pay(400)), test.k());
  perform test.eq('T6 RM600 outstanding', (select balance from public.invoices where id = (r ->> 'id')::uuid), 600.00); perform test.eq('T6 partial', (select status from public.invoices where id = (r ->> 'id')::uuid), 'partial'); perform test.books('T6'); v_inv := r ->> 'id';

  -- TEST 8 and 9 consolidated and single-activity P&L
  r := public.report_activities(b, '2026-01-01', test.today());
  perform test.eq('T8 consolidated revenue', (r -> 'total' ->> 'revenue')::numeric, 3550.00);
  perform test.eq('T8 activities add up to the total', (select sum((y ->> 'net_profit')::numeric) from jsonb_array_elements(r -> 'rows') y), (r -> 'total' ->> 'net_profit')::numeric);
  perform test.eq('T9 coaching revenue only', test.pl('revenue', 'COACH'), 1250.00);
  perform test.eq('T9 no trading accounts', (select count(*) from jsonb_array_elements(public.report_profit_loss(b, '2026-01-01', test.today(), (select id from public.business_activities where code = 'COACH')) -> 'rows') y where y ->> 'code' in ('4100', '4200', '5000', '5100')), 0::bigint);

  -- TEST 10 reversal
  v_j := test.id('select id from public.journal_entries where source_type = ''owner_drawing''');
  r := public.reverse_transaction(b, jsonb_build_object('journal_id', v_j, 'reason', 'Entered twice'), test.k());
  perform test.eq('T10 original kept', (select status from public.journal_entries where id = v_j::uuid), 'reversed'); perform test.eq('T10 original lines intact', (select sum(debit) from public.journal_entry_lines where journal_entry_id = v_j::uuid), 500.00);
  perform test.eq('T10 reversal recorded', (select reversal_of::text from public.journal_entries where id = (r ->> 'reversed_by')::uuid), v_j); perform test.eq('T10 drawings back to zero', test.bal('owner_drawings'), 0.00);
  perform test.throws('T10 cannot reverse twice', format('select public.reverse_transaction(%L, %L, gen_random_uuid())', b, jsonb_build_object('journal_id', v_j, 'reason', 'again')));

  -- TEST 11 bank statement
  c0 := test.id('select count(*) from public.journal_entries')::numeric;
  r2 := jsonb_build_object('bank_account_id', test.bank(), 'file_name', 'jan.csv', 'rows', jsonb_build_array(jsonb_build_object('date', test.today(), 'description', 'DUITNOW AHMAD', 'credit', '250', 'debit', ''), jsonb_build_object('date', test.today(), 'description', 'PETRONAS', 'debit', '100'), jsonb_build_object('date', test.today(), 'description', 'SERVICE FEE', 'debit', '2')));
  r := public.import_statement(b, r2, test.k()); perform test.eq('T11 three new lines', (r ->> 'new')::int, 3);
  r := public.import_statement(b, r2, test.k()); perform test.eq('T11 same file again adds nothing', (r ->> 'new')::int, 0);
  perform test.eq('T11 import posts nothing', test.id('select count(*) from public.journal_entries')::numeric, c0);
  perform test.eq('T11 suggests the RM250 receipt', (select count(*) from public.bank_suggestions(b, test.bank()::uuid) s where s.amount = 250), 1::bigint);
  for v_line, v_item in select s.journal_line_id, s.bank_transaction_id from public.bank_suggestions(b, test.bank()::uuid) s where s.amount in (250, -100) loop perform public.match_bank(b, jsonb_build_object('bank_transaction_id', v_item, 'line_ids', jsonb_build_array(v_line))); end loop;
  perform test.eq('T11 matching posts nothing', test.id('select count(*) from public.journal_entries')::numeric, c0);
  v_item := test.id('select id from public.bank_transactions where description = ''SERVICE FEE''');
  perform test.throws('T11 cannot finish with unmatched lines', format('select public.complete_reconciliation(%L, %L, gen_random_uuid())', b, jsonb_build_object('bank_account_id', test.bank(), 'period_start', '2026-01-01', 'period_end', test.today(), 'statement_balance', '10148')));
  perform public.record_bank_line(b, jsonb_build_object('bank_transaction_id', v_item, 'account_id', test.id('select id from public.accounts where system_key=''bank_charges'''), 'activity_id', 'GEN'), test.k());
  perform test.throws('T11 a line is recorded once', format('select public.record_bank_line(%L, %L, gen_random_uuid())', b, jsonb_build_object('bank_transaction_id', v_item, 'account_id', test.id('select id from public.accounts where system_key=''bank_charges'''), 'activity_id', 'GEN')));
  perform test.throws('T11 wrong balance refused', format('select public.complete_reconciliation(%L, %L, gen_random_uuid())', b, jsonb_build_object('bank_account_id', test.bank(), 'period_start', '2026-01-01', 'period_end', test.today(), 'statement_balance', '10149')));
  perform public.complete_reconciliation(b, jsonb_build_object('bank_account_id', test.bank(), 'period_start', '2026-01-01', 'period_end', test.today(), 'statement_balance', '10148'), test.k());
  perform test.eq('T11 reconciled = ledger - outstanding', (select ledger_balance - (select sum((o ->> 'amount')::numeric) from jsonb_array_elements(outstanding_items) o) from public.bank_reconciliations), 10148.00);
  perform test.throws('T11 reconciled entry is protected', format('select public.reverse_transaction(%L, %L, gen_random_uuid())', b, jsonb_build_object('journal_id', test.id('select id from public.journal_entries where source_type=''bank_entry'''), 'reason', 'x')));

  -- TEST 12 unbalanced journal
  perform test.throws('T12 unbalanced journal refused', format('select public.create_journal(%L, %L, gen_random_uuid())', b, jsonb_build_object('date', test.today(), 'description', 'bad', 'activity_id', 'GEN', 'lines', jsonb_build_array(jsonb_build_object('account_id', test.id('select id from public.accounts where account_code=''6900'''), 'debit', '100'), jsonb_build_object('account_id', test.id('select id from public.accounts where account_code=''3000'''), 'credit', '99.99')))), 'P0001');

  -- TEST 13 package money is a liability first
  c0 := test.pl('revenue', 'COACH');
  perform public.save_student(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'coach_id', test.id('select id from public.coaches limit 1')));
  r := public.sell_package(b, jsonb_build_object('student_id', test.id('select id from public.students limit 1'), 'package_id', test.id('select id from public.coaching_packages where package_name=''10 lessons'''), 'payments', test.pay(2200)), test.k()); v_enr := r ->> 'id';
  perform test.eq('T13 liability RM2,200', test.bal('unearned_coaching'), -2200.00); perform test.eq('T13 no revenue yet', test.pl('revenue', 'COACH'), c0);
  perform public.create_lesson(b, jsonb_build_object('student_ids', jsonb_build_array(test.id('select id from public.students limit 1')), 'coach_id', test.id('select id from public.coaches limit 1'), 'use_package', true, 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour', 'completed', true), test.k());
  perform test.eq('T13 one lesson earns RM220', test.pl('revenue', 'COACH'), c0 + 220); perform test.eq('T13 liability RM1,980', test.bal('unearned_coaching'), -1980.00); perform test.books('T13');
exception when syntax_error then raise; end $$;
commit;
