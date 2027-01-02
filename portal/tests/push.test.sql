-- Checks push.sql in an EMPTY throwaway database, never the real one. From portal/: psql -v ON_ERROR_STOP=1 -f tests/push.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;
create schema net; create table net.calls (url text); create table net.broken (x int);
create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language plpgsql as $$ begin if exists (select 1 from net.broken) then raise exception 'no net'; end if; insert into net.calls values (url); return 1; end $$;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create function public.planner_is_owner(u uuid) returns boolean language sql as $$ select true $$;
create function public.planner_mfa_ok() returns boolean language sql stable as $$ select coalesce(current_setting('app.mfa', true), '') <> 'no' $$;
\i supabase/student_pages.sql
\i supabase/student_asks.sql
\i supabase/push.sql
\i supabase/push.sql
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int) returns void language sql as $$ select set_config('app.uid', case when n = 0 then '' else '00000000-0000-0000-0000-00000000000' || n end, false) $$;
create function public.pid(c text) returns text language sql as $$ select repeat(c, 22) $$;
create function public.phone(e text) returns boolean language sql as $$ select portal_push_on(e, repeat('A', 87), repeat('b', 22)) $$;
create function public.ask(t text) returns text language sql as $$ select portal_ask(pid('a'), 'add', '2099-01-06', t) ->> 'why' $$;
\o /dev/null
insert into portal_pages (id, owner, body) values
  (pid('a'), '00000000-0000-0000-0000-000000000001', jsonb_build_object('n', 'Aida', 'f', pid('f'))),
  (pid('f'), '00000000-0000-0000-0000-000000000001', '{"free": [["2099-01-06", ["09:00", "15:30", "12:00", "17:00"]]]}');
set role anon; select me(0);
select fails('visitors cannot sign up', $q$select phone('https://fcm.googleapis.com/a')$q$, 'permission denied');
select fails('visitors cannot take', 'select portal_push_take()', 'permission denied');
select fails('visitors cannot see the key', 'select portal_push_key()', 'permission denied');
select fails('visitors cannot see the phones', 'select * from portal_push_devices', 'permission denied');
select eq('without a phone a request still works', ask('09:00'), '');
set role authenticated; select me(1);
select fails('only push services', $q$select phone('https://evil.example/a')$q$, 'reach');
select fails('not inside the network', $q$select phone('https://fcm.googleapis.com.evil.example/a')$q$, 'reach');
select fails('nothing missing', $q$select portal_push_on('https://fcm.googleapis.com/a', null, 'x')$q$, 'reach');
select set_config('app.mfa', 'no', false); select fails('not without the two-step code', $q$select phone('https://fcm.googleapis.com/a')$q$, 'Sign in'); select set_config('app.mfa', '', false);
select phone('https://fcm.googleapis.com/a'); select phone('https://fcm.googleapis.com/a'); select phone('https://web.push.apple.com/b');
select fails('the coach cannot read the queue by hand', 'select * from portal_push_queue', 'permission denied');
select fails('nor take it', 'select portal_push_take()', 'permission denied');
select me(2); select phone('https://fcm.googleapis.com/other');
reset role; select eq('phones', (select count(*) from portal_push_devices), 3::bigint); select eq('nothing waits', (select count(*) from portal_push_queue), 0::bigint);
set role anon; select me(0); select eq('a request', ask('15:30'), ''); select eq('tapped twice', ask('15:30'), '');
reset role; select eq('called once', (select string_agg(url, ' ') from net.calls), 'https://apbtqdqjlilaixybodiv.supabase.co/functions/v1/portal-push');
set role service_role; create temp table t as select portal_push_take() j; reset role;
select eq('both phones of this coach, not of another', (select string_agg(x ->> 'endpoint', ' ' order by x ->> 'endpoint') from t, jsonb_array_elements(j) x), 'https://fcm.googleapis.com/a https://web.push.apple.com/b');
select eq('the words', (select j -> 0 ->> 'title' || ' / ' || (j -> 0 ->> 'body') || ' / ' || (j -> 0 ->> 'go') from t), 'Aida asks for a lesson / Tue 6 Jan, 3:30pm / asks');
select eq('taken is gone', portal_push_take()::text, '[]');
-- one phone is gone, one could not be reached: again, three times at most
set role service_role; select portal_push_done(array[(select (x ->> 'd')::uuid from t, jsonb_array_elements(j) x where x ->> 'endpoint' like '%apple%')], (select jsonb_agg(x) from t, jsonb_array_elements(j) x)); reset role;
select eq('the phone that is gone', (select count(*) from portal_push_devices), 2::bigint); select eq('the other waits', (select count(*) from portal_push_queue where tries = 1), 1::bigint);
update portal_push_queue set tries = 2; select portal_push_done('{}', (select portal_push_take())); select eq('then it stops', (select count(*) from portal_push_queue), 0::bigint);
-- cancelled before it went out
set role anon; select ask('12:00'); reset role; select eq('waits', (select body from portal_push_queue), 'Tue 6 Jan, 12pm'); update portal_asks set st = 'off' where t = '12:00'; select eq('not sent', portal_push_take()::text, '[]');
-- the sender cannot be called: the request is kept
insert into net.broken values (1); set role anon; select eq('still asked', ask('17:00'), ''); reset role; select eq('kept', (select count(*) from portal_asks where t = '17:00'), 1::bigint); delete from net.broken; delete from net.calls; delete from portal_push_queue;
set role authenticated; select me(1);
select eq('a test', portal_push_test('https://fcm.googleapis.com/a'), true); select eq('not to the phone of someone else', portal_push_test('https://fcm.googleapis.com/other'), false);
reset role; select eq('test goes out', jsonb_array_length(portal_push_take()), 1); select eq('at once', (select count(*) from net.calls), 1::bigint);
set role authenticated; select portal_push_off('https://fcm.googleapis.com/other'); reset role; select eq('off only for myself', (select count(*) from portal_push_devices), 2::bigint);
set role authenticated; select portal_push_off('https://fcm.googleapis.com/a'); select me(2); select phone('https://fcm.googleapis.com/a'); reset role; select eq('a phone that changes hands', (select count(distinct user_id) from portal_push_devices), 1::bigint);
set role authenticated; select phone('https://fcm.googleapis.com/n' || n) from generate_series(1, 14) n; reset role; select eq('ten phones at most', (select count(*) from portal_push_devices), 10::bigint);
set role service_role; select eq('the first key stays', (select portal_push_key('p1', '{"d":1}') ->> 'public') || (portal_push_key('p2', '{"d":2}') ->> 'public'), 'p1p1'); reset role;
\o
\echo all passed
