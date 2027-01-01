-- The link with MIY portal: each record is posted once, changes are followed, and the books always agree.
create function test.d(p_ago integer) returns text language sql as $$ select (test.today() - p_ago)::text $$;
create function test.r(p_ref text, p_kind text, p_ago integer, p jsonb default '{}') returns jsonb language sql as $$
  select p || jsonb_build_object('ref', p_ref, 'kind', p_kind, 'date', test.d(p_ago), 'hash', md5(p_kind || p_ago || p::text)) $$;
create function test.unit(p_unit text, p_kind text, p_recs jsonb, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('unit', p_unit, 'kind', p_kind, 'student', 's1', 'label', p_unit, 'hash', md5(p_recs::text), 'records', p_recs) || p_more $$;
create function test.send(variadic p_units jsonb[]) returns text language sql as $$ select (public.coach_sync(test.biz(), jsonb_build_object('seen', '2026-01-01T00:00:00Z', 'units', to_jsonb(p_units)))) ->> 'issues' $$;
create function test.why(p_unit text) returns text language sql security definer as $$ select message from public.coach_units where unit = p_unit $$;
create function test.pay1(p_ref text, p_ago integer, p_amt text) returns jsonb language sql as $$ select test.r(p_ref, 'pay', p_ago, jsonb_build_object('amount', p_amt, 'way', 'Cash', 'method', 'cash', 'bank_account_id', test.cash())) $$;
create function test.les(p_ref text, p_ago integer, p_mode text default 'package', p_units text default '1', p_fee text default '0') returns jsonb language sql as $$ select test.r(p_ref, 'lesson', p_ago, jsonb_build_object('mode', p_mode, 'units', p_units, 'fee', p_fee, 'time', '10:00', 'mins', '60', 'type', 'private')) $$;
create function test.count(p_table text) returns bigint language plpgsql security definer as $$ declare n bigint; begin execute format('select count(*) from public.%I', p_table) into n; return n; end $$;

insert into public.coach_link (business_id, session, start_date, coach_id, expense_from) select test.biz(), 'secret', test.today() - 60, (select id from public.coaches limit 1), test.bank();

begin; select test.as('owner');
do $$ declare sale jsonb := test.r('pack:p1:sale', 'sale', 30, '{"name":"5 Lessons Promo","price":"1100.00","size":"5"}'); size jsonb := test.r('pack:p1:size', 'size', 30, '{"n":0}'); a jsonb := test.pay1('pack:p1:pay:a', 30, '550.00'); b jsonb := test.pay1('pack:p1:pay:b', 10, '550.00');
  l1 jsonb := test.les('pack:p1:lesson:1', 28); l2 jsonb := test.les('pack:p1:lesson:2', 21, 'package', '1.5'); l3 jsonb := test.les('pack:p1:lesson:3', 14); u jsonb; j bigint; base numeric := test.bal('rev_coaching'); c0 numeric := test.bal('cash'); d0 numeric := test.bal('customer_deposits'); ar0 numeric := test.bal('ar'); e0 numeric := test.bal('unearned_coaching');
begin
  perform test.eq('a package waits for its student', test.send(test.unit('pack:p1', 'package', jsonb_build_array(sale, size))), '1'); perform test.eq('and says why', test.why('pack:p1'), 'The student is not linked yet.');
  perform test.eq('a new student', test.send('{"unit":"student:s1","kind":"student","label":"Aida Link","hash":"h1","data":{"key":"s1","name":"Aida Link","phone":"0177770001"},"records":[]}'), '0');
  u := test.unit('pack:p1', 'package', jsonb_build_array(sale, size, l1, l2, a));
  perform test.eq('package, two lessons and the first payment', test.send(u), '0');
  perform test.eq('income = 2.5 of 5 lessons', base - test.bal('rev_coaching'), 550::numeric); perform test.eq('the rest is still owed as lessons', e0 - test.bal('unearned_coaching'), 550::numeric); perform test.eq('half is paid', test.bal('cash') - c0, 550::numeric); perform test.eq('half is unpaid', test.bal('ar') - ar0, 550::numeric);
  perform test.books('a package with one and a half lessons');
  j := test.count('journal_entries'); perform test.eq('the same again', test.send(u), '0'); perform test.eq('posts nothing', test.count('journal_entries'), j);
  perform test.eq('a new lesson and payment', test.send(test.unit('pack:p1', 'package', jsonb_build_array(sale, size, l1, l2, l3, a, b))), '0'); perform test.eq('two more entries only', test.count('journal_entries'), j + 2); perform test.eq('all paid', test.bal('ar'), ar0);
  -- edits
  perform test.eq('a payment was typed wrong', test.send(test.unit('pack:p1', 'package', jsonb_build_array(sale, size, l1, l2, l3, a, test.pay1('pack:p1:pay:b', 10, '500.00')))), '0'); perform test.eq('50 is unpaid', test.bal('ar') - ar0, 50::numeric); perform test.books('a changed payment');
  perform test.eq('a lesson was deleted', test.send(test.unit('pack:p1', 'package', jsonb_build_array(sale, size, l2, l3, a, b))), '0'); perform test.eq('income follows', base - test.bal('rev_coaching'), 550::numeric); perform test.books('a deleted lesson');
  perform test.eq('two lessons were added for free', test.send(test.unit('pack:p1', 'package', jsonb_build_array(sale, test.r('pack:p1:size', 'size', 30, '{"n":2}'), l1, l2, l3, a, b))), '0'); perform test.eq('7 lessons', test.id('select trim_scale(purchased_sessions) || ''/'' || trim_scale(completed_sessions) from public.coaching_enrolments where status = ''active'' and package_name = ''5 Lessons Promo'''), '7/3.5'); perform test.books('added lessons');
  perform test.eq('the price was wrong', test.send(test.unit('pack:p1', 'package', jsonb_build_array(test.r('pack:p1:sale', 'sale', 30, '{"name":"5 Lessons Promo","price":"1000.00","size":"5"}'), size, l1, l2, l3, a, b))), '0');
  perform test.eq('income at the new price', base - test.bal('rev_coaching'), 700::numeric); perform test.eq('100 paid too much is kept as credit', d0 - test.bal('customer_deposits'), 100::numeric); perform test.eq('nothing is owed', test.bal('ar'), ar0); perform test.books('a changed price');
  perform test.eq('one sale stands', test.id('select count(*) from public.invoices where kind = ''package'' and status <> ''void'' and customer_id = (select customer_id from public.students s join public.coach_records r on r.target = s.id where r.ref = ''student:s1'')'), '1');
  perform test.no('a lesson from MIY portal is not changed here', format('select public.update_lesson(%L, jsonb_build_object(''session_id'', %L, ''action'', ''reopen'', ''reason'', ''x''), gen_random_uuid())', test.biz(), test.id('select target from public.coach_records where kind = ''lesson'' limit 1')), 'Change it there');
  perform test.eq('the package was deleted there', test.send(test.unit('pack:p1', 'package', '[]')), '0'); perform test.eq('no income left', test.bal('rev_coaching'), base); perform test.eq('no cash left', test.bal('cash'), c0); perform test.books('a deleted package'); perform test.eq('nothing is remembered of it', test.why('pack:p1'), null::text);
end $$; rollback;

-- single lessons
begin; select test.as('owner');
do $$ declare base numeric := test.bal('rev_coaching'); c0 numeric := test.bal('cash'); d0 numeric := test.bal('customer_deposits'); ar0 numeric := test.bal('ar'); p jsonb := test.pay1('lesson:x:pay', 9, '250.00'); begin
  perform test.send('{"unit":"student:s1","kind":"student","label":"Aida Link","hash":"h1","data":{"key":"s1","name":"Aida Link","phone":"0177770001"},"records":[]}');
  perform test.eq('paid before the lesson', test.send(test.unit('lesson:x', 'lesson', jsonb_build_array(p))), '0'); perform test.eq('is a deposit', d0 - test.bal('customer_deposits'), 250::numeric); perform test.eq('not income', test.bal('rev_coaching'), base);
  perform test.eq('the lesson is given', test.send(test.unit('lesson:x', 'lesson', jsonb_build_array(test.les('lesson:x', 5, 'fee', '1', '250.00'), p))), '0'); perform test.eq('now it is income', base - test.bal('rev_coaching'), 250::numeric); perform test.eq('the deposit is used', test.bal('customer_deposits'), d0); perform test.eq('nothing owed', test.bal('ar'), ar0); perform test.books('a lesson paid ahead');
  perform test.eq('given but not paid', test.send(test.unit('lesson:y', 'lesson', jsonb_build_array(test.les('lesson:y', 4, 'fee', '1', '250.00')))), '0'); perform test.eq('is owed', test.bal('ar') - ar0, 250::numeric);
  perform test.eq('the date was wrong', test.send(test.unit('lesson:x', 'lesson', jsonb_build_array(test.les('lesson:x', 6, 'fee', '1', '250.00'), p))), '0'); perform test.eq('income is counted once', base - test.bal('rev_coaching'), 500::numeric); perform test.books('a moved lesson');
  perform test.eq('cancelled, money kept', test.send(test.unit('lesson:x', 'lesson', jsonb_build_array(p))), '0'); perform test.eq('a deposit again', d0 - test.bal('customer_deposits'), 250::numeric); perform test.books('a cancelled lesson');
  perform test.eq('a free trial', test.send(test.unit('lesson:t', 'lesson', jsonb_build_array(test.les('lesson:t', 3, 'free')))), '0'); perform test.eq('no income', base - test.bal('rev_coaching'), 250::numeric);
  perform test.eq('no account chosen', test.send(test.unit('lesson:z', 'lesson', jsonb_build_array(test.r('lesson:z:pay', 'pay', 3, '{"amount":"10.00","way":"Card","method":"card","bank_account_id":""}')))), '1'); perform test.eq('says so', test.why('lesson:z'), 'Choose the account for "Card" payments under Set-up.');
end $$; rollback;

-- stopped early
begin; select test.as('owner');
do $$ declare base numeric := test.bal('rev_coaching'); c0 numeric := test.bal('cash'); d0 numeric := test.bal('customer_deposits'); e0 numeric := test.bal('unearned_coaching'); ar0 numeric := test.bal('ar'); s jsonb; x text; u jsonb; begin
  perform test.send('{"unit":"student:s1","kind":"student","label":"Aida Link","hash":"h1","data":{"key":"s1","name":"Aida Link","phone":"0177770001"},"records":[]}');
  foreach x in array array['a|1000.00|300.00|700.00', 'b|1000.00|900.00|100.00', 'c|600.00|500.00|100.00', 'd|1000.00|1000.00|0'] loop -- paid | kept | given back; 2 of 5 lessons (400) were given
    u := test.unit('pack:' || split_part(x, '|', 1), 'package', jsonb_build_array(test.r('pack:' || split_part(x, '|', 1) || ':sale', 'sale', 20, '{"name":"Five","price":"1000.00","size":"5"}'), test.les('pack:' || split_part(x, '|', 1) || ':lesson:1', 19), test.les('pack:' || split_part(x, '|', 1) || ':lesson:2', 18), test.pay1('pack:' || split_part(x, '|', 1) || ':pay:1', 20, split_part(x, '|', 2)),
      test.r('pack:' || split_part(x, '|', 1) || ':end', 'end', 10, jsonb_build_object('was', '1000.00', 'price', split_part(x, '|', 3)))) || case when split_part(x, '|', 4) = '0' then '[]'::jsonb else jsonb_build_array(test.r('pack:' || split_part(x, '|', 1) || ':back:1', 'refund', 10, jsonb_build_object('amount', split_part(x, '|', 4), 'way', 'Cash', 'method', 'cash', 'bank_account_id', test.cash()))) end);
    perform test.eq('stopped early ' || x, test.send(u), '0');
    perform test.eq('income = what was kept', base - test.bal('rev_coaching'), split_part(x, '|', 3)::numeric); perform test.eq('cash = what was kept', test.bal('cash') - c0, split_part(x, '|', 3)::numeric); perform test.eq('no lessons owed', test.bal('unearned_coaching'), e0); perform test.eq('no credit left', test.bal('customer_deposits'), d0); perform test.eq('nothing unpaid', test.bal('ar'), ar0); perform test.books('stopping early ' || x);
    base := test.bal('rev_coaching'); c0 := test.bal('cash');
  end loop;
  perform test.eq('opened again there: by hand here', test.send(test.unit('pack:a', 'package', '[]')), '1'); perform test.eq('and the books did not move', test.bal('rev_coaching'), base);
end $$; rollback;

-- own pay: a drawing, never an expense
begin; select test.as('owner');
do $$ declare x jsonb := jsonb_build_object('description', 'Paid to myself', 'acct', 'Octa Biz', 'bank_account_id', test.bank()); b0 numeric := test.bankbal(); d0 numeric := test.bal('owner_drawings'); e0 bigint := test.count('expenses'); p0 numeric := test.pl('net_profit'); begin
  perform test.eq('the server can see that drawings are known', public.coach_state(test.biz()) ->> 'drawings', 'true');
  perform test.eq('own pay, without any student', test.send(test.unit('draw:1', 'expense', jsonb_build_array(test.r('draw:1', 'drawing', 5, x || '{"amount":"500.00"}')))), '0');
  perform test.eq('out of the bank', b0 - test.bankbal(), 500::numeric); perform test.eq('a drawing', test.bal('owner_drawings') - d0, 500::numeric); perform test.eq('not an expense', test.count('expenses'), e0); perform test.eq('profit is the same', test.pl('net_profit'), p0); perform test.books('own pay');
  perform test.eq('the amount was wrong', test.send(test.unit('draw:1', 'expense', jsonb_build_array(test.r('draw:1', 'drawing', 5, x || '{"amount":"450.00"}')))), '0'); perform test.eq('counted once', test.bal('owner_drawings') - d0, 450::numeric); perform test.books('changed own pay');
  perform test.eq('no account', test.send(test.unit('draw:2', 'expense', jsonb_build_array(test.r('draw:2', 'drawing', 5, x || '{"amount":"5.00","bank_account_id":""}')))), '1'); perform test.eq('says so', test.why('draw:2'), 'Choose in MIY portal which account the money came from.');
  perform public.reverse_transaction(test.biz(), jsonb_build_object('journal_id', test.id('select target from public.coach_records where ref = ''draw:1'''), 'reason', 'by hand'), gen_random_uuid());
  perform test.eq('reversed here by hand, then deleted there', test.send(test.unit('draw:1', 'expense', '[]')), '0'); perform test.eq('nothing is left', test.bal('owner_drawings'), d0); perform test.eq('the bank is as before', test.bankbal(), b0); perform test.books('deleted own pay');
end $$; rollback;

-- expenses, a closed month, answers, and who may do this
begin; select test.as('owner');
do $$ declare b uuid := test.biz(); x jsonb := jsonb_build_object('cat', 'Range fee', 'description', 'Bay 3', 'category_id', test.id('select id from public.expense_categories where name = ''Driving range'''), 'pay', 'bank', 'bank_account_id', test.bank(), 'method', 'bank_transfer'); n numeric := test.bal('accum_dep'); begin
  perform test.eq('an expense', test.send(test.unit('exp:1', 'expense', jsonb_build_array(test.r('exp:1', 'expense', 40, x || '{"amount":"80.00"}')))), '0'); perform test.eq('is there', test.id('select sum(amount) from public.expenses where approval_status = ''approved'' and description = ''Bay 3'''), '80.00');
  perform test.eq('changed', test.send(test.unit('exp:1', 'expense', jsonb_build_array(test.r('exp:1', 'expense', 40, x || '{"amount":"85.00"}')))), '0'); perform test.eq('counted once', test.id('select sum(amount) from public.expenses where approval_status = ''approved'' and description = ''Bay 3'''), '85.00'); perform test.books('a changed expense');
  perform test.eq('no category', test.send(test.unit('exp:2', 'expense', jsonb_build_array(test.r('exp:2', 'expense', 3, x || '{"amount":"5.00","category_id":""}')))), '1');
  perform test.eq('before the start', test.send(test.unit('exp:3', 'expense', jsonb_build_array(test.r('exp:3', 'expense', 90, x || '{"amount":"5.00"}')))), '1');
  perform public.coach_decide(b, '{"unit":"exp:2","action":"ignore"}'); perform test.eq('left out stays out', test.send(test.unit('exp:2', 'expense', jsonb_build_array(test.r('exp:2', 'expense', 3, x || '{"amount":"5.00"}')))), '0'); perform test.eq('nothing posted for it', test.id('select count(*) from public.coach_records where unit = ''exp:2'''), '0');
  perform test.no('older records than before', format('select public.coach_sync(%L, ''{"seen":"2025-01-01T00:00:00Z","units":[]}'')', b), 'Newer records');
end $$;
select test.reset(); select set_config('request.jwt.claims', '{}', true); update public.fiscal_periods set status = 'closed' where test.today() - 40 between period_start and period_end; select test.as('owner');
do $$ declare j bigint := test.count('journal_entries'); begin
  perform test.eq('a change in a closed month', test.send(test.unit('exp:1', 'expense', '[]')), '1'); perform test.eq('is refused as a whole', test.count('journal_entries'), j); if test.why('exp:1') not like '%is closed%' then raise exception 'FAIL wrong reason %', test.why('exp:1'); end if;
end $$; rollback;

begin; select test.as('owner');
do $$ declare b uuid := test.biz(); begin
  perform test.eq('someone with a name that is here', test.send(jsonb_build_object('unit', 'student:s9', 'kind', 'student', 'label', 'Beng', 'hash', 'h', 'problem', 'Same person?', 'records', '[]'::jsonb, 'data', jsonb_build_object('key', 's9', 'name', 'Beng Junior', 'phone', '0125550002', 'like', 'Beng', 'like_id', test.cust('Beng')))), '1');
  perform public.coach_decide(b, '{"unit":"student:s9","action":"same"}'); perform test.eq('same person: linked, not added', test.id('select s.customer_id from public.students s join public.coach_records r on r.target = s.id where r.ref = ''student:s9'''), test.cust('Beng'));
  perform test.no('settled', format('select public.coach_decide(%L, ''{"unit":"student:s9","action":"new"}'')', b), 'already settled');
end $$; rollback;
begin; select test.as('manager'); select test.no('a manager cannot use the link', format('select public.coach_state(%L)', test.biz()), 'permission'); rollback;
begin; select test.as('coach'); select test.no('a coach cannot use the link', format('select public.coach_state(%L)', test.biz()), 'permission'); rollback;
begin; select test.as('owner'); select test.throws('no browser reads the sign-in, not even the owner''s', 'select session from public.coach_link', '42501'); select test.throws('nor the records', 'select * from public.coach_records', '42501'); rollback;

-- a package from before the books began: lessons and payments go to its opening balance
begin; select set_config('request.jwt.claims', '{}', true); update public.businesses set financial_year_start = extract(month from test.today())::smallint; update public.coach_link set start_date = date_trunc('month', test.today())::date; select test.as('owner');
do $$ declare b uuid := test.biz(); s date := date_trunc('month', test.today())::date; ago integer := test.today() - s; base numeric; cu text; ar0 numeric; l jsonb; begin
  perform test.send('{"unit":"student:s1","kind":"student","label":"Aida Link","hash":"h1","data":{"key":"s1","name":"Aida Link","phone":"0177770001"},"records":[]}');
  cu := test.id('select s.customer_id from public.students s join public.coach_records r on r.target = s.id where r.ref = ''student:s1'''); ar0 := test.bal('ar'); base := test.bal('rev_coaching'); l := jsonb_build_array(test.r('pack:o:size', 'size', ago, '{"n":0}'), test.les('pack:o:lesson:1', ago), test.pay1('pack:o:pay:9', ago, '400.00'));
  perform test.eq('no opening balance yet', test.send(test.unit('pack:o', 'package', l, '{"old":true}')), '1'); if test.why('pack:o') not like 'Add the opening balances first%' then raise exception 'FAIL %', test.why('pack:o'); end if;
  perform public.add_opening_lessons(b, jsonb_build_object('date', s, 'saved_on', s, 'items', jsonb_build_array(jsonb_build_object('customer_id', cu, 'ref', 'pack:o', 'kind', 'lessons', 'name', '10 Lessons', 'left', '3.5', 'value', '700', 'paid', '500'), jsonb_build_object('customer_id', cu, 'ref', 'pack:o:owed', 'kind', 'owed', 'name', '10 Lessons', 'owed', '100'))), gen_random_uuid());
  perform test.eq('now it works', test.send(test.unit('pack:o', 'package', l, '{"old":true}')), '0'); perform test.eq('one of 3.5 lessons', base - test.bal('rev_coaching'), 200::numeric); perform test.eq('300 was open, 400 came in', test.bal('ar'), ar0); perform test.books('an older package');
end $$; rollback;
select 'coach link ok';
