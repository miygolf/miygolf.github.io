-- =============================================================================
-- Phase 7 test-suite: phone push subscriptions and the push copy in the
-- delivery queue, the storage clean-up queue, anonymising students (erasure
-- request and retention period), removing videos after consent is withdrawn,
-- and a security / performance audit of the whole schema.
-- People from suite 10: …01 admin, …02 manager, …05 Sam, …06 Siti.
-- New here: …10 Ron (adult student who leaves the academy).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create function tests.ron() returns uuid language sql stable security definer as $$
  select id from public.students where first_name = 'Ron' or (anonymised_at is not null and created_at > now() - interval '1 hour') order by created_at desc limit 1;
$$;
create function tests.subs(p_profile uuid) returns integer language sql stable security definer as $$
  select count(*)::integer from public.push_subscriptions where profile_id = p_profile;
$$;
grant execute on all functions in schema tests to authenticated, anon, service_role;

-- Clear what earlier suites queued so the worker tests see only their own rows.
update public.notification_outbox set status = 'sent', sent_at = now() where status = 'pending';
update public.system_settings set value = 'false' where key = 'notifications.whatsapp_enabled';

-- A browser push subscription looks like this.
\set ep1 '''https://fcm.googleapis.com/fcm/send/device-one'''
\set key '''BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'''
\set auth '''tBHItJI5svbpez7KI4CCXg'''

