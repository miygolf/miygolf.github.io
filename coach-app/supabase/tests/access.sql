\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
insert into public.coach_links (coach_id, student_id, status) values (:coach, :alice, 'approved'), (:coach, :bob, 'pending');
create function test.add_swing(n int, who uuid, share boolean default true) returns uuid language plpgsql as $$
declare i uuid := ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid; begin
  insert into public.swing_analyses (id, user_id, view, club, score, confidence, report, anchors, media_path, shared, reviewed_at)
  values (i, who, 'face', 'iron', 80, .8, '{}', '{}', who || '/' || i || '.swing', share, now()); return i; end $$;
grant execute on all functions in schema test to public;

begin; select test.as_user(:alice);
select test.add_swing(1, :alice); select test.add_swing(2, :alice, false);
select test.eq('a player cannot mark their own swing as reviewed', (select count(*) from public.swing_analyses where reviewed_at is not null), 0::bigint);
select test.throws('cannot save a swing for somebody else', format('select test.add_swing(3, %L)', :bob), '42501');
select test.throws('cannot point a swing at somebody else''s file', format('insert into public.swing_analyses (id, view, club, report, anchors, media_path) values (gen_random_uuid(), ''face'', ''iron'', ''{}'', ''{}'', %L)', :bob || '/x.swing'), '42501');
select test.throws('a score above 100 is refused', $q$update public.swing_analyses set score = 101$q$, '23514');
insert into storage.objects (bucket_id, name, metadata) values ('swing-media', :alice || '/10000000-0000-0000-0000-000000000001.swing', '{"size": 3000000}'), ('swing-media', :alice || '/10000000-0000-0000-0000-000000000002.swing', '{"size": 3000000}');
select test.throws('cannot upload to another folder', format('insert into storage.objects (bucket_id, name) values (''swing-media'', %L)', :bob || '/10000000-0000-0000-0000-000000000001.swing'), '42501');
select test.throws('cannot upload odd file names', format('insert into storage.objects (bucket_id, name) values (''swing-media'', %L)', :alice || '/../x.swing'), '42501');
insert into public.swing_profiles (level) values ('advanced');
insert into public.swing_practice (id, drill) values (gen_random_uuid(), 'step');
select test.throws('a player cannot write a review', format('insert into public.swing_reviews (analysis_id, coach_id, student_id) values (''10000000-0000-0000-0000-000000000001'', %L, %L)', :alice, :alice), '42501');
select test.throws('a player cannot write AI notes', $q$insert into public.swing_insights (analysis_id, user_id, status) values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'done')$q$, '42501');
select test.throws('a player cannot see or reset the AI counter', $q$delete from public.swing_insight_uses$q$, '42501');
commit; select test.reset();

begin; select test.as_user(:bob);
select test.add_swing(10, :bob);
select test.eq('another player sees none of Alice''s swings', (select count(*) from public.swing_analyses where user_id = :alice), 0::bigint);
select test.eq('or files', (select count(*) from storage.objects), 0::bigint);
select test.throws('another player cannot ask for AI notes on them', $q$select public.swing_insight_claim('10000000-0000-0000-0000-000000000001')$q$, '42501');
commit; select test.reset();

