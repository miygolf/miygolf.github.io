-- Opening balances for lessons from the MIY portal (public.add_opening_lessons).
begin;
update public.businesses set financial_year_start = extract(month from app.today()); -- so that the first day of the financial year has come
select test.as('owner');
do $$ declare b uuid := test.biz(); y date := date_trunc('month', test.today())::date; st uuid; cu uuid := test.cust('Beng')::uuid; it jsonb; p jsonb; k uuid := gen_random_uuid(); r jsonb; i record; e record; v0 numeric; a0 numeric; q0 numeric; l jsonb; x jsonb; inv0 int; c0 numeric; j record; begin
  st := public.save_student(b, jsonb_build_object('customer_id', cu))::uuid;
  a0 := test.bal('ar'); q0 := test.bal('opening_equity'); v0 := test.pl('revenue'); c0 := (public.report_cash_flow(b, y, test.today()) ->> 'net')::numeric;
  -- 10 lessons for 2000, 2 given, 1500 paid: 8 left worth 1600, of which 1100 was paid; and one lesson given but not paid
  it := jsonb_build_array(jsonb_build_object('customer_id', cu, 'ref', 'pack:p1', 'kind', 'lessons', 'name', '10 Lessons', 'bought', y - 40, 'expires', y + 200, 'left', '8', 'value', '1600.00', 'paid', '1100.00'),
    jsonb_build_object('customer_id', cu, 'ref', 'lesson:l1', 'kind', 'owed', 'name', 'Single lesson', 'bought', y - 3, 'owed', '250.00'),
    jsonb_build_object('customer_id', cu, 'ref', 'pack:p2', 'kind', 'lessons', 'name', 'Old promo', 'bought', y - 90, 'expires', y - 5, 'lesson_type', 'group', 'left', '3', 'value', '100.00', 'paid', '100.00'));
  p := jsonb_build_object('date', y, 'saved_on', y - 1, 'items', it);

  perform test.no('not on another day than the first of the year', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', b, p || jsonb_build_object('date', y - 1)), 'first day of your financial year');
  perform test.no('not before the day has come', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', b, p || jsonb_build_object('date', (y + interval '1 year')::date, 'saved_on', (y + interval '1 year')::date)), 'You can add the opening balances from');
  perform test.no('not with an old file', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', b, p || jsonb_build_object('saved_on', y - 2)), 'too old');
  perform test.no('not more paid than it is worth', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', b, jsonb_set(p, '{items,0,paid}', '"1600.01"')), 'check the lessons left');
  perform test.no('one wrong line stops all', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', b, jsonb_set(p, '{items,2,customer_id}', to_jsonb(gen_random_uuid()))), 'Add the student of');
  perform test.eq('nothing was added by those', test.bal('ar'), a0);

  r := public.add_opening_lessons(b, p, k);
  perform test.eq('three added', (r ->> 'added')::int, 3); perform test.eq('lessons', (r ->> 'lessons')::int, 11); perform test.eq('ahead', (r ->> 'paid_ahead')::numeric, 1200.00); perform test.eq('owed', (r ->> 'owed')::numeric, 750.00);
  perform test.eq('customers owe 500 + 250', test.bal('ar') - a0, 750.00); perform test.eq('lessons still to be given', test.bal('unearned_coaching'), -1700.00);
  perform test.eq('against opening equity', test.bal('opening_equity') - q0, 950.00); perform test.eq('no income', test.pl('revenue') - v0, 0.00);
  perform test.eq('no cash moved', (public.report_cash_flow(b, y, test.today()) ->> 'net')::numeric, c0); perform test.books('after the opening balances');
  perform test.eq('same tap again', public.add_opening_lessons(b, p, k) - 'duplicate', r);
  perform test.eq('sent again: nothing twice', (public.add_opening_lessons(b, p, gen_random_uuid()) ->> 'same')::int, 3); perform test.eq('still 750', test.bal('ar') - a0, 750.00);

  select * into i from public.invoices where opening_ref = 'pack:p1'; select * into e from public.coaching_enrolments where invoice_id = i.id;
  perform test.eq('part paid', i.status, 'partial'); perform test.eq('to pay', i.balance, 500.00); perform test.eq('8 lessons', e.purchased_sessions, 8::numeric); perform test.eq('expiry kept', e.expiry_date, y + 200); perform test.eq('bought', e.purchase_date, y - 40);
  perform test.eq('own numbers', left(i.invoice_number, 3), 'OB-');
  select * into e from public.coaching_enrolments where invoice_id = (select id from public.invoices where opening_ref = 'pack:p2');
  perform test.eq('fully paid', (select status from public.invoices where id = e.invoice_id), 'paid'); perform test.eq('an old expiry date is dropped', e.expiry_date, null::date); perform test.eq('its own type', e.lesson_type, 'group');

  -- the statement charges only what is still to pay; e-Invoices and the SST summary leave them out
  x := public.report_statement(b, 'customer', cu, y, test.today());
  perform test.eq('statement', (select sum((z ->> 'charge')::numeric) from jsonb_array_elements(x -> 'rows') z where z ->> 'what' = 'Balance brought forward'), 750.00);
  perform test.no('no e-Invoice', format('select public.prepare_einvoice(%L, %L, gen_random_uuid())', b, jsonb_build_object('kind', 'invoice', 'id', i.id)), 'not a new sale');
  perform test.no('not in a combined one', format('select public.prepare_einvoice(%L, %L, gen_random_uuid())', b, jsonb_build_object('kind', 'consolidated', 'invoice_ids', jsonb_build_array(i.id))), 'not a new sale');
  perform test.eq('not a sale of this year', (select coalesce(sum((z ->> 'taxable')::numeric), 0) from jsonb_array_elements(public.report_tax(b, y, test.today()) -> 'sst') z), (select coalesce(sum(it2.net), 0) from public.invoice_items it2 join public.invoices i2 on i2.id = it2.invoice_id where i2.opening_paid is null and i2.status <> 'void' and i2.issue_date between y and test.today()));

  -- a lesson given now is income now: 1600 / 8
  perform public.create_lesson(b, jsonb_build_object('student_ids', jsonb_build_array(st), 'coach_id', (select id from public.coaches where status = 'active' limit 1), 'use_package', true, 'enrolment_id', (select id from public.coaching_enrolments where invoice_id = i.id), 'lesson_type', 'private', 'lesson_at', to_char(test.today(), 'YYYY-MM-DD') || 'T00:01:00+08:00', 'duration', '60', 'completed', true), gen_random_uuid());
  perform test.eq('one lesson earned', test.pl('revenue') - v0, 200.00);
  -- the rest of the price comes in
  perform public.receive_payment(b, jsonb_build_object('customer_id', cu, 'amount', '500', 'method', 'cash', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', i.id, 'amount', '500'))), gen_random_uuid());
  perform test.eq('paid now', (select status from public.invoices where id = i.id), 'paid'); perform test.books('after a lesson and a payment');
  -- the student stops: 1400 of unused lessons, 700 given back
  perform public.end_package(b, jsonb_build_object('enrolment_id', (select id from public.coaching_enrolments where invoice_id = i.id), 'mode', 'refund', 'refund_amount', '700', 'reason', 'Moved away'), gen_random_uuid());
  perform test.books('after a refund'); perform test.eq('credit for the customer', (select unallocated_amount from public.credit_notes where invoice_id = i.id), 700.00);

  -- a mistake: void it, although it was paid before the start, and add it again
  select * into i from public.invoices where opening_ref = 'pack:p2';
  perform public.reverse_transaction(b, jsonb_build_object('journal_id', i.journal_entry_id, 'reason', 'Wrong number of lessons'), gen_random_uuid()); perform test.books('after a void');
  r := public.add_opening_lessons(b, jsonb_set(p, '{items,2,left}', '"2"'), gen_random_uuid());
  perform test.eq('added again after the void', (r ->> 'added')::int, 1); perform test.eq('the others were there', (r ->> 'same')::int, 2); perform test.books('added again');
  -- but not once money came in here
  select * into i from public.invoices where opening_ref = 'lesson:l1';
  perform public.receive_payment(b, jsonb_build_object('customer_id', cu, 'amount', '50', 'method', 'cash', 'bank_account_id', test.bank(), 'allocations', jsonb_build_array(jsonb_build_object('invoice_id', i.id, 'amount', '50'))), gen_random_uuid());
  perform test.no('a payment must go first', format('select public.reverse_transaction(%L, %L, gen_random_uuid())', b, jsonb_build_object('journal_id', i.journal_entry_id, 'reason', 'x')), 'payments or credits');
end $$;
select test.as('manager');
do $$ begin perform test.no('a manager cannot post opening balances', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', test.biz(), '{"date":"2026-01-01"}'), 'permission'); end $$;
select test.as('coach');
do $$ begin perform test.no('a coach cannot', format('select public.add_opening_lessons(%L, %L, gen_random_uuid())', test.biz(), '{"date":"2026-01-01"}'), 'permission'); end $$;
rollback;
