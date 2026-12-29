-- Checks supabase_push.sql in an EMPTY throwaway database, never the real one. From planner/: psql -v ON_ERROR_STOP=1 -f tests/push.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid, n || '@demo' from generate_series(1, 3) n;
create schema net; create table net.calls (url text);
create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.calls values (url); select 1::bigint $$;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create table public.planner_captures (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, body text not null);
\i supabase_push.sql
\i supabase_push.sql
create table public.t (k text primary key, v text); grant all on public.t to anon, authenticated, service_role;
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int) returns void language sql as $$ select set_config('app.uid', case when n = 0 then '' else '00000000-0000-0000-0000-00000000000' || n end, false) $$;
create function public.phone(e text) returns uuid language sql as $$ select planner_push_on(e, repeat('A', 87), repeat('b', 22), 'ms', '{"pray":true}') $$;
create function public.it(k text, wait interval, title text default 'Zohor') returns jsonb language sql as $$ select jsonb_build_object('k', k, 'at', now() + wait, 'title', title, 'body', 'x', 'go', '#/life/prayer') $$;
create function public.plan(d text, variadic i jsonb[]) returns int language sql as $$ select planner_push_plan(jsonb_build_array(jsonb_build_object('id', d, 'items', to_jsonb(i)))) $$;
\o /dev/null
set role anon;
select me(0);
select fails('visitors cannot sign up', $q$select phone('https://fcm.googleapis.com/a')$q$, 'permission denied');
select fails('visitors cannot take', 'select planner_push_take()', 'permission denied');
set role authenticated;
select fails('no account', $q$select phone('https://fcm.googleapis.com/a')$q$, 'Sign in first');
select me(1);
insert into t select 'a', phone('https://fcm.googleapis.com/a');
insert into t select 'b', phone('https://web.push.apple.com/b');
select fails('only push services', $q$select phone('https://evil.example/fcm.googleapis.com/')$q$, 'reach');
select fails('no look-alike', $q$select phone('https://fcm.googleapis.com.evil.example/x')$q$, 'reach');
select fails('no plain http', $q$select phone('http://fcm.googleapis.com/x')$q$, 'reach');
select eq('same phone, same row', phone('https://fcm.googleapis.com/a')::text, (select v from t where k = 'a'));
select eq('my two', jsonb_array_length(planner_push_mine()), 2);
select fails('no peeking', 'select * from planner_push_queue', 'permission denied');
select fails('no key', 'select * from planner_push_keys', 'permission denied');
select fails('key only for the function', 'select planner_push_key()', 'permission denied');
select fails('take only for the function', 'select planner_push_take()', 'permission denied');
select fails('done only for the function', $q$select planner_push_done('{}', '[]')$q$, 'permission denied');
-- the past, the far future, empty titles and doubles are left out
select eq('planned', plan((select v from t where k = 'a'), it('p|1', '1 hour'), it('p|2', '2 hours'), it('old', '-1 minute'), it('far', '50 days'), it('', '1 hour'), it('n', '1 hour', ''), it('p|1', '3 hours')), 2);
select eq('replaced', plan((select v from t where k = 'a'), it('p|3', '1 hour')), 1);
select me(2);
select eq('not on a stranger''s phone', plan((select v from t where k = 'a'), it('x', '1 hour')), 0);
select eq('a stranger has no phones', planner_push_mine(), '[]'::jsonb);
select eq('no test to a stranger''s phone', planner_push_test('https://fcm.googleapis.com/a', 'Hi', 'x'), false);
select planner_push_off('https://fcm.googleapis.com/a');
reset role;
select eq('still there', (select string_agg(k, ',') from planner_push_queue), 'p|3');
select planner_push_tick();
select eq('nothing due, nobody woken', (select count(*)::int from net.calls), 0);
-- due now: taken once
update planner_push_queue set at = now() - interval '1 minute';
insert into planner_push_queue (device_id, k, at, title) select v::uuid, 'late', now() - interval '1 hour', 'Old news' from t where k = 'a';
select planner_push_tick();
select eq('woken', (select count(*)::int from net.calls), 1);
set role authenticated; select me(1);
select plan((select v from t where k = 'a'), it('p|4', '1 hour'));
set role service_role;
insert into t select 'got', planner_push_take()::text;
select eq('a new plan keeps what is just due; old news is dropped', (select v::jsonb->0->>'k' || jsonb_array_length(v::jsonb) from t where k = 'got'), 'p|31');
select eq('never twice', planner_push_take(), '[]'::jsonb);
-- the push service was busy: tried three times in all
select planner_push_done('{}', (select v::jsonb from t where k = 'got'));
update t set v = planner_push_take() where k = 'got';
select eq('again', (select v::jsonb->0->>'tries' from t where k = 'got'), '1');
select planner_push_done('{}', (select v::jsonb from t where k = 'got'));
update t set v = planner_push_take() where k = 'got';
select planner_push_done('{}', (select v::jsonb from t where k = 'got'));
select eq('then given up', planner_push_take(), '[]'::jsonb);
-- keys are made once
select eq('no key yet', planner_push_key(), null::jsonb);
select planner_push_key('one', '{"d":1}'); select eq('first key stays', planner_push_key('two', '{"d":2}')->>'public', 'one');
-- a test message
set role authenticated; select me(1);
select eq('test', planner_push_test('https://web.push.apple.com/b', 'Hi', 'x'), true); select planner_push_test('https://web.push.apple.com/b', 'Hi', 'x');
set role service_role; select eq('one test', jsonb_array_length(planner_push_take()), 1);
-- someone else signs in on phone a: the old reminders go
set role authenticated; select me(2); select phone('https://fcm.googleapis.com/a'); select me(1); select eq('one left', jsonb_array_length(planner_push_mine()), 1);
reset role; select eq('their queue went too', (select count(*)::int from planner_push_queue), 0);
-- a phone that no longer exists, and a limit of ten
set role service_role; select planner_push_done(array(select v::uuid from t where k = 'b'), '[]');
set role authenticated; select eq('gone', planner_push_mine(), '[]'::jsonb);
select phone('https://fcm.googleapis.com/n' || n) from generate_series(1, 12) n; select eq('ten at most', jsonb_array_length(planner_push_mine()), 10);
select planner_push_off('https://fcm.googleapis.com/n12');
-- a captured payment reaches the owner's phones only, at once
reset role; delete from planner_push_queue; delete from net.calls;
insert into planner_captures (user_id, body) values ('00000000-0000-0000-0000-000000000001', 'You''ve paid RM 1.00 to KEDAI');
select eq('every phone of the owner', (select count(*)::int from planner_push_queue), 9);
select eq('the words of the payment', (select min(title || ': ' || body) from planner_push_queue), 'Bayaran masuk planner: You''ve paid RM 1.00 to KEDAI');
select eq('woken at once', (select count(*)::int from net.calls), 1);
insert into planner_captures (user_id, body) values ('00000000-0000-0000-0000-000000000003', 'RM 2');
select eq('no phone, nobody woken', (select count(*)::int from net.calls), 1);
alter table planner_push_queue rename to gone;
insert into planner_captures (user_id, body) values ('00000000-0000-0000-0000-000000000001', 'RM 3');
alter table gone rename to planner_push_queue;
select eq('kept even if the message cannot be made', (select count(*)::int from planner_captures where body = 'RM 3'), 1);
reset role; delete from auth.users where id = '00000000-0000-0000-0000-000000000001'; select eq('a deleted account leaves nothing', (select count(*)::int from planner_push_devices), 1);
\o
\echo all passed
