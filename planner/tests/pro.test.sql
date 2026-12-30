-- Checks supabase_capture.sql and supabase_pro.sql in an EMPTY throwaway database, never the real one. From planner/: psql -v ON_ERROR_STOP=1 -f tests/pro.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'owner@demo'), ('00000000-0000-0000-0000-000000000002', 'ali@demo'), ('00000000-0000-0000-0000-000000000003', 'siti@demo');
\i supabase_capture.sql
\i supabase_pro.sql
\i supabase_pro.sql
insert into public.planner_owners values ('00000000-0000-0000-0000-000000000001');
create table public.t (k text primary key, v text); grant all on public.t to anon, authenticated;
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int) returns void language sql as $$ select set_config('app.uid', case when n = 0 then '' else '00000000-0000-0000-0000-00000000000' || n end, false) $$;
set role authenticated;
-- ali has no Pro
select me(2);
select eq('ali starts free', planner_pro_status()->>'pro', 'false');
select fails('free cannot make a link', 'select planner_new_capture_key()', 'Pro needed');
select fails('ali makes a code', $q$select planner_make_code('paid','x')$q$, 'Only for the owner');
select fails('ali lists codes', 'select planner_list_codes()', 'Only for the owner');
select fails('ali stops a code', $q$select planner_stop_code('x')$q$, 'Only for the owner');
select fails('ali reads ' || x, 'select * from ' || x, 'permission denied') from unnest(array['planner_codes', 'planner_pro', 'planner_owners', 'planner_code_tries', 'planner_capture_keys']) x;
select fails('ali gives himself Pro', $q$insert into planner_pro values ('00000000-0000-0000-0000-000000000002','paid',now()+interval '9 years')$q$, 'permission denied');
select fails('ali asks about others', $q$select planner_is_pro('00000000-0000-0000-0000-000000000001')$q$, 'permission denied');
-- the owner makes codes
select me(1);
select eq('owner has Pro', planner_pro_status()->>'pro', 'true'); select eq('owner is owner', planner_pro_status()->>'owner', 'true');
insert into t select 'c' || n, planner_make_code(case when n = 2 then 'student' else 'paid' end, 'Demo ' || n) from generate_series(1, 4) n;
select eq('code looks right', bool_and(v ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'), true) from t;
select fails('odd kind', $q$select planner_make_code('gift')$q$, 'check');
-- ali types his code, small letters and spaces
select me(2);
select eq('redeem', planner_redeem(' ' || lower(replace(v, '-', ' ')) || ' ')->>'ok', 'true') from t where k = 'c1';
select eq('one year', round(extract(epoch from (planner_pro_status()->>'until')::timestamptz - now()) / 86400)::int, 365);
select eq('kind', planner_pro_status()->>'kind', 'paid');
select eq('same code again', planner_redeem(v)->>'why', 'yours') from t where k = 'c1';
insert into t select 'key', planner_new_capture_key();
select eq('second code adds', planner_redeem(v)->>'ok', 'true') from t where k = 'c3';
select eq('two years', round(extract(epoch from (planner_pro_status()->>'until')::timestamptz - now()) / 86400)::int, 730);
-- his two receipts, made by themselves
select eq('receipts', jsonb_array_length(planner_receipts()), 2);
select eq('receipt', (planner_receipts()->1) - array['made', 'used'], '{"no":1,"amount":79.00,"payer":"Demo 1","email":"ali@demo","stopped":null,"days":365}'::jsonb);
-- siti: a used code, then ten wrong ones
select me(3);
select eq('used code', planner_redeem(v)->>'why', 'used') from t where k = 'c1';
select eq('wrong ' || n, planner_redeem('AAAA-AAAA-AAA' || n)->>'why', 'wrong') from generate_series(0, 9) n;
select eq('too many', planner_redeem(v)->>'why', 'wait') from t where k = 'c2';
select fails('still free', 'select planner_new_capture_key()', 'Pro needed');
reset role; update planner_code_tries set at = at - interval '2 hours'; set role authenticated;
select eq('nobody else''s receipts', jsonb_array_length(planner_receipts()), 0);
select eq('student code later', planner_redeem(v)->>'kind', 'student') from t where k = 'c2';
select eq('a free code has no receipt', jsonb_array_length(planner_receipts()), 0);
-- capture through ali's link, as the phone does it: not signed in
reset role; set role anon; select me(0);
select fails('anon types a code', $q$select planner_redeem('x')$q$, 'permission denied'); select fails('anon receipts', 'select planner_receipts()', 'permission denied'); select fails('anon status', 'select planner_pro_status()', 'permission denied');
select eq('capture', planner_capture(v, 'You paid RM9.90 to DEMO'), 'ok') from t where k = 'key';
select eq('no money', planner_capture(v, 'Hello'), 'skipped') from t where k = 'key'; select eq('otp', planner_capture(v, 'OTP 1234 for RM5'), 'skipped') from t where k = 'key';
-- a refund: the days go, capture stops, the inbox stays readable
reset role; set role authenticated; select me(1);
select eq('stop ' || k, planner_stop_code(v), true) from t where k in ('c1', 'c3', 'c4'); select eq('stop twice', planner_stop_code(v), false) from t where k = 'c1';
select eq('list', jsonb_array_length(planner_list_codes()), 4); select eq('list knows who', (select x->>'email' from jsonb_array_elements(planner_list_codes()) x, t where k = 'c2' and x->>'code' = v), 'siti@demo');
select eq('numbers run on, students have none', (select string_agg(coalesce(x->>'no', '-'), ' ' order by x->>'note') from jsonb_array_elements(planner_list_codes()) x), '1 - 2 3');
insert into t select 'c5', planner_make_code('paid', '', 50); select eq('another price, no name', (select (x->>'amount') || coalesce(x->>'payer', '-') from jsonb_array_elements(planner_list_codes()) x, t where k = 'c5' and x->>'code' = v), '50.00-');
select me(2);
select eq('a stopped receipt says so', planner_receipts()->0->>'stopped' is not null, true);
select eq('ali is free again', planner_pro_status()->>'pro', 'false'); select fails('no new link', 'select planner_new_capture_key()', 'Pro needed');
select eq('inbox still there', count(*)::int, 1) from planner_captures;
select eq('stopped code says so, ' || n, planner_redeem(v)->>'why', 'stopped') from t, generate_series(1, 12) n where k = 'c4'; -- a stopped code is not a guess, so it is not counted
select eq('a wrong code is still wrong', planner_redeem('AAAA-AAAA-AAAA')->>'why', 'wrong');
reset role; set role anon; select me(0);
select eq('capture refused', left(planner_capture(v, 'You paid RM1.00 to DEMO 2'), 26), 'Nusa Planner Pro has ended') from t where k = 'key';
select fails('bad key', $q$select planner_capture('nc_x','RM1')$q$, 'Unknown key');
reset role; select eq('nothing added', count(*)::int, 1) from planner_captures;
-- codes from before there were receipts: a number for the live paid one, no name, and nothing changes when the file is run again
insert into planner_codes (code, kind, note, stopped_at) values ('OLD1', 'paid', 'private words', null), ('OLD2', 'paid', '', now()), ('OLD3', 'student', '', null);
\i supabase_pro.sql
\i supabase_pro.sql
select eq('old codes', string_agg(code || ':' || coalesce(no::text, '-') || ':' || coalesce(amount::text, '-') || ':' || coalesce(payer, '-'), ' ' order by code), 'OLD1:5:79.00:- OLD2:-:-:- OLD3:-:-:-') from planner_codes where code like 'OLD%';
select eq('numbers stay', string_agg(no::text, ' ' order by no), '1 2 3 4 5') from planner_codes;
\echo all passed
