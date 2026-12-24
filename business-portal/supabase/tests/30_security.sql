-- Who can see and do what (acceptance test 7), and what nobody may do.
create function test.rpc(p_fn text, p jsonb) returns jsonb language plpgsql as $$ declare r jsonb; begin execute format('select to_jsonb(public.%I($1, $2, gen_random_uuid()))', p_fn) into r using test.biz(), p; return r; end $$;
create function test.n(p_table text) returns bigint language plpgsql as $$ declare n bigint; begin execute 'select count(*) from public.' || p_table into n; return n; end $$; -- as the current user, through RLS
create function test.real(p_table text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute 'select count(*) from public.' || p_table into n; return n; end $$;
grant execute on all functions in schema test to authenticated, anon, service_role;

begin; select test.as('owner');
do $$ declare c1 text; c2 text; r jsonb; b uuid := test.biz(); begin
  c1 := test.id('select id from public.coaches limit 1');
  perform public.save_coach(b, jsonb_build_object('id', null, 'display_name', 'Cody Coach', 'profile_id', '00000000-0000-0000-0000-0000000000a3')); c2 := test.id('select id from public.coaches where display_name=''Cody Coach''');
  perform public.save_student(b, jsonb_build_object('customer_id', test.cust('Ahmad'), 'coach_id', c1)); perform public.save_student(b, jsonb_build_object('name', 'Codys Student', 'phone', '0111111111', 'coach_id', c2));
  perform test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(test.id('select s.id from public.students s where coach_id=''' || c1 || '''')), 'coach_id', c1, 'fee', '250', 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour', 'completed', true, 'payments', test.pay(250)));
  perform test.rpc('create_lesson', jsonb_build_object('student_ids', jsonb_build_array(test.id('select s.id from public.students s where coach_id=''' || c2 || '''')), 'coach_id', c2, 'fee', '250', 'lesson_type', 'private', 'lesson_at', now() - interval '1 hour', 'completed', true));
  perform test.rpc('create_purchase', jsonb_build_object('supplier_id', test.supp('Golf'), 'receive_now', true, 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '2', 'unit_cost', '1000'))));
  perform test.rpc('create_sale', jsonb_build_object('customer_id', test.cust('Beng'), 'items', jsonb_build_array(jsonb_build_object('product_id', test.prod('DRV-X'), 'quantity', '1', 'unit_price', '1500')), 'payments', test.pay(1500)));
  perform test.rpc('create_expense', jsonb_build_object('category_id', test.id('select id from public.expense_categories where name=''Petrol'''), 'activity_id', 'COACH', 'description', 'Petrol', 'amount', '100', 'pay', 'owner'));
end $$; commit;

