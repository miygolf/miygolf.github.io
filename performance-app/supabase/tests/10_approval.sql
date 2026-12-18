-- Phase 9: coach-approved students.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set carol '''00000000-0000-0000-0000-0000000000ca'''

-- A round for Alice, a lesson note, to prove what the coach can / cannot see.
insert into public.rounds (id, user_id, data, played_at, status, deleted, updated_at)
values ('10000000-0000-0000-0000-000000000001', :alice, '{}'::jsonb, now(), 'complete', false, now());

begin;
select test.as_user(:alice);
-- Alice asks to join: starts pending.
select test.eq('link starts pending', (select status from public.link_coach('qbal22')), 'pending');
select test.eq('asking twice keeps one pending request', (select count(*) from public.link_coach('QBAL22')), 1::bigint);
select test.eq('my_coaches shows pending', (select status from public.my_coaches() limit 1), 'pending');
update public.coach_links set status='approved' where student_id = :alice;  -- no update policy: changes 0 rows
select test.eq('self-update changed nothing', (select status from public.coach_links where student_id = :alice), 'pending');
select test.throws('student cannot call set_client_status on own link', $$select public.set_client_status('00000000-0000-0000-0000-00000000a11c','approved')$$, 'P0002');
select test.throws('student cannot insert an approved link', $$insert into public.coach_links (coach_id, student_id, status) values ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000a11c','approved')$$);
select test.throws('wrong code', $$select public.link_coach('NOPE22')$$, 'P0002');
commit;

begin;
select test.as_user(:coach);
select test.eq('coach sees the request in coach_clients', (select count(*) from public.coach_clients() where status='pending' and full_name='Alice Tan'), 1::bigint);
select test.eq('pending student profile is closed to the coach', (select count(*) from public.profiles where id = :alice), 0::bigint);
select test.eq('pending student rounds are closed to the coach', (select count(*) from public.rounds where user_id = :alice), 0::bigint);
select test.throws('coach cannot write a note for a pending student', $$insert into public.coach_notes (id, student_id, kind, title) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000a11c', 'lesson', 'x')$$);
select test.throws('cannot suspend a pending request', $$select public.set_client_status('00000000-0000-0000-0000-00000000a11c','suspended')$$, '22023');
select test.throws('bad status', $$select public.set_client_status('00000000-0000-0000-0000-00000000a11c','banana')$$, '22023');
select test.eq('approve', public.set_client_status(:alice, 'approved'), 'approved');
select test.eq('approved profile is open', (select count(*) from public.profiles where id = :alice), 1::bigint);
select public.set_client_status(:alice, 'suspended');
select test.eq('suspended profile is closed', (select count(*) from public.profiles where id = :alice), 0::bigint);
select test.throws('coach cannot write a note for a suspended student', $$insert into public.coach_notes (id, student_id, kind, title) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000a11c', 'lesson', 'x')$$);
select test.eq('still listed (as suspended)', (select status from public.coach_clients() where student_id = :alice), 'suspended');
select public.set_client_status(:alice, 'approved');
select test.eq('reactivated', (select status from public.coach_clients() where student_id = :alice), 'approved');
insert into public.coach_notes (id, student_id, kind, title) values ('20000000-0000-0000-0000-000000000001', :alice, 'lesson', 'Grip');
select test.eq('coach can write once approved', (select count(*) from public.coach_notes), 1::bigint);
commit;

begin;
select test.as_user(:coach2);
select test.eq('another coach cannot see the link', (select count(*) from public.coach_clients()), 0::bigint);
select test.throws('another coach cannot approve it', $$select public.set_client_status('00000000-0000-0000-0000-00000000a11c','suspended')$$, 'P0002');
select test.eq('another coach cannot read the note', (select count(*) from public.coach_notes), 0::bigint);
commit;

begin;
select test.as_user(:bob);
select test.eq('another student cannot see links', (select count(*) from public.coach_links), 0::bigint);
select test.eq('another student cannot read the note', (select count(*) from public.coach_notes), 0::bigint);
commit;

-- Existing links (made before this migration) stay approved: simulate by backfill semantics.
begin;
select test.as_user(:alice);
select test.eq('student keeps own lesson history', (select count(*) from public.coach_notes), 1::bigint);
select public.link_coach('TWTWT2');
commit;
begin;
select test.as_user(:alice);
delete from public.coach_links where coach_id = :coach2;
select test.eq('student can withdraw a request', (select count(*) from public.coach_links where coach_id = :coach2), 0::bigint);
commit;

select 'phase 9 approval: ALL PASSED' as result;
