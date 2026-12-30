-- Phase 13: NGShot Pro. Off until an owner is named; then codes, free students and the coach's lock.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set carol '''00000000-0000-0000-0000-0000000000ca'''
insert into public.rounds (id, user_id, data, played_at, status, deleted, updated_at) values
  ('10000000-0000-0000-0000-000000000001', :alice, '{}'::jsonb, now(), 'complete', false, now()),
  ('10000000-0000-0000-0000-000000000002', :bob, '{}'::jsonb, now(), 'complete', false, now());

-- Before an owner is named nothing is locked.
begin;
select test.as_user(:alice);
select test.eq('off: status says so', public.ng_pro_status(), '{"off": true}'::jsonb);
select test.eq('off: link works', (select status from public.link_coach('QBAL22')), 'pending');
select test.as_user(:bob);
select test.eq('off: second coach can be asked', (select status from public.link_coach('TWTWT2')), 'pending');
select test.as_user(:coach2);
select test.eq('off: any coach approves', public.set_client_status(:bob, 'approved'), 'approved');
select test.eq('off: any coach reads their student', (select count(*) from public.rounds where user_id = :bob), 1::bigint);
select test.throws('nobody makes codes while there is no owner', $$select public.ng_make_code('paid')$$, '42501');
commit;

insert into public.ng_owners values (:coach);

begin;
select test.as_user(:alice);
select test.eq('pending student is not Pro', (public.ng_pro_status() ->> 'student')::boolean, false);
select test.throws('tables are closed', 'select * from public.ng_pro');
select test.throws('codes are closed', 'select * from public.ng_codes');
select test.throws('no writing', $$insert into public.ng_pro values ('00000000-0000-0000-0000-00000000a11c', 'paid', now() + interval '9 years')$$);
select test.throws('no naming oneself owner', $$insert into public.ng_owners values ('00000000-0000-0000-0000-00000000a11c')$$);
select test.throws('helpers are closed', $$select public.ng_can_coach('00000000-0000-0000-0000-00000000a11c')$$);
select test.throws('no making codes', $$select public.ng_make_code('gift')$$, '42501');
select test.throws('no reading codes', $$select public.ng_list_codes()$$, '42501');
select test.throws('no stopping codes', $$select public.ng_stop_code('X')$$, '42501');
select test.as_user(:coach);
select test.eq('owner', (public.ng_pro_status() ->> 'owner')::boolean, true);
select test.eq('owner approves', public.set_client_status(:alice, 'approved'), 'approved');
select test.eq('owner reads the student', (select count(*) from public.rounds where user_id = :alice), 1::bigint);
select test.as_user(:alice);
select test.eq('approved student is Pro', (public.ng_pro_status() ->> 'student')::boolean, true);
commit;

-- The free Pro of a student does not open the coach's tools.
begin;
select test.as_user(:alice);
select test.throws('student cannot get a coach code', 'select public.new_coach_code()', 'P0001');
commit;

-- A coach without Pro: closed, nothing deleted.
begin;
select test.as_user(:coach2);
select test.eq('coach without Pro cannot read rounds', (select count(*) from public.rounds where user_id = :bob), 0::bigint);
select test.eq('nor profiles', (select count(*) from public.profiles where id = :bob), 0::bigint);
select test.throws('nor write', $$insert into public.coach_notes (id, student_id, kind, title) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000b0', 'lesson', 'x')$$);
select test.throws('nor make a new code', 'select public.new_coach_code()', 'P0001');
select test.eq('pausing still works', public.set_client_status(:bob, 'suspended'), 'suspended');
select test.throws('reactivating does not', $$select public.set_client_status('00000000-0000-0000-0000-0000000000b0', 'approved')$$, 'P0001');
select test.as_user(:carol);
select test.throws('nobody can ask a coach without Pro', $$select public.link_coach('TWTWT2')$$, 'P0001');
select test.as_user(:bob);
select test.eq('student of another coach is not free', (public.ng_pro_status() ->> 'student')::boolean, false);
delete from public.coach_links where student_id = :bob;
select test.eq('ending a link always works', (select count(*) from public.coach_links), 0::bigint);
commit;

-- Codes.
create temp table c (n text, code text);
grant all on c to public;
begin;
select test.as_user(:coach);
insert into c select 'paid', public.ng_make_code('paid', 'Coach Two');
insert into c select 'gift', public.ng_make_code('gift');
insert into c select 'dead', public.ng_make_code('paid');
select test.eq('paid codes are numbered, a gift is not', (select jsonb_object_agg(c.n, e -> 'no') from c join jsonb_array_elements(public.ng_list_codes()) e on e ->> 'code' = c.code), '{"paid": 1, "gift": null, "dead": 2}'::jsonb);
select test.throws('only two kinds', $$select public.ng_make_code('student')$$);
select test.eq('shape', (select bool_and(code ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$') from c), true);
select test.eq('stop an unused code', public.ng_stop_code((select code from c where n = 'dead')), true);
select test.eq('stopping twice', public.ng_stop_code((select code from c where n = 'dead')), false);
select test.as_user(:coach2);
select test.eq('typed small and without dashes', public.ng_redeem(lower(replace((select code from c where n = 'paid'), '-', ' '))) ->> 'ok', 'true');
select test.eq('a year', round(extract(epoch from (public.ng_pro_status() ->> 'until')::timestamptz - now()) / 86400), 365::numeric);
select test.eq('used by me', public.ng_redeem((select code from c where n = 'paid')) ->> 'why', 'yours');
select test.eq('receipt of the buyer', (select e - 'made' - 'code' from jsonb_array_elements(public.ng_receipts()) e), '{"no": 1, "amount": 49.00, "payer": "Coach Two", "email": "coach2@example.com", "stopped": null, "days": 365}'::jsonb);
select test.eq('coach with Pro makes a code', length(public.new_coach_code()), 6);
select test.eq('stopped code', public.ng_redeem((select code from c where n = 'dead')) ->> 'why', 'wrong');
select test.eq('a gift adds a year', round(extract(epoch from (public.ng_redeem((select code from c where n = 'gift')) ->> 'until')::timestamptz - now()) / 86400), 730::numeric);
select test.eq('and paid stays paid', public.ng_pro_status() ->> 'kind', 'paid');
select test.eq('a gift has no receipt', jsonb_array_length(public.ng_receipts()), 1);
select test.as_user(:carol);
select test.eq('nobody sees the receipt of someone else', public.ng_receipts(), '[]'::jsonb);
select test.eq('used by someone else', public.ng_redeem((select code from c where n = 'paid')) ->> 'why', 'used');
commit;

-- The bought Pro opens the coach's tools; their students use Coaching but get no free Pro.
begin;
select test.as_user(:coach2);
insert into c select 'c2', code from public.coach_codes;
select test.as_user(:bob);
select test.eq('ask', (select status from public.link_coach((select code from c where n = 'c2'))), 'pending');
select test.as_user(:coach2);
select test.eq('approve', public.set_client_status(:bob, 'approved'), 'approved');
select test.eq('read', (select count(*) from public.rounds where user_id = :bob), 1::bigint);
select test.as_user(:bob);
select test.eq('no free Pro', (public.ng_pro_status() ->> 'student')::boolean, false);
commit;

-- A refund takes the days off; when Pro is over the coach is locked again and all is still there.
begin;
select test.as_user(:coach);
select test.eq('two used codes are listed with who', (select count(*) from jsonb_array_elements(public.ng_list_codes()) e where e ->> 'email' = 'coach2@example.com'), 2::bigint);
select public.ng_stop_code((select code from c where n = 'paid'));
select public.ng_stop_code((select code from c where n = 'gift'));
select test.as_user(:coach2);
select test.eq('the receipt says it was cancelled', public.ng_receipts() -> 0 -> 'stopped' <> 'null'::jsonb, true);
select test.eq('closed after a refund', (select count(*) from public.rounds where user_id = :bob), 0::bigint);
select test.eq('the student is still linked', (select status from public.coach_links where student_id = :bob), 'approved');
commit;

-- Bookings follow the coach's Pro.
select set_config('request.jwt.claims', '{}', false);
insert into public.bookings (id, coach_id, student_id, starts_at, ends_at) select '30000000-0000-0000-0000-000000000001', :coach, :alice, now() + interval '3 days', now() + interval '3 days 1 hour';
select test.throws('no booking with a coach without Pro', $$insert into public.bookings (coach_id, student_id, starts_at, ends_at) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b0', now() + interval '3 days', now() + interval '3 days 1 hour')$$, 'P0001');
delete from public.ng_owners;
insert into public.ng_owners values (:carol);
select test.throws('no confirming', $$update public.bookings set status = 'confirmed' where id = '30000000-0000-0000-0000-000000000001'$$, 'P0001');
update public.bookings set status = 'cancelled' where id = '30000000-0000-0000-0000-000000000001';
select test.eq('cancelling works', (select status from public.bookings), 'cancelled');

-- Guessing codes.
begin;
select test.as_user(:bob);
select count(public.ng_redeem('AAAA-AAAA-AA' || g)) from generate_series(10, 19) g;
select test.eq('ten wrong codes, then wait', public.ng_redeem('AAAA-AAAA-AAAA') ->> 'why', 'wait');
select test.as_anon();
select test.throws('visitors get nothing', 'select public.ng_pro_status()');
select test.throws('visitors get no receipts', 'select public.ng_receipts()');
rollback;
\echo PASSED 50_pro
