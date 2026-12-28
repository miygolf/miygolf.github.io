-- Checks supabase_couple.sql in an EMPTY throwaway database, never the real one. From planner/: psql -v ON_ERROR_STOP=1 -f tests/couple.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid, n || '@demo' from generate_series(1, 6) n;
\i ../outsource/supabase_setup.sql
\i supabase_capture.sql
\i supabase_pro.sql
\i supabase_couple.sql
\i supabase_couple.sql
insert into public.planner_owners values ('00000000-0000-0000-0000-000000000001');
insert into public.planner_pro values ('00000000-0000-0000-0000-000000000002', 'paid', now() + interval '100 days');
create table public.t (k text primary key, v text); grant all on public.t to anon, authenticated;
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int) returns void language sql as $$ select set_config('app.uid', case when n = 0 then '' else '00000000-0000-0000-0000-00000000000' || n end, false) $$;
create function public.cid() returns uuid language sql as $$ select (planner_couple_status()->'couple'->>'id')::uuid $$;
-- as a phone sends it: insert, or change what is there
create function public.send(c text, i text, d jsonb, n bigint, del boolean default false, cp uuid default null) returns void language sql as $$
  insert into planner_shared (couple_id, col, id, data, deleted, u) values (coalesce(cp, cid()), c, i, d, del, n)
  on conflict (couple_id, col, id) do update set data = excluded.data, deleted = excluded.deleted, u = excluded.u $$;
