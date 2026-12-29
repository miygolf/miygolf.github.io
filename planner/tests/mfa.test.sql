-- Checks supabase_mfa.sql in an EMPTY throwaway database, never the real one. From planner/: psql -v ON_ERROR_STOP=1 -f tests/mfa.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('aal', current_setting('app.aal', true)) $$;
create table auth.mfa_factors (user_id uuid, status text);
insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'owner@demo'), ('00000000-0000-0000-0000-000000000002', 'ali@demo');
insert into auth.mfa_factors values ('00000000-0000-0000-0000-000000000001', 'verified'), ('00000000-0000-0000-0000-000000000002', 'unverified');
\i ../outsource/supabase_setup.sql
grant select, insert, update on public.outsource_records to authenticated;
\i supabase_capture.sql
\i supabase_pro.sql
\i supabase_couple.sql
create table public.planner_push_devices (user_id uuid); create table public.planner_push_queue (k text);
\i supabase_mfa.sql
\i supabase_mfa.sql
insert into public.planner_owners values ('00000000-0000-0000-0000-000000000001');
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int, aal text) returns void language sql as $$ select set_config('app.uid', '00000000-0000-0000-0000-00000000000' || n, false), set_config('app.aal', aal, false) $$;
set role authenticated;
-- the owner has two-step on. With the code (aal2) all works
select me(1, 'aal2');
insert into outsource_records (col, id, data, u) values ('pln_tx', 'a', '{}', 1), ('portal', 'b', '{}', 1);
select eq('with code', count(*)::int, 2) from outsource_records;
select eq('owner', planner_pro_status()->>'owner', 'true');
select eq('link', planner_new_capture_key() like 'nc_%', true);
-- the password alone (aal1): the planner stays shut, the other apps' rows are as before
select me(1, 'aal1');
select eq('password only reads', string_agg(col, ','), 'portal') from outsource_records;
select fails('password only writes', $q$insert into outsource_records (col, id, data, u) values ('pln_tx', 'c', '{}', 1)$q$, 'row-level security');
select fails('password only new link', 'select planner_new_capture_key()', 'Pro needed|Two-step');
select fails('password only makes a code', $q$select planner_make_code('paid', 'x')$q$, 'Only for the owner');
select fails('password only couple', 'select planner_couple_status()', 'Two-step');
-- ali never finished switching it on: nothing changes for him
select me(2, 'aal1');
insert into outsource_records (col, id, data, u) values ('pln_tx', 'd', '{}', 1);
select eq('without two-step', count(*)::int, 1) from outsource_records;
\echo mfa.test.sql passed