begin; select test.as('coach');
do $$ declare b uuid := test.biz(); r jsonb; begin
  perform test.eq('T7 coach sees only own student', test.n('students'), 1::bigint); perform test.eq('T7 coach sees only own lesson', test.n('coaching_sessions'), 1::bigint); perform test.eq('T7 coach sees only that customer', test.n('customers'), 1::bigint);
  perform test.eq('T7 coach sees only own invoice', test.n('invoices'), 1::bigint); perform test.eq('T7 no payments of others', test.n('payments'), 0::bigint);
  perform test.eq('T7 coach: no journals', test.n('journal_entries') + test.n('journal_entry_lines') + test.n('accounts') + test.n('bank_accounts') + test.n('purchases') + test.n('sales') + test.n('products') + test.n('inventory_items') + test.n('audit_logs') + test.n('expenses'), 0::bigint);
  perform test.no('coach: profit and loss', format('select public.report_profit_loss(%L, ''2026-01-01'', ''2026-12-31'')', b), 'permission'); perform test.no('coach: balance sheet', format('select public.report_balance_sheet(%L, ''2026-12-31'')', b), 'permission');
  r := public.dashboard(b, '2026-01-01', test.today()); perform test.eq('T7 coach dashboard has no money figures', r ? 'finance' or r ? 'inventory' or r ? 'recent' or r ? 'top_products', false);
  perform test.eq('T7 coach report covers own lessons', (select sum((x ->> 'lessons')::int) from jsonb_array_elements(public.report_coaching(b, '2026-01-01', test.today(), 'student')) x), 1::bigint);
  perform test.no('coach: sell stock', format('select public.create_sale(%L, ''{}'', gen_random_uuid())', b), 'permission'); perform test.no('coach: reverse', format('select public.reverse_transaction(%L, ''{"reason":"x","journal_id":"00000000-0000-0000-0000-000000000001"}'', gen_random_uuid())', b), 'permission');
  perform test.no('coach: lesson for someone else''s student', format('select public.create_lesson(%L, %L, gen_random_uuid())', b, jsonb_build_object('student_ids', jsonb_build_array(test.id('select id from public.students where customer_id=''' || test.cust('Ahmad') || '''')), 'coach_id', test.id('select id from public.coaches where display_name=''Cody Coach'''), 'fee', '250', 'lesson_type', 'private', 'lesson_at', now())));
  perform test.no('coach: payment from someone else''s customer', format('select public.receive_payment(%L, %L, gen_random_uuid())', b, jsonb_build_object('customer_id', test.cust('Beng'), 'activity_id', 'COACH', 'amount', '10', 'method', 'cash', 'bank_account_id', test.bank())));
  perform test.rpc('receive_payment', jsonb_build_object('customer_id', test.cust('Codys'), 'amount', '250', 'method', 'cash', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', (select id from public.invoices), 'amount', '250'))));
  perform test.eq('coach takes payment for own student', test.n('payments'), 1::bigint);
end $$; commit;

begin; select test.as('sales');
do $$ declare b uuid := test.biz(); begin
  perform test.eq('T7 sales sees sales and stock', test.n('sales') > 0 and test.n('inventory_items') > 0, true); perform test.eq('T7 sales: no ledger, no bank, no lessons', test.n('journal_entries') + test.n('bank_accounts') + test.n('coaching_sessions') + test.n('students') + test.n('audit_logs'), 0::bigint);
  perform test.no('sales: profit and loss', format('select public.report_profit_loss(%L, ''2026-01-01'', ''2026-12-31'')', b), 'permission'); perform test.no('sales: approve an expense', format('select public.decide_expense(%L, ''{"approve":true}'', gen_random_uuid())', b), 'permission');
  perform test.eq('T7 sales dashboard has no profit', public.dashboard(b, '2026-01-01', test.today()) ? 'finance', false); perform test.eq('payment accounts have names, not balances', (select count(*) from jsonb_object_keys((select to_jsonb(x) from public.payment_accounts(b) x limit 1)) k where k like '%balance%' or k like '%number%'), 0::bigint);
end $$; commit;

begin; select test.as('accountant');
do $$ declare b uuid := test.biz(); begin
  perform test.eq('T7 accountant sees the ledger', test.n('journal_entries'), test.real('journal_entries')); perform public.report_balance_sheet(b, test.today());
  perform test.no('accountant: invite people', format('select public.invite_member(%L, ''{"email":"x@test.my","role":"manager"}'')', b), 'permission'); perform test.no('accountant: settings', format('select public.save_settings(%L, ''{"invoice_due_days":"3"}'')', b), 'permission');
end $$; commit;

begin; select test.as('manager');
do $$ declare b uuid := test.biz(); begin
  perform test.eq('T7 manager sees everything operational', test.n('invoices'), test.real('invoices'));
  perform test.no('manager: change the owner', format('select public.update_member(%L, %L)', b, jsonb_build_object('member_id', test.id('select id from public.business_members where role=''owner'''), 'status', 'inactive'))); perform test.no('manager: critical settings', format('select public.save_settings(%L, ''{"costing_method":"fifo"}'')', b), 'permission');
  perform test.no('manager: close a month', format('select public.set_period_status(%L, ''{"month":"2026-01-01","close":true}'')', b), 'permission');
end $$; commit;

begin; select test.as('stranger');
do $$ declare t record; b uuid := test.biz(); v_n bigint := 0; begin
  for t in select tablename from pg_tables where schemaname = 'public' and has_table_privilege('authenticated', schemaname || '.' || tablename, 'select') and tablename not in ('permissions', 'role_permissions', 'profiles') loop v_n := v_n + test.n(t.tablename); end loop;
  perform test.eq('a signed-in stranger sees nothing at all', v_n, 0::bigint); perform test.eq('and only their own profile', test.n('profiles'), 1::bigint); perform test.eq('and has no business', public.my_access(), '[]'::jsonb);
  perform test.no('stranger: dashboard', format('select public.dashboard(%L, ''2026-01-01'', ''2026-12-31'')', b), 'permission');
end $$; commit;

-- a deactivated person loses access at once
begin; select test.as('owner'); select public.update_member(test.biz(), jsonb_build_object('member_id', test.id('select m.id from public.business_members m where role=''sales'''), 'role', 'sales', 'status', 'inactive')); select test.as('sales');
select test.eq('deactivated: sees nothing', test.n('sales') + test.n('products'), 0::bigint); rollback;

do $$ declare n bigint; x text; begin
  select string_agg(tablename, ',') into x from pg_tables where schemaname = 'public' and not rowsecurity; perform test.eq('RLS is on for every table', x, null::text);
  select string_agg(tablename, ',') into x from pg_tables where schemaname = 'public' and (has_table_privilege('authenticated', schemaname || '.' || tablename, 'insert, update, delete, truncate') or has_any_column_privilege('authenticated', schemaname || '.' || tablename, 'insert, update')); perform test.eq('nobody writes to a table directly', x, null::text);
  select string_agg(tablename, ',') into x from pg_tables where schemaname = 'public' and has_table_privilege('anon', schemaname || '.' || tablename, 'select, insert, update, delete'); perform test.eq('visitors read nothing', x, null::text);
  select string_agg(p.proname, ',') into x from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute'); perform test.eq('visitors call nothing', x, null::text);
  select string_agg(p.proname, ',' order by p.proname) into x from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'app' and has_function_privilege('authenticated', p.oid, 'execute'); perform test.eq('only the RLS helpers are open in app', x, 'can,is_owner,my_biz,my_coach_id,my_student,my_student_customers,my_students');
  select string_agg(p.proname, ',' order by p.proname) into x from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and not has_function_privilege('authenticated', p.oid, 'execute'); perform test.eq('server-only functions', x, 'check_rate_limit,create_business,einvoice_authority_update');
  select string_agg(p.proname, ',') into x from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'app') and p.prosecdef and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false); perform test.eq('definer functions fix their search path', x, null::text);
  -- every public function that takes a business checks a permission itself
  select string_agg(p.proname, ',') into x from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proargnames[1] = 'p_business' and p.prosrc not like '%app.need(%' and p.prosrc not like '%app.is_owner(%'; perform test.eq('each function checks permission', x, null::text);
end $$;
