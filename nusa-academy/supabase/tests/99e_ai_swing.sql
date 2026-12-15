-- =============================================================================
-- AI swing drafts: only the student's coach asks, the academy's monthly limit
-- holds, 0 turns it off, failed drafts are not counted, and only the coach who
-- asked records the result. Rolled back at the end.
-- People from suites 10 and 50: …01 Ada (Super Admin), …02 Mia (Manager),
-- …03 Coach Aiman (teaches Sam …05), …0c Coach Cara (does not teach Sam).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

begin;
insert into public.swing_videos (id, student_id, uploaded_by, storage_path, mime_type, size_bytes, status, camera_angle, club)
values
  ('a0000000-0000-0000-0000-0000000000e1', tests.sam(), 'a0000000-0000-0000-0000-000000000003',
   'ai-test/ready.mp4', 'video/mp4', 2048, 'ready', 'down_the_line', '7 iron'),
  ('a0000000-0000-0000-0000-0000000000e2', tests.sam(), 'a0000000-0000-0000-0000-000000000003',
   'ai-test/uploading.mp4', 'video/mp4', 2048, 'uploading', 'face_on', 'Driver');
update public.system_settings set value = '2' where key = 'videos.ai_monthly_limit';

set local role authenticated;

-- Only Sam's coach asks for a draft.
select tests.login('a0000000-0000-0000-0000-00000000000c');  -- Coach Cara
select tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1')$q$,
                         '42501', 'another coach cannot ask for a draft on Sam''s video');
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
select tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1')$q$,
                         '42501', 'a student cannot ask for a draft');
select tests.expect_fail($q$select public.ai_draft_usage()$q$, '42501', 'a student cannot read the usage');
select tests.expect_fail($q$insert into public.ai_swing_drafts (requested_by) values (auth.uid())$q$,
                         '42501', 'drafts cannot be written directly');

select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach Aiman
select tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e2')$q$,
                         'VIDEO_NOT_UPLOADED', 'a video still uploading cannot be drafted');
select tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000ff')$q$,
                         '42501', 'an unknown video is refused');

do $$
declare
  r jsonb;
  r2 jsonb;
begin
  perform tests.assert(public.ai_draft_usage() = '{"used": 0, "limit": 2}'::jsonb, 'nothing used yet');

  r := public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1');
  perform tests.assert((r ->> 'used')::int = 1 and (r ->> 'limit')::int = 2, 'first draft reserved');
  perform tests.assert((select status = 'pending' and student_id = tests.sam() from public.ai_swing_drafts
                        where id = (r ->> 'id')::uuid), 'the coach sees the pending draft');
  perform public.ai_draft_finish((r ->> 'id')::uuid, true, 'claude-opus-5-5', 9000, 1500, '{"priority":"Grip"}'::jsonb);
  perform tests.assert((select status = 'done' and draft ->> 'priority' = 'Grip' and input_tokens = 9000
                        from public.ai_swing_drafts where id = (r ->> 'id')::uuid), 'draft recorded');
  perform tests.expect_fail(format('select public.ai_draft_finish(%L, false, null, 0, 0)', r ->> 'id'),
                            'P0001', 'a finished draft cannot be finished again');

  -- A failed draft frees its slot.
  r2 := public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1');
  perform tests.assert((r2 ->> 'used')::int = 2, 'second draft reserved');
  perform public.ai_draft_finish((r2 ->> 'id')::uuid, false, 'claude-opus-5-5', 0, 0, null, 'timeout');
  perform tests.assert((public.ai_draft_usage() ->> 'used')::int = 1, 'failed drafts are not counted');

  r2 := public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1');
  perform tests.assert((r2 ->> 'used')::int = 2, 'the freed slot is used again');
  perform set_config('tests.ai_pending', r2 ->> 'id', true);
  perform tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1')$q$,
                            'AI_LIMIT', 'the monthly limit holds');
end $$;

-- Only the coach who asked records the result, and only they and the Super Admin see it.
select tests.login('a0000000-0000-0000-0000-00000000000c');  -- Coach Cara
do $$ begin
  perform tests.expect_fail(format('select public.ai_draft_finish(%L, true, null, 0, 0)', current_setting('tests.ai_pending')),
                            'P0001', 'another coach cannot finish the draft');
  perform tests.assert(not exists (select 1 from public.ai_swing_drafts), 'another coach does not see the drafts');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- Mia
do $$ begin
  perform tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1')$q$,
                            '42501', 'a manager who does not coach Sam cannot ask');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
do $$ begin
  perform tests.assert((select count(*) from public.ai_swing_drafts) = 3, 'the Super Admin sees every draft');
  perform tests.assert(public.ai_draft_usage() = '{"used": 2, "limit": 2}'::jsonb, 'the Super Admin reads the usage');
end $$;

-- 0 turns AI drafts off.
reset role;
update public.system_settings set value = '0' where key = 'videos.ai_monthly_limit';
set local role authenticated;
select tests.login('a0000000-0000-0000-0000-000000000003');
select tests.expect_fail($q$select public.ai_draft_reserve('a0000000-0000-0000-0000-0000000000e1')$q$,
                         'AI_OFF', 'a limit of 0 turns AI drafts off');
rollback;

select 'ai swing suite passed' as result;