set role authenticated;
-- 2 is Ali (Pro), 3 is Siti (free), 4 and 5 are strangers, 5 has no Pro
select me(3);
select eq('siti starts free', planner_pro_status()->>'pro', 'false');
select fails('free cannot invite', $q$select planner_couple_invite('Siti')$q$, 'Pro needed');
select fails('no couple, no writing', $q$select send('shop','x','{}',1,false,'00000000-0000-0000-0000-0000000000aa')$q$, 'row-level security');
select me(2);
select fails('a name is needed', $q$select planner_couple_invite('  ')$q$, 'Name needed');
insert into t select 'c', planner_couple_invite('Ali')->'invite'->>'code';
select eq('code looks right', v ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$', true) from t where k = 'c';
select eq('same code again', planner_couple_invite('Ali')->'invite'->>'code', v) from t where k = 'c';
select eq('not with yourself', planner_couple_join(v, 'Ali')->>'why', 'self') from t where k = 'c';
select fails('nobody reads ' || x, 'select * from ' || x, 'permission denied') from unnest(array['planner_couples', 'planner_couple_invites']) x;
select fails('nobody asks about others: ' || x, format('select %s(%L)', x, '00000000-0000-0000-0000-000000000001'), 'permission denied') from unnest(array['planner_own_pro', 'planner_spouse', 'planner_is_pro']) x;
select fails('no couple by hand', $q$insert into planner_couples (a, b, a_name, b_name) values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'x', 'y')$q$, 'permission denied');
-- a cancelled invite stops working
select eq('cancel', planner_couple_cancel(), true);
select me(3); select eq('cancelled code', planner_couple_join(v, 'Siti')->>'why', 'wrong') from t where k = 'c';
select me(2); update t set v = planner_couple_invite('Ali')->'invite'->>'code' where k = 'c';
-- Siti joins, small letters and spaces
select me(3);
select eq('join', planner_couple_join(' ' || lower(replace(v, '-', ' ')), 'Siti')->>'ok', 'true') from t where k = 'c';
select eq('names', planner_couple_status()->'couple'->'spouse'->>'name', 'Ali'); select eq('own name', planner_couple_status()->'couple'->>'name', 'Siti');
select eq('siti has pro', planner_pro_status()->>'pro', 'true'); select eq('through ali', planner_pro_status()->>'kind', 'couple');
select eq('until as ali', round(extract(epoch from (planner_pro_status()->>'until')::timestamptz - now()) / 86400)::int, 100);
select eq('capture opens', planner_new_capture_key() like 'nc_%', true);
select fails('no invite of a third', $q$select planner_couple_invite('Siti')$q$, 'Already sharing');
select eq('no second couple', planner_couple_join('AAAA-AAAA-AAAA', 'Siti')->>'why', 'mine');
insert into t select 'cp', cid()::text;
-- a stranger with the used code, and with the couple's number
select me(4);
select eq('used code', planner_couple_join(v, 'X')->>'why', 'wrong') from t where k = 'c';
select fails('stranger writes', format($q$select send('shop','x','{}',1,false,%L)$q$, v), 'row-level security') from t where k = 'cp';
-- both write; the other sees it; private rows stay private
select me(2); select send('shop', 's1', '{"id":"s1","title":"Milk"}', 10); select send('fam', 'p1', '{"id":"p1","amt":50,"kind":"exp"}', 10);
select send('fam', 'p2', '{"id":"p2","amt":300.5,"kind":"save","sav":"g"}', 10); select send('savs', 'g', '{"id":"g","name":"Umrah","start":100,"own":"x"}', 10); select send('bills', 'b1', '{"id":"b1","pay":"x","own":"x","mine":{"00000000-0000-0000-0000-000000000002":{"acc":"a1"},"00000000-0000-0000-0000-000000000003":{"acc":"z9"}}}', 10);
insert into outsource_records (col, id, data, u) values ('pln_tx', 'secret', '{"amt":1}', 5), ('pln_shop', 's1', null, 99);
select me(3);
select eq('siti sees', count(*)::int, 5) from planner_shared; select eq('not his planner', count(*)::int, 0) from outsource_records;
select send('shop', 's1', '{"id":"s1","title":"Milk","done":true}', 20); select eq('she ticks it', data->>'done', 'true') from planner_shared where id = 's1';
select send('shop', 's1', '{"id":"s1","title":"Old"}', 15); select eq('older edit loses', data->>'title', 'Milk') from planner_shared where id = 's1';
select send('fam', 'p1', '{"id":"p1","amt":1}', 30); select eq('his payment is his', data->>'amt', '50') from planner_shared where id = 'p1';
select send('fam', 'p3', '{"id":"p3","amt":20,"kind":"save","sav":"g"}', 10); select send('shop', 's2', null, 12, true);
select fails('no real delete', 'delete from planner_shared', 'permission denied');
select fails('unknown list', $q$select send('tx','x','{}',1)$q$, 'check constraint');
update planner_shared set couple_id = '00000000-0000-0000-0000-0000000000aa', col = 'shop'; select eq('nothing moves', count(*)::int, 7) from planner_shared where couple_id = cid(); select eq('lists stay', count(*)::int, 2) from planner_shared where col = 'shop';
select me(4); select eq('stranger sees nothing', count(*)::int, 0) from planner_shared;
reset role; set role anon; select me(0); select fails('not signed in', 'select * from planner_shared', 'permission denied'); select fails('anon status', 'select planner_couple_status()', 'permission denied');
-- Ali's year ends: both can read, nobody writes
reset role; update planner_pro set until = now() - interval '1 day'; set role authenticated; select me(3);
select eq('siti is free again', planner_pro_status()->>'pro', 'false'); select eq('paused', planner_couple_status()->>'on', 'false'); select eq('still readable', count(*)::int, 7) from planner_shared;
select fails('no writing', $q$select send('shop','s9','{}',50)$q$, 'row-level security'); select fails('no changing', $q$select send('shop','s1','{}',50)$q$, 'row-level security');
-- her own code opens it for both
reset role; insert into planner_pro values ('00000000-0000-0000-0000-000000000003', 'paid', now() + interval '30 days'); set role authenticated; select me(2);
select eq('ali through siti', planner_pro_status()->>'kind', 'couple'); select send('shop', 's3', '{"id":"s3"}', 60);
-- the end: both keep a copy, without the marks and without the other's payments
select eq('leave', planner_couple_leave(), true); select eq('leave twice', planner_couple_leave(), false);
select eq('ali keeps', (select string_agg(col || '/' || id, ' ' order by col, id) from outsource_records where not deleted), 'pln_bills/b1 pln_savs/g pln_shop/s1 pln_shop/s3 pln_tx/secret');
select eq('over his own mark', u, 100::bigint) from outsource_records where id = 's1'; select eq('no marks, his own account stays', data, '{"id":"b1","acc":"a1"}'::jsonb) from outsource_records where id = 'b1';
select eq('goal total, ali', data->>'start', '120') from outsource_records where id = 'g';
select eq('nothing shared', count(*)::int, 0) from planner_shared; select eq('no pro left', planner_pro_status()->>'pro', 'false');
select me(3); select eq('siti keeps', count(*)::int, 4) from outsource_records; select eq('her own account stays', data->>'acc', 'z9') from outsource_records where id = 'b1'; select eq('goal total, siti', data->>'start', '400.5') from outsource_records where id = 'g';
-- the owner shares; the spouse has Pro without an end; a deleted account leaves the copy with the other
select me(1); update t set v = planner_couple_invite('Owner')->'invite'->>'code' where k = 'c';
select me(5); select eq('join owner', planner_couple_join(v, 'Five')->>'ok', 'true') from t where k = 'c'; select eq('no end', planner_pro_status()->'until', 'null'::jsonb); select eq('not an owner', planner_pro_status()->>'owner', 'false');
select send('events', 'e1', '{"id":"e1"}', 5); reset role; delete from auth.users where id = '00000000-0000-0000-0000-000000000005'; set role authenticated; select me(1);
select eq('copy stays', count(*)::int, 1) from outsource_records where col = 'pln_events' and not deleted; select eq('no couple left', planner_couple_status()->'couple', 'null'::jsonb);
-- an old invite, a payer without Pro, and too many wrong codes
update t set v = planner_couple_invite('Owner')->'invite'->>'code' where k = 'c'; reset role; update planner_couple_invites set until = now() - interval '1 minute'; set role authenticated; select me(6);
select eq('too old', planner_couple_join(v, 'Six')->>'why', 'wrong') from t where k = 'c';
select me(1); select eq('a new code', planner_couple_invite('Owner')->'invite'->>'code' <> v, true) from t where k = 'c'; update t set v = planner_couple_status()->'invite'->>'code' where k = 'c';
reset role; delete from planner_owners; set role authenticated; select me(6); select eq('inviter lost pro', planner_couple_join(v, 'Six')->>'why', 'pro') from t where k = 'c';
select eq('wrong ' || n, planner_couple_join('AAAA-AAAA-AAA' || n, 'Six')->>'why', 'wrong') from generate_series(1, 9) n; select eq('too many', planner_couple_join('x', 'Six')->>'why', 'wait');
\echo all passed
