-- Regular bills, the cash plan, who owes money, the to-do list, month end, targets and the reports that go with them.
create function test.rpc(p_fn text, p jsonb, p_key uuid default gen_random_uuid()) returns jsonb language plpgsql as $$ declare r jsonb; begin execute format('select to_jsonb(public.%I($1, $2, $3))', p_fn) into r using test.biz(), p, p_key; return r; end $$;
create function test.cat(p text) returns text language sql as $$ select test.id(format('select id from public.expense_categories where name = %L', p)) $$;
create function test.actid(p text) returns text language sql as $$ select test.id(format('select id from public.business_activities where code = %L', p)) $$;
grant execute on all functions in schema test to authenticated, anon, service_role;

begin; select test.as('owner');
do $$ begin -- the 31st: last day of short months, and back to the 31st
  perform test.reset();
  perform test.eq('31 Jan + 1 month', app.month_add('2027-01-31', 1, 31), date '2027-02-28'); perform test.eq('28 Feb + 1 month, day 31', app.month_add('2027-02-28', 1, 31), date '2027-03-31');
  perform test.eq('leap year', app.month_add('2028-01-31', 1, 31), date '2028-02-29'); perform test.eq('over the year end', app.month_add('2026-11-15', 3, 15), date '2027-02-15'); perform test.eq('yearly', app.month_add('2028-02-29', 12, 29), date '2029-02-28');
end $$; rollback;

begin; select test.as('owner');
do $$ declare b uuid := test.biz(); t date := test.today(); r jsonb; r2 jsonb; v text; k uuid := gen_random_uuid(); n0 numeric; begin
  -- ---------------- regular bills
  perform test.no('bill without a name', format('select public.save_regular_bill(%L, %L)', b, jsonb_build_object('category_id', test.cat('Phone'), 'amount', '159', 'next_due', t, 'pay', 'owner')), 'name');
  perform test.no('bill paid later needs a supplier', format('select public.save_regular_bill(%L, %L)', b, jsonb_build_object('name', 'Phone plan', 'category_id', test.cat('Phone'), 'amount', '159', 'next_due', t, 'pay', 'later')), 'supplier');
  perform test.no('bill from no account', format('select public.save_regular_bill(%L, %L)', b, jsonb_build_object('name', 'Phone plan', 'category_id', test.cat('Phone'), 'amount', '159', 'next_due', t, 'pay', 'bank')), 'bank account');
  perform test.no('stock is not a regular bill', format('select public.save_regular_bill(%L, %L)', b, jsonb_build_object('name', 'Balls', 'category_id', test.cat('Product acquisition'), 'amount', '1', 'next_due', t, 'pay', 'owner')), 'category');
  v := public.save_regular_bill(b, jsonb_build_object('name', 'Phone plan', 'category_id', test.cat('Phone'), 'amount', '159', 'every_months', '1', 'next_due', t, 'pay', 'bank', 'bank_account_id', test.bank(), 'method', 'card'));
  n0 := test.bankbal();
  r := test.rpc('record_regular_bill', jsonb_build_object('id', v, 'due', t, 'amount', '161.50'), k); r2 := test.rpc('record_regular_bill', jsonb_build_object('id', v, 'due', t, 'amount', '161.50'), k);
  perform test.eq('double tap gives the same answer', r2 - 'duplicate', r); perform test.eq('posted once, with the amount of this month', test.bankbal(), n0 - 161.50); perform test.eq('expense approved', r ->> 'status', 'approved');
end $$; rollback;