-- -----------------------------------------------------------------------------
-- 1. Push subscriptions: own device only, checked, moved on a shared phone
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select public.save_push_subscription(:ep1, :key, :auth, 'Chrome on Android');
select public.save_push_subscription(:ep1, :key, :auth, 'Chrome on Android');  -- again: no duplicate
select tests.expect_fail($$select public.save_push_subscription('http://evil.test/x', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg')$$,
  'P0001', 'plain http endpoints are refused');
select tests.expect_fail($$select public.save_push_subscription('https://fcm.googleapis.com/x', 'short', 'tBHItJI5svbpez7KI4CCXg')$$,
  'P0001', 'malformed keys are refused');
commit;
do $$ begin
  perform tests.assert(tests.subs('a0000000-0000-0000-0000-000000000005') = 1, 'Sam has one device');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
select public.delete_push_subscription(:ep1);   -- not hers: nothing happens
commit;
do $$ begin
  perform tests.assert(tests.subs('a0000000-0000-0000-0000-000000000005') = 1, 'nobody removes another person''s device');
end $$;

-- -----------------------------------------------------------------------------
-- 2. Queue: a push copy only for people with a device and while push is on
-- -----------------------------------------------------------------------------
do $$
declare n uuid;
begin
  n := tests.ping('a0000000-0000-0000-0000-000000000005');
  perform tests.assert(tests.outbox(n) = 'email,push', 'Sam gets email and push: ' || tests.outbox(n));
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  perform tests.assert(tests.outbox(n) = 'email', 'Siti has no device: ' || tests.outbox(n));
  update public.system_settings set value = 'false' where key = 'notifications.push_enabled';
  n := tests.ping('a0000000-0000-0000-0000-000000000005');
  perform tests.assert(tests.outbox(n) = 'email', 'push switched off academy-wide');
  update public.system_settings set value = 'true' where key = 'notifications.push_enabled';
end $$;

begin;
set local role service_role;
do $$
declare r record; v_push integer := 0;
begin
  for r in select * from public.claim_outbox(50) loop
    if r.channel = 'push' then
      v_push := v_push + 1;
      perform tests.assert(r.recipient_id = 'a0000000-0000-0000-0000-000000000005', 'the worker learns whose devices to use');
    end if;
    perform public.finish_outbox(r.id, 'sent');
  end loop;
  perform tests.assert(v_push = 1, 'one push message claimed: ' || v_push);
end $$;
commit;

-- Siti takes over the shared phone: it is hers now, Sam's copy is gone.
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');
set local role authenticated;
select public.save_push_subscription(:ep1, :key, :auth, 'Chrome on Android');
commit;
do $$
declare n uuid;
begin
  perform tests.assert(tests.subs('a0000000-0000-0000-0000-000000000005') = 0
    and tests.subs('a0000000-0000-0000-0000-000000000006') = 1, 'a shared phone belongs to whoever turned notifications on last');
  n := tests.ping('a0000000-0000-0000-0000-000000000005');
  perform tests.assert(tests.outbox(n) = 'email', 'Sam''s news no longer goes to that phone');
end $$;

-- A push copy queued before the device was removed is skipped, not sent.
do $$
declare n uuid;
begin
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  perform tests.assert(tests.outbox(n) = 'email,push', 'queued for Siti''s phone');
  delete from public.push_subscriptions where profile_id = 'a0000000-0000-0000-0000-000000000006';
end $$;
begin;
set local role service_role;
do $$
declare r record;
begin
  for r in select * from public.claim_outbox(50) loop
    perform tests.assert(r.channel <> 'push', 'a push without a device is never handed to the worker');
    perform public.finish_outbox(r.id, 'sent');
  end loop;
end $$;
commit;
do $$ begin
  perform tests.assert((select count(*) from public.notification_outbox where channel = 'push' and status = 'skipped') >= 1,
    'and is marked skipped');
end $$;

-- -----------------------------------------------------------------------------
-- 3. Storage clean-up queue: a deleted video queues its file; server-only
-- -----------------------------------------------------------------------------
do $$
declare v uuid;
begin
  insert into public.swing_videos (student_id, storage_path, mime_type, size_bytes, status)
  values (tests.sam(), 'test/clean-me.mp4', 'video/mp4', 1000, 'ready') returning id into v;
  delete from public.swing_videos where id = v;
  perform tests.assert((select count(*) from app_private.storage_deletions where path = 'test/clean-me.mp4') = 1,
    'the file is queued for removal');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select tests.expect_fail($$select * from public.claim_storage_deletions(5)$$, '42501', 'browsers cannot claim file removals');
select tests.expect_fail($$select public.finish_storage_deletion(gen_random_uuid(), true)$$, '42501', 'browsers cannot mark removals done');
select tests.expect_fail($$select count(*) from app_private.storage_deletions$$, '42501', 'the removal queue is not readable');
rollback;

begin;
set local role service_role;
do $$
declare r record; n integer := 0;
begin
  for r in select * from public.claim_storage_deletions(50) loop
    n := n + 1;
    perform tests.assert(r.bucket = 'swing-videos', 'bucket handed to the worker');
    if r.path = 'test/clean-me.mp4' then
      perform public.finish_storage_deletion(r.id, false, 'storage unavailable');
    else
      perform public.finish_storage_deletion(r.id, true);
    end if;
  end loop;
  perform tests.assert(n >= 1, 'removals claimed');
end $$;
commit;
do $$ begin
  perform tests.assert((select last_error from app_private.storage_deletions where path = 'test/clean-me.mp4') = 'storage unavailable',
    'a failed removal stays queued with its error');
  update app_private.storage_deletions set next_attempt_at = now() where path = 'test/clean-me.mp4';
end $$;
begin;
set local role service_role;
do $$
declare r record;
begin
  for r in select * from public.claim_storage_deletions(50) loop
    perform public.finish_storage_deletion(r.id, true);
  end loop;
end $$;
commit;
do $$ begin
  perform tests.assert((select count(*) from app_private.storage_deletions) = 0, 'removed files leave the queue');
end $$;

-- -----------------------------------------------------------------------------
-- 4. Erasure request: Ron leaves and asks for his data to be erased
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000010', 'ron@nusa.test',
   '{"account_type":"student","full_name":"Ron Leaver","is_adult":"true","pdpa_consent":"true"}');
