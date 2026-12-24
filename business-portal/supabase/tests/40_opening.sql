-- "Starting from an older system" in docs/ACCOUNTING.md, step by step; and the list of open bank lines.
begin;
select test.as('owner');
do $$ declare b uuid := test.biz(); t date := test.today(); y date := (date_trunc('year', test.today()) - interval '20 days')::date; clr text; st text; pk text; r jsonb; led uuid; eq uuid; cap uuid; n0 int; v numeric; begin
  -- the temporary account for opening figures
  clr := public.save_bank_account(b, '{"account_name":"Opening figures","kind":"cash"}');
  led := (select ledger_account_id from public.bank_accounts where id = clr::uuid); select id into eq from public.accounts where system_key = 'opening_equity'; select id into cap from public.accounts where system_key = 'owner_capital';
  -- 3 lessons left, worth RM 660, already paid for in the old system
  st := public.save_student(b, jsonb_build_object('customer_id', test.cust('Beng')));
  pk := public.save_package(b, '{"package_name":"Opening: 3 lessons left","lesson_type":"private","session_count":"3","price":"660","duration_minutes":"60"}');
  r := public.sell_package(b, jsonb_build_object('student_id', st, 'package_id', pk, 'payments', jsonb_build_array(jsonb_build_object('amount', '660', 'method', 'cash', 'bank_account_id', clr))), gen_random_uuid());
  perform test.eq('three lessons are owed', test.bal('unearned_coaching'), -660.00); perform test.eq('no income from it', test.pl('revenue'), 0.00);
  -- equipment that the owner already had
  perform public.add_asset(b, jsonb_build_object('name', 'Old launch monitor', 'account', 'equipment', 'activity_id', 'COACH', 'date', t, 'cost', '2400', 'residual_value', '0', 'useful_life_months', '24', 'pay', 'owner'), gen_random_uuid());
  -- last year's unpaid invoice, with its own date: income of last year, not of this one
  perform public.create_coaching_invoice(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'date', y, 'items', '[{"description":"Clinic last year","quantity":"1","unit_price":"300"}]'::jsonb), gen_random_uuid());
  perform test.eq('not in this year', (public.report_profit_loss(b, date_trunc('year', t)::date, t) -> 'totals' ->> 'revenue')::numeric, 0.00);
  perform test.eq('in last year', (public.report_profit_loss(b, y - 1, y) -> 'totals' ->> 'revenue')::numeric, 300.00);
  -- the temporary account goes back to zero against opening balance equity, and that into owner capital
  perform public.create_journal(b, jsonb_build_object('date', t, 'description', 'Opening figures', 'activity_id', 'GEN', 'lines', jsonb_build_array(jsonb_build_object('account_id', eq, 'debit', '660', 'credit', ''), jsonb_build_object('account_id', led, 'debit', '', 'credit', '660'))), gen_random_uuid());
  perform test.eq('temporary account is empty', (select coalesce(sum(l.debit - l.credit), 0) from public.journal_entry_lines l where l.account_id = led), 0.00);
  v := test.bal('opening_equity');
  perform public.create_journal(b, jsonb_build_object('date', t, 'description', 'Opening equity to owner capital', 'activity_id', 'GEN', 'lines', jsonb_build_array(jsonb_build_object('account_id', eq, 'debit', case when v < 0 then (-v)::text else '' end, 'credit', case when v > 0 then v::text else '' end), jsonb_build_object('account_id', cap, 'debit', case when v > 0 then v::text else '' end, 'credit', case when v < 0 then (-v)::text else '' end))), gen_random_uuid());
  perform test.eq('opening equity is empty', test.bal('opening_equity'), 0.00); perform test.books('opening figures');
end $$;
do $$ declare b uuid := test.biz(); n0 int; r jsonb; begin
  select count(*) into n0 from public.bank_open_lines(b, test.bank()::uuid);
  r := public.record_transaction(b, jsonb_build_object('type', 'drawing', 'amount', '55', 'date', test.today(), 'bank_account_id', test.bank(), 'description', 'Open line'), gen_random_uuid());
  perform test.eq('a new entry waits to be matched', (select count(*) from public.bank_open_lines(b, test.bank()::uuid))::int, n0 + 1);
  perform test.eq('money out is negative', (select amount from public.bank_open_lines(b, test.bank()::uuid) where description = 'Open line'), -55.00);
end $$;
select test.as('coach');
do $$ begin perform test.no('a coach cannot list bank lines', format('select * from public.bank_open_lines(%L, %L)', test.biz(), test.bank())); end $$;
rollback;