begin; select test.as('owner');
do $$ declare b uuid := test.biz(); t date := test.today(); m0 date := date_trunc('month', test.today()); r jsonb; v text; n0 numeric; dr text; begin
  v := public.save_regular_bill(b, jsonb_build_object('name', 'Phone plan', 'category_id', test.cat('Phone'), 'amount', '159', 'next_due', t, 'pay', 'bank', 'bank_account_id', test.bank(), 'method', 'card'));
  r := test.rpc('record_regular_bill', jsonb_build_object('id', v, 'due', t)); n0 := test.bankbal();
  perform test.eq('next date: same day next month, or its last day', (select extract(month from next_due)::int from public.regular_bills where id = v::uuid), extract(month from m0 + interval '1 month')::int);
  perform test.no('the same month again', format('select public.record_regular_bill(%L, %L, gen_random_uuid())', b, jsonb_build_object('id', v, 'due', t)), 'already recorded');
  perform test.no('moving the bill back over a recorded date', format('select public.save_regular_bill(%L, %L)', b, jsonb_build_object('id', v, 'name', 'Phone plan', 'category_id', test.cat('Phone'), 'amount', '159', 'next_due', t, 'pay', 'owner', 'is_active', true)), 'already recorded');
  r := test.rpc('record_regular_bill', jsonb_build_object('id', v, 'due', (select next_due from public.regular_bills where id = v::uuid), 'skip', true)); perform test.eq('skipping posts nothing', test.bankbal(), n0); perform test.eq('skip has no expense', r ->> 'expense_id', null::text);
  dr := public.save_regular_bill(b, jsonb_build_object('name', 'Old lease', 'category_id', test.cat('Phone'), 'amount', '10', 'next_due', t, 'ends_on', t + 5, 'pay', 'owner'));
  perform test.rpc('record_regular_bill', jsonb_build_object('id', dr, 'due', t)); perform test.eq('ends after the last one', (select is_active from public.regular_bills where id = dr::uuid), false);
  perform test.no('an ended bill', format('select public.record_regular_bill(%L, %L, gen_random_uuid())', b, jsonb_build_object('id', dr, 'due', t + 31)), 'ended');
end $$; rollback;