do $$
declare c uuid;
begin
  update public.students set medical_notes = 'Bad knee', emergency_contact_name = 'Rita', goals = 'Break 90'
  where profile_id = 'a0000000-0000-0000-0000-000000000010';
  perform tests.assert(tests.ron() is not null, 'Ron signed up as a student');
  select id into c from public.coaches limit 1;
  insert into public.coaching_notes (student_id, coach_id, stage, observations)
  values (tests.ron(), c, 'nurture', 'Ron grips too tight');
  insert into public.swing_videos (student_id, storage_path, mime_type, size_bytes, status)
  values (tests.ron(), 'test/ron-swing.mp4', 'video/mp4', 1000, 'ready');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager
set local role authenticated;
select tests.expect_fail(format('select public.anonymise_student(%L)', tests.ron()), '42501', 'managers cannot erase data');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- super admin
set local role authenticated;
select tests.expect_fail(format('select public.anonymise_student(%L)', tests.ron()), 'P0001', 'an active student must be archived first');
rollback;

update public.students set status = 'archived' where id = tests.ron();

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select public.anonymise_student(tests.ron());
commit;

do $$
declare s public.students%rowtype;
begin
  select * into s from public.students where id = tests.ron();
  perform tests.assert(s.anonymised_at is not null and s.first_name = 'Former student' and s.medical_notes is null
    and s.emergency_contact_name is null and s.goals is null and s.profile_id is null, 'personal details are gone');
  perform tests.assert(not exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-000000000010'),
    'his own login is deleted');
  perform tests.assert(not exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-000000000010'),
    'and his profile with it');
  perform tests.assert(not exists (select 1 from public.coaching_notes where student_id = s.id)
    and not exists (select 1 from public.swing_videos where student_id = s.id), 'coaching notes and videos are deleted');
  perform tests.assert(exists (select 1 from app_private.storage_deletions where path = 'test/ron-swing.mp4'),
    'his video file is queued for removal');
  perform tests.assert(not exists (select 1 from public.audit_logs
    where (record_id = s.id or record_id = 'a0000000-0000-0000-0000-000000000010')
      and (old_data::text like '%Bad knee%' or new_data::text like '%Bad knee%'
           or old_data::text like '%Ron%' or new_data::text like '%Ron%')),
    'the audit log no longer holds his details');
  perform tests.assert(exists (select 1 from public.audit_logs where record_id = s.id), 'but still shows what happened');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select tests.expect_fail(format('select public.anonymise_student(%L)', tests.ron()), 'P0001', 'erasing twice is refused');
rollback;

-- -----------------------------------------------------------------------------
-- 5. Retention: archived long ago → anonymised by the daily job; videos go
--    some days after video consent is withdrawn
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000011', 'old@nusa.test',
   '{"account_type":"student","full_name":"Olga Former","is_adult":"true","pdpa_consent":"true"}');
do $$
declare s uuid;
begin
  select id into s from public.students where profile_id = 'a0000000-0000-0000-0000-000000000011';
  update public.students set status = 'archived' where id = s;
  update public.students set archived_at = now() - interval '25 months' where id = s;

  -- Siti withdrew video consent 40 days ago; Sam keeps his.
  insert into public.consent_records (profile_id, student_id, consent_type, policy_version, granted_at, withdrawn_at)
  values ('a0000000-0000-0000-0000-000000000006', tests.siti(), 'video_recording', '2026-12',
          now() - interval '90 days', now() - interval '40 days');
  update public.consent_records set granted_at = now() - interval '90 days', withdrawn_at = now() - interval '40 days'
  where student_id = tests.siti() and consent_type = 'video_recording' and withdrawn_at is null;
  insert into public.swing_videos (student_id, storage_path, mime_type, size_bytes, status)
  values (tests.siti(), 'test/siti-swing.mp4', 'video/mp4', 1000, 'ready'),
         (tests.sam(), 'test/sam-swing.mp4', 'video/mp4', 1000, 'ready');
  -- An upload that never finished.
  insert into public.swing_videos (student_id, storage_path, mime_type, size_bytes, status, created_at)
  values (tests.sam(), 'test/sam-half.mp4', 'video/mp4', 1000, 'uploading', now() - interval '3 days');
end $$;

