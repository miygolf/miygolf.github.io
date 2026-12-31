-- Phase 21: course maps shared by a coach.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set carol '''00000000-0000-0000-0000-0000000000ca'''
\set k1 '''aaaaaaaa-0000-4000-8000-000000000001'''
insert into public.coach_links (coach_id, student_id, status) values (:coach, :alice, 'approved'), (:coach, :bob, 'pending'), (:coach2, :carol, 'approved');
insert into public.ng_owners values (:coach);

begin;
select test.as_user(:coach);
select test.eq('coach shares: one approved student', public.share_map(:k1, 'h1', '{"name": "KLGCC", "osm": {"id": 1, "type": "way"}, "loops": []}'), 1);
select test.eq('coach sees it as shared', public.map_news() -> 'mine', jsonb_build_array(jsonb_build_object('course', :k1, 'hash', 'h1')));
select test.eq('and not as from a coach', public.map_news() -> 'coach', '[]'::jsonb);
select test.throws('no writing past the function', $$insert into public.shared_maps (coach_id, course_id, hash, data) values (auth.uid(), gen_random_uuid(), 'x', '{}')$$);
select test.throws('no changing past the function', $$update public.shared_maps set hash = 'x'$$);
select test.throws('only an object', $$select public.share_map(gen_random_uuid(), 'x', '[1]')$$);
commit;

begin;
select test.as_user(:alice);
select test.eq('approved student hears of it', (select jsonb_array_length(public.map_news() -> 'coach')), 1);
select test.eq('with the coach''s name', public.map_news() -> 'coach' -> 0 ->> 'by', 'Coach Iqbal');
select test.eq('and which course it is', public.map_news() -> 'coach' -> 0 -> 'osm', '{"id": 1, "type": "way"}'::jsonb);
select test.eq('and reads it', (select data ->> 'name' from public.shared_maps), 'KLGCC');
select test.eq('the copy gets the same id each time', public.map_news() -> 'coach' -> 0 -> 'as', public.map_news() -> 'coach' -> 0 -> 'as');
with d as (delete from public.shared_maps returning 1) select test.eq('student cannot remove it', (select count(*) from d), 0::bigint);
select test.throws('student cannot share', $$select public.share_map(gen_random_uuid(), 'x', '{}')$$, 'P0001');
select test.as_user(:bob);
select test.eq('pending student hears nothing', public.map_news() -> 'coach', '[]'::jsonb);
select test.eq('and reads nothing', (select count(*) from public.shared_maps), 0::bigint);
select test.as_user(:carol);
select test.eq('another coach''s student neither', (select count(*) from public.shared_maps), 0::bigint);
select test.as_user(:coach2);
select test.eq('nor another coach', (select count(*) from public.shared_maps), 0::bigint);
select test.throws('a coach without Pro cannot share', $$select public.share_map(gen_random_uuid(), 'x', '{}')$$, 'P0001');
select test.as_anon();
select test.throws('visitors: no table', 'select * from public.shared_maps');
select test.throws('visitors: no news', 'select public.map_news()');
commit;

select updated_at as was from public.shared_maps \gset
begin;
select test.as_user(:coach);
select public.share_map(:k1, 'h1', '{"name": "KLGCC", "loops": []}');
select test.eq('the same map again is no news', (select updated_at from public.shared_maps), :'was'::timestamptz);
select public.share_map(:k1, 'h2', '{"name": "KLGCC", "loops": []}');
select test.eq('a changed map is', (select updated_at > :'was'::timestamptz and hash = 'h2' from public.shared_maps), true);
commit;

-- Suspended, then a coach whose Pro ended.
begin;
update public.coach_links set status = 'suspended' where student_id = :alice;
select test.as_user(:alice);
select test.eq('suspended student reads nothing', (select count(*) from public.shared_maps), 0::bigint);
rollback;
begin;
delete from public.ng_owners; insert into public.ng_owners values (:coach2);
select test.as_user(:alice);
select test.eq('nothing new from a coach without Pro', public.map_news() -> 'coach', '[]'::jsonb);
rollback;
begin;
select test.as_user(:coach);
with d as (delete from public.shared_maps returning 1) select test.eq('coach stops sharing', (select count(*) from d), 1::bigint);
commit;
do $$ begin raise notice 'PASSED 60_shared_maps'; end $$;
