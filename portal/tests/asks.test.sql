-- Checks student_pages.sql and student_asks.sql in an EMPTY throwaway database, never the real one.
-- From portal/: psql -v ON_ERROR_STOP=1 -f tests/asks.test.sql <empty database>
\set QUIET on
do $$ begin if exists (select 1 from pg_namespace where nspname = 'auth') then raise exception 'This is not an empty database'; end if; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;
/* as on the real project: what is made in public is open until the script closes it */
alter default privileges in schema public grant execute on functions to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create function public.planner_is_owner(u uuid) returns boolean language sql as $$ select true $$;
create function public.planner_mfa_ok() returns boolean language sql stable as $$ select coalesce(current_setting('app.mfa', true), '') <> 'no' $$;
\i supabase/student_pages.sql
\i supabase/student_pages.sql
\i supabase/student_asks.sql
\i supabase/student_asks.sql
create function public.eq(what text, a anyelement, b anyelement) returns void language plpgsql as $$ begin if a is distinct from b then raise exception '%: got %, wanted %', what, a, b; end if; end $$;
create function public.fails(what text, q text, why text) returns void language plpgsql as $$ begin begin execute q; exception when others then if sqlerrm !~* why then raise exception '%: %', what, sqlerrm; end if; return; end; raise exception '%: was allowed', what; end $$;
create function public.me(n int) returns void language sql as $$ select set_config('app.uid', case when n = 0 then '' else '00000000-0000-0000-0000-00000000000' || n end, false) $$;
create function public.day(n int) returns text language sql as $$ select ((now() at time zone 'Asia/Kuala_Lumpur')::date + n)::text $$;
create function public.pid(c text) returns text language sql as $$ select repeat(c, 22) $$;
create function public.ask(c text, n int, t text) returns text language sql as $$ select portal_ask(pid(c), 'add', day(n), t) ->> 'why' $$;
create function public.mine(c text) returns text language sql as $$ select string_agg((x ->> 't') || (x ->> 's'), ' ' order by x ->> 'd', x ->> 't') from jsonb_array_elements(portal_ask(pid(c)) -> 'asks') x $$;
\o /dev/null
select set_config('app.uid', '00000000-0000-0000-0000-000000000001', false);
insert into portal_pages (id, owner, body) values
  (pid('a'), auth.uid(), jsonb_build_object('n', 'Aida', 'f', pid('f'))), (pid('b'), auth.uid(), jsonb_build_object('n', 'Ben', 'f', pid('f'))),
  (pid('n'), auth.uid(), '{"n":"No times"}'),
  (pid('f'), auth.uid(), jsonb_build_object('free', jsonb_build_array(jsonb_build_array(day(0), '["00:00"]'::jsonb), jsonb_build_array(day(1), '["09:00","10:00","11:00","12:00"]'::jsonb), jsonb_build_array(day(2), '["15:00"]'::jsonb)))),
  (pid('o'), '00000000-0000-0000-0000-000000000002', jsonb_build_object('n', 'Other coach', 'f', pid('f')));
set role anon;
select me(0);
select fails('a visitor cannot read the table', 'select * from portal_asks', 'permission denied');
select fails('a visitor cannot write the table', $q$insert into portal_asks (page, owner, d, t) values (pid('a'), '00000000-0000-0000-0000-000000000001', now(), '09:00')$q$, 'permission denied');
select eq('an unknown page gives nothing', portal_ask(pid('z')), null::jsonb);
select eq('no requests yet', portal_ask(pid('a'))::text, '{"why": "", "asks": []}');
select eq('a free time can be asked', ask('a', 1, '09:00'), '');
select eq('twice is once', ask('a', 1, '09:00'), '');
select eq('it is waiting', mine('a'), '09:00new');
select eq('another student does not see it', mine('b'), null);
select eq('a time that is not offered', ask('a', 1, '20:00'), 'gone');
select eq('the right time on the wrong day', ask('a', 2, '09:00'), 'gone');
select eq('a day that is not offered', ask('a', 5, '09:00'), 'gone');
select eq('a time that has passed', ask('a', 0, '00:00'), 'gone');
select eq('nonsense', portal_ask(pid('a'), 'add', 'x', '1') ->> 'why', 'gone');
select eq('nothing typed', portal_ask(pid('a'), 'add') ->> 'why', 'gone');
select eq('a page without free times', ask('n', 1, '09:00'), 'gone');
select eq('the free-times page itself cannot ask', ask('f', 1, '09:00'), 'gone');
select eq('a page of another coach cannot use these times', ask('o', 1, '09:00'), 'gone');
select eq('two students may ask for the same time', ask('b', 1, '09:00'), '');
select eq('second', ask('a', 1, '10:00'), ''); select eq('third', ask('a', 1, '11:00'), '');
select eq('three waiting at most', ask('a', 1, '12:00'), 'many');
select portal_ask(pid('a'), 'drop', day(1), '11:00');
select eq('taken back', mine('a'), '09:00new 10:00new');
select eq('the other student keeps theirs', mine('b'), '09:00new');
select eq('room again', ask('a', 1, '12:00'), '');
set role authenticated;
select me(2); select eq('another coach sees nothing', (select count(*) from portal_asks), 0::bigint);
update portal_asks set st = 'yes'; 
select me(1); select eq('and changed nothing', (select count(*) from portal_asks where st = 'new'), 4::bigint);
select set_config('app.mfa', 'no', false); select eq('without the two-step code: nothing', (select count(*) from portal_asks), 0::bigint); select set_config('app.mfa', '', false);
select fails('the day of a request cannot be changed', $q$update portal_asks set d = now()$q$, 'permission denied');
select fails('requests cannot be deleted by hand', 'delete from portal_asks', 'permission denied');
select fails('only known answers', $q$update portal_asks set st = 'maybe'$q$, 'check');
update portal_asks set st = 'yes' where page = pid('a') and t = '09:00';
update portal_asks set st = 'no' where page = pid('a') and t = '10:00';
select eq('answered at', (select count(*) from portal_asks where done_at is not null), 3::bigint);
set role anon; select me(0);
select eq('accepted ones show as the next lesson, not here', mine('a'), '10:00no 12:00new');
select portal_ask(pid('a'), 'drop', day(1), '10:00');
select eq('an answer stays', mine('a'), '10:00no 12:00new');
select eq('the same time can be asked again', ask('a', 1, '10:00'), '');
select eq('and then only the new one shows', mine('a'), '10:00new 12:00new');
reset role;
update portal_asks set done_at = now() - interval '4 days' where st = 'no'; update portal_asks set st = 'no' where page = pid('b'); update portal_asks set done_at = now() - interval '4 days' where page = pid('b');
select eq('an old no goes away', mine('b'), null);
insert into portal_asks (page, owner, d, t, st) select pid('b'), '00000000-0000-0000-0000-000000000001', day(1)::date, '09:00', 'off' from generate_series(1, 11);
select eq('twelve a day at most', ask('b', 1, '10:00'), 'many');
update portal_asks set d = day(-31)::date, at = now() - interval '40 days' where page = pid('b');
select eq('next day it works', ask('b', 1, '10:00'), '');
select eq('and the old ones are cleared', (select count(*) from portal_asks where page = pid('b')), 1::bigint);
delete from portal_pages where id = pid('a');
select eq('no page, no requests', (select count(*) from portal_asks where page = pid('a')), 0::bigint);
\o
\echo all passed