begin;
set local role service_role;
select set_config('tests.jobs', public.run_daily_jobs()::text, false);
commit;
do $$
declare j jsonb := current_setting('tests.jobs')::jsonb;
begin
  perform tests.assert((j ->> 'students_anonymised')::integer = 1, 'one archived student past the retention period: ' || j::text);
  perform tests.assert(exists (select 1 from public.students where first_name = 'Former student' and anonymised_at is not null
    and archived_at < now() - interval '24 months'), 'Olga is anonymised');
  perform tests.assert(not exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-000000000011'), 'and her login removed');
  perform tests.assert(not exists (select 1 from public.swing_videos where storage_path = 'test/siti-swing.mp4'),
    'Siti''s video is removed 30 days after she withdrew consent');
  perform tests.assert(exists (select 1 from public.swing_videos where storage_path = 'test/sam-swing.mp4'),
    'Sam''s video stays: his consent stands');
  perform tests.assert(not exists (select 1 from public.swing_videos where storage_path = 'test/sam-half.mp4'),
    'unfinished uploads are cleared');
  perform tests.assert((j ->> 'lesson_reminders') is not null, 'the Phase 6 jobs still run');
end $$;

-- Staff overview of retention: settings managers only.
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.retention_overview()$$, '42501', 'students cannot see the retention overview');
rollback;
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
do $$
declare o jsonb := public.retention_overview();
begin
  perform tests.assert((o ->> 'anonymised')::integer >= 2 and (o ->> 'files_waiting_removal')::integer >= 2,
    'overview counts anonymised students and files to remove: ' || o::text);
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 6. Security and performance audit of the whole schema
-- -----------------------------------------------------------------------------
do $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private') and c.relkind = 'r' and not c.relrowsecurity;
  perform tests.assert(v is null, 'every table has row level security: ' || coalesce(v, ''));

  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'v' and not coalesce('security_invoker=true' = any (c.reloptions), false);
  perform tests.assert(v is null, 'every view runs with the caller''s rights: ' || coalesce(v, ''));

  select string_agg(n.nspname || '.' || p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app_private') and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%');
  perform tests.assert(v is null, 'every security-definer function pins search_path: ' || coalesce(v, ''));

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app_private') and has_function_privilege('anon', p.oid, 'execute')
    and p.prorettype <> 'trigger'::regtype;
  perform tests.assert(v is null, 'signed-out visitors can call no function: ' || coalesce(v, ''));

  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app_private') and c.relkind in ('r', 'v')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
         or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'));
  perform tests.assert(v is null, 'signed-out visitors can read or write no table: ' || coalesce(v, ''));

  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'app_private' and c.relkind = 'r'
    and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert'));
  perform tests.assert(v is null, 'private tables are out of the app''s reach: ' || coalesce(v, ''));

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('claim_outbox', 'finish_outbox', 'run_daily_jobs', 'claim_storage_deletions', 'finish_storage_deletion')
    and has_function_privilege('authenticated', p.oid, 'execute');
  perform tests.assert(v is null, 'worker functions are server-only: ' || coalesce(v, ''));

  select string_agg(b.id, ', ') into v from storage.buckets b where b.public;
  perform tests.assert(v is null, 'no storage bucket is public: ' || coalesce(v, ''));

  select string_agg(c.conrelid::regclass::text || '(' || c.conname || ')', ', ') into v
  from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
  where c.contype = 'f' and n.nspname = 'public'
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid and i.indpred is null
        and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
        and (i.indkey::int2[])[0] = any (c.conkey));
  perform tests.assert(v is null, 'every foreign key has an index: ' || coalesce(v, ''));

  select string_agg(tablename || '.' || policyname, ', ') into v from pg_policies
  where schemaname in ('public', 'storage')
    and coalesce(qual, '') || coalesce(with_check, '') ~ 'auth\.(uid|jwt|role)\(\)'
    and coalesce(qual, '') || coalesce(with_check, '') !~ 'SELECT auth\.(uid|jwt|role)\(\)';
  perform tests.assert(v is null, 'policies read the user once per query, not per row: ' || coalesce(v, ''));
end $$;

select 'phase 7 suite passed' as result;