begin; select test.as_user(:coach);
select test.eq('coach sees shared swings of approved golfers only', (select count(*) from public.swing_analyses), 1::bigint);
select test.eq('coach sees the shared file only', (select count(*) from storage.objects), 1::bigint);
select test.eq('coach reads the golf profile', (select level from public.swing_profiles), 'advanced');
select test.eq('coach reads practice', (select count(*) from public.swing_practice), 1::bigint);
update public.swing_analyses set score = 1;
select test.eq('coach cannot change the swing itself', (select score from public.swing_analyses), 80);
insert into public.swing_reviews (analysis_id, student_id, comment) values ('10000000-0000-0000-0000-000000000001', :alice, 'draft');
select test.eq('coach name comes from the server', (select coach_name from public.swing_reviews), 'Coach Iqbal');
select test.throws('cannot review a private swing', format('insert into public.swing_reviews (analysis_id, student_id) values (''10000000-0000-0000-0000-000000000002'', %L)', :alice), '42501');
select test.throws('cannot review a pending golfer', format('insert into public.swing_reviews (analysis_id, student_id) values (''10000000-0000-0000-0000-000000000010'', %L)', :bob), '42501');
select test.throws('cannot give a pending golfer a drill', format('insert into public.swing_assignments (student_id, drill) values (%L, ''step'')', :bob), '42501');
insert into public.swing_programmes (id, student_id, title) values ('20000000-0000-0000-0000-000000000001', :alice, 'Weight shift');
insert into public.swing_assignments (student_id, drill, programme_id) values (:alice, 'step', '20000000-0000-0000-0000-000000000001');
commit; select test.reset();

begin; select test.as_user(:alice);
select test.eq('a draft review is hidden from the player', (select count(*) from public.swing_reviews), 0::bigint);
select test.eq('player sees the programme', (select count(*) from public.swing_programmes), 1::bigint);
select test.eq('player sees the drill', (select count(*) from public.swing_assignments), 1::bigint);
update public.swing_assignments set reps = 'none'; delete from public.swing_programmes;
select test.eq('player cannot change what the coach set', (select count(*) from public.swing_assignments a join public.swing_programmes p on p.id = a.programme_id where a.reps = ''), 1::bigint);
commit; select test.reset();
begin; select test.as_user(:coach); update public.swing_reviews set published = true, comment = 'Good work'; commit; select test.reset();
begin; select test.as_user(:alice);
select test.eq('a published review reaches the player', (select comment from public.swing_reviews), 'Good work');
select test.eq('and the swing is marked reviewed', (select count(*) from public.swing_analyses where reviewed_at is not null), 1::bigint);
update public.swing_reviews set comment = 'hacked'; select test.eq('player cannot edit it', (select comment from public.swing_reviews), 'Good work');
update public.swing_analyses set reviewed_at = null, note = 'x' where id = '10000000-0000-0000-0000-000000000001';
select test.eq('player cannot clear the reviewed mark', (select count(*) from public.swing_analyses where reviewed_at is not null), 1::bigint);
select test.eq('AI look: first ask goes', public.swing_insight_claim('10000000-0000-0000-0000-000000000001'), 'go');
select test.eq('AI look: double tap does not pay twice', public.swing_insight_claim('10000000-0000-0000-0000-000000000001'), 'working');
commit; select test.reset();
insert into public.swing_insight_uses (user_id) select :alice from generate_series(1, 4);
begin; select test.as_user(:alice);
select test.eq('AI look: daily limit', public.swing_insight_claim('10000000-0000-0000-0000-000000000002'), 'limit');
select test.throws('31st swing in a day is refused', format('select test.add_swing(n, %L) from generate_series(100, 130) n', :alice), 'P0001');
commit; select test.reset();
begin; select test.as_user(:coach2);
select test.eq('another coach sees nothing', (select (select count(*) from public.swing_analyses) + (select count(*) from public.swing_reviews) + (select count(*) from public.swing_practice) + (select count(*) from storage.objects)), 0::bigint);
commit; select test.reset();
update public.coach_links set status = 'suspended' where student_id = :alice;
begin; select test.as_user(:coach);
select test.eq('a suspended link closes everything at once', (select (select count(*) from public.swing_analyses) + (select count(*) from public.swing_reviews) + (select count(*) from public.swing_assignments) + (select count(*) from storage.objects)), 0::bigint);
commit; select test.reset();
begin; select test.as_anon();
select test.throws('visitors read nothing', 'select * from public.swing_analyses', '42501');
select test.throws('visitors cannot claim', $q$select public.swing_insight_claim('10000000-0000-0000-0000-000000000001')$q$, '42501');
commit; select test.reset();
\echo PASSED access