-- ---------------- the plan, figure by figure
begin; select test.as('owner');
do $$ declare b uuid := test.biz(); t date := test.today(); r jsonb; st text; pk text; v text; x jsonb; c text; begin
  perform public.save_student(b, jsonb_build_object('customer_id', test.cust('Ahmad'))); st := test.id('select id from public.students limit 1'); pk := test.id('select id from public.coaching_packages where package_name = ''10 lessons'''); c := test.id('select id from public.coaches limit 1');
  -- package 2,000, 1,500 paid; one lesson given (200 earned). Received for lessons still to give: 1,800 unearned - 500 unpaid = 1,300
  x := test.rpc('sell_package', jsonb_build_object('student_id', st, 'package_id', pk, 'price', '2000', 'date', t, 'due_date', t + 10, 'payments', test.pay(1500)));
  perform test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(st), 'coach_id', c, 'use_package', true, 'enrolment_id', x ->> 'id', 'lesson_type', 'private', 'lesson_at', now() - interval '2 hours', 'completed', true));
  -- stock bought for 3,000 on credit, due in 20 days; one sold for 1,500 (cost 1,000), 600 paid, rest due in 7 days
  perform test.rpc('create_purchase', jsonb_build_object('supplier_id', test.supp('Golf'), 'date', t, 'due_date', t + 20, 'receive_now', true, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '3', 'unit_cost', '1000'))));
  perform test.rpc('create_sale', jsonb_build_object('stage', 'invoice', 'customer_id', test.cust('Beng'), 'date', t, 'due_date', t + 7, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_price', '1500')), 'payments', test.pay(600)));
  perform test.rpc('receive_payment', jsonb_build_object('customer_id', test.cust('Beng'), 'activity_id', 'NEW', 'amount', '100', 'method', 'cash', 'bank_account_id', test.bank())); -- a deposit
  v := public.save_regular_bill(b, jsonb_build_object('name', 'Range rent', 'category_id', test.cat('Driving range'), 'amount', '300', 'next_due', t + 1, 'pay', 'owner'));
  perform public.save_plan(b, '{"tax_reserve_percent":"10","reserve_months":"2"}');
  r := public.business_plan(b, 25);
  perform test.eq('cash', (r ->> 'cash')::numeric, 10000 + 1500 + 600 + 100.00); perform test.eq('bills to pay', (r ->> 'owe')::numeric, 3000.00); perform test.eq('received for lessons to give', (r ->> 'held')::numeric, 1300.00); perform test.eq('deposits', (r ->> 'deposits')::numeric, 100.00);
  perform test.eq('profit of the year: 200 + 1,500 - 1,000', (r ->> 'profit')::numeric, 700.00); perform test.eq('tax part', (r ->> 'tax')::numeric, 70.00); perform test.eq('month cost is the regular bills when no month is full', (r ->> 'month_cost')::numeric, 300.00); perform test.eq('two months kept', (r ->> 'buffer')::numeric, 600.00);
  perform test.eq('safe to take out', (r ->> 'safe')::numeric, 12200 - 3000 - 1300 - 100 - 70 - 600.00);
  perform test.eq('money in ahead', (select sum((e ->> 'amount')::numeric) from jsonb_array_elements(r -> 'events') e where (e ->> 'amount')::numeric > 0), 500 + 900.00);
  perform test.eq('money out ahead', (select sum((e ->> 'amount')::numeric) from jsonb_array_elements(r -> 'events') e where (e ->> 'amount')::numeric < 0), -3000 - 300.00);
  perform test.eq('nothing is overdue', (r ->> 'overdue_in')::numeric, 0::numeric);
  perform test.eq('the plan posts nothing', (select count(*) from public.expenses), 0::bigint);
  perform test.no('too much tax', format('select public.save_plan(%L, ''{"tax_reserve_percent":"61"}'')', b), 'between'); perform test.no('huge number', format('select public.save_plan(%L, ''{"tax_reserve_percent":"6100000"}'')', b), 'between');
  -- who owes money
  r := public.customers_owing(b); perform test.eq('two people owe', jsonb_array_length(r), 2); select e into x from jsonb_array_elements(r) e where e ->> 'name' like 'Beng%';
  perform test.eq('Beng owes', (x ->> 'total')::numeric, 900.00); perform test.eq('Beng has a deposit', (x ->> 'credit')::numeric, 100.00); perform test.eq('not from the coach portal', (x -> 'invoices' -> 0 ->> 'coach_link')::boolean, false); perform test.eq('no reminder yet', x ->> 'reminded_at', null::text);
  perform public.log_reminder(b, jsonb_build_object('customer_id', test.cust('Beng'), 'amount', '900')); select e into x from jsonb_array_elements(public.customers_owing(b)) e where e ->> 'name' like 'Beng%'; perform test.eq('reminder counted', (x ->> 'reminders')::int, 1);
  perform test.no('reminder for nothing', format('select public.log_reminder(%L, %L)', b, jsonb_build_object('customer_id', test.cust('Beng'), 'amount', '0')), 'nothing');
  -- targets
  perform public.save_targets(b, jsonb_build_object('items', jsonb_build_array(jsonb_build_object('kind', 'revenue', 'ref', test.actid('COACH'), 'amount', '5000'), jsonb_build_object('kind', 'expense', 'ref', test.id('select id from public.accounts where account_code = ''6310'''), 'amount', '200'))));
  select e into x from jsonb_array_elements(public.report_targets(b, t) -> 'rows') e where e ->> 'code' = 'COACH'; perform test.eq('coaching target', (x ->> 'target')::numeric, 5000.00); perform test.eq('coaching so far', (x ->> 'actual')::numeric, 200.00);
  perform public.save_targets(b, jsonb_build_object('items', jsonb_build_array(jsonb_build_object('kind', 'revenue', 'ref', test.actid('COACH'), 'amount', '')))); perform test.eq('an empty amount removes it', (select count(*) from public.monthly_targets), 1::bigint);
  perform test.no('target for a bank account', format('select public.save_targets(%L, %L)', b, jsonb_build_object('items', jsonb_build_array(jsonb_build_object('kind', 'expense', 'ref', test.id('select id from public.accounts where account_code = ''1000'''), 'amount', '1')))), 'expense account');
  -- reports agree with the Profit and Loss
  select sum((e -> 'months' ->> 11)::numeric * case when e ->> 'group' in ('cogs', 'operating_expense') then -1 else 1 end) into strict st from jsonb_array_elements(public.report_months(b, t) -> 'rows') e; perform test.eq('last month column = net profit', st::numeric, 700.00);
  perform test.eq('sales by customer', (select sum((e ->> 'sales')::numeric) from jsonb_array_elements(public.report_customers(b, t, t)) e), 3500.00);
  perform test.books('the plan');
end $$; commit;

-- ---------------- to-do list and month end
begin; select test.as('owner');
do $$ declare b uuid := test.biz(); t date := test.today(); a jsonb; m jsonb; p1 date := (date_trunc('month', test.today()) - interval '1 month')::date; begin
  a := public.attention(b); perform test.eq('nothing overdue', (a -> 'overdue' ->> 'invoices')::int, 0); perform test.eq('the regular bill of tomorrow', a -> 'regular' -> 0 ->> 'name', 'Range rent'); perform test.eq('how to pay is not written yet', (a -> 'setup' ->> 'pay')::boolean, true);
  perform test.rpc('create_expense', jsonb_build_object('category_id', test.cat('Petrol'), 'activity_id', 'COACH', 'description', 'Petrol', 'amount', '80', 'pay', 'owner', 'date', p1 + 3));
  perform test.rpc('create_coaching_invoice', jsonb_build_object('customer_id', test.cust('Ahmad'), 'date', p1 + 2, 'due_date', p1 + 5, 'items', jsonb_build_array(jsonb_build_object('description', 'Lesson', 'quantity', '1', 'unit_price', '250'))));
  a := public.attention(b); perform test.eq('one overdue', (a -> 'overdue' ->> 'invoices')::int, 1); perform test.eq('overdue amount', (a -> 'overdue' ->> 'total')::numeric, 250.00); perform test.eq('days', (a -> 'overdue' ->> 'days')::int, t - (p1 + 5)); perform test.eq('last month can be closed', a ->> 'close', to_char(p1, 'YYYY-MM-DD'));
  m := public.month_end(b, p1 + 9); perform test.eq('month end: receipts missing', (m ->> 'receipts')::int, 1); perform test.eq('month end: result 250 - 80', (m -> 'result' ->> 'net_profit')::numeric, 170.00); perform test.eq('month end: over', (m ->> 'over')::boolean, true); perform test.eq('books agree', (m ->> 'books')::boolean, true); perform test.eq('no regular bill is late', (m ->> 'regular')::int, 0);
  perform public.set_period_status(b, jsonb_build_object('month', p1, 'close', true)); perform test.eq('closed', (public.month_end(b, p1) ->> 'closed')::boolean, true); perform test.eq('nothing left to close', public.attention(b) ->> 'close', null::text);
end $$; rollback;

-- ---------------- who may
begin; select test.as('coach');
do $$ declare b uuid := test.biz(); a jsonb := public.attention(test.biz()); begin
  perform test.eq('coach: only own lessons on the list', (select array_agg(k) from jsonb_object_keys(a) k), array['lessons']); perform test.no('coach: plan', format('select public.business_plan(%L)', b), 'permission'); perform test.no('coach: who owes', format('select public.customers_owing(%L)', b), 'permission');
  perform test.no('coach: month end', format('select public.month_end(%L, current_date)', b), 'permission'); perform test.no('coach: targets', format('select public.report_targets(%L, current_date)', b), 'permission');
  perform test.eq('coach reads none of the new tables', (select (select count(*) from public.regular_bills) + (select count(*) from public.monthly_targets) + (select count(*) from public.customer_reminders)), 0::bigint);
end $$; rollback;
begin; select test.as('sales');
do $$ declare b uuid := test.biz(); a jsonb := public.attention(test.biz()); begin
  perform test.eq('sales: no bills, no bank, no month end', a ?| array['bills', 'bank', 'close', 'setup', 'regular', 'link'], false); perform test.no('sales: plan', format('select public.business_plan(%L)', b), 'permission'); perform test.no('sales: record a regular bill', format('select public.record_regular_bill(%L, ''{}'', gen_random_uuid())', b), 'permission');
  perform test.no('sales: months report', format('select public.report_months(%L, current_date)', b), 'permission'); perform test.eq('sales reads no bills', (select count(*) from public.regular_bills), 0::bigint); perform public.customers_owing(b);
end $$; rollback;
begin; select test.as('accountant');
do $$ declare b uuid := test.biz(); begin perform public.business_plan(b); perform public.month_end(b, current_date); perform test.no('accountant: change targets', format('select public.save_targets(%L, ''{}'')', b), 'permission'); perform test.no('accountant: change bills', format('select public.save_regular_bill(%L, ''{"next_due":"2027-01-01"}'')', b), 'permission');
  perform test.throws('no direct writes', 'insert into public.monthly_targets (business_id, kind, ref, amount) select id, ''revenue'', id, 1 from public.businesses', '42501'); end $$; rollback;
begin; select test.as('stranger'); do $$ begin perform test.no('stranger: list', format('select public.attention(%L)', test.biz()), 'permission'); end $$; rollback;
begin; select test.as_anon(); select test.throws('visitor: list', format('select public.attention(%L)', '00000000-0000-0000-0000-000000000001'), '42501'); select test.throws('visitor: bills', 'select * from public.regular_bills', '42501'); rollback;
