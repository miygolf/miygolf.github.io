-- =============================================================================
-- Phase 5 test-suite: NUSA stage, lesson notes (drafts, sharing, coach-only
-- notes), assessments and scores, milestones, drill library, assignments,
-- practice logs and reviews, video consent, upload tickets, storage rules,
-- feedback, sharing and deletion, notifications, audit, and who may do what.
-- People from suite 10: …01 admin, …02 manager, …03 Coach A (teaches Sam),
-- …04 Coach B (teaches Siti), …05 Sam, …06 Siti, …07 Pat (guardian of Jay).
-- Lessons e000…01 (Sam, Coach A) and e000…04 (Siti, Coach B) come from suite 40.
-- Earlier suites gave both coaches lessons with Sam and Siti, so this suite adds
-- Coach C (…0c), who teaches nobody, and uses Kay (Quinn's junior, no coach).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create function tests.today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date;
$$;
create function tests.notes_for(p_profile uuid, p_type public.notification_type, p_like text) returns integer
language sql stable security definer as $$
  select count(*)::integer from public.notifications where recipient_id = p_profile and type = p_type and title like p_like;
$$;
-- Pretend the browser finished uploading a file (as the uploader).
create function tests.put_file(p_path text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('swing-videos', p_path, auth.uid()::text, '{"size": 2048}'::jsonb);
$$;
create function tests.kay() returns uuid language sql stable security definer as $$
  select id from public.students where first_name = 'Kay';
$$;
grant execute on all functions in schema tests to authenticated, anon;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-00000000000c', 'coachc@nusa.test', '{"account_type":"staff_invite","full_name":"Coach Cara"}');
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select public.grant_role('a0000000-0000-0000-0000-00000000000c', 'coach');
commit;

-- -----------------------------------------------------------------------------
-- 1. NUSA stage
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
select tests.expect_fail($$select public.set_student_stage(tests.sam(), 'achieve')$$, '42501', 'a student cannot change their own stage');
select tests.expect_fail($$update public.students set nusa_stage = 'achieve' where id = tests.sam()$$, '42501', 'nor directly');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (view only)
set local role authenticated;
select tests.expect_fail($$select public.set_student_stage(tests.sam(), 'understand')$$, '42501', 'viewing coaching is not coaching');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A
set local role authenticated;
select public.set_student_stage(tests.sam(), 'understand');
select tests.expect_fail($$select public.set_student_stage(tests.kay(), 'understand')$$, '42501', 'a coach sets only their own students');
commit;
do $$ begin
  perform tests.assert((select nusa_stage = 'understand' and stage_changed_at is not null from public.students where id = tests.sam()),
    'coach moves the student to a new stage');
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'New stage:%') = 1,
    'the student is told about the new stage');
end $$;

-- -----------------------------------------------------------------------------
-- 2. Lesson notes
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail(format($q$select public.save_coaching_note(null, %L, 'e0000000-0000-0000-0000-000000000004', 'understand',
    tests.today(), 'x', null, null, null, null, null, null, false)$q$, tests.sam()), 'RECORD_BOOKING',
    'a note cannot be linked to another student''s lesson');
  perform tests.expect_fail(format($q$select public.save_coaching_note(null, %L, null, 'understand',
    tests.today() + 1, 'x', null, null, null, null, null, null, false)$q$, tests.sam()), 'NOTE_DATE', 'no notes for future lessons');
  perform tests.expect_fail(format($q$select public.save_coaching_note(null, %L, null, 'understand',
    tests.today(), 'Objectives only', null, null, null, null, null, null, true)$q$, tests.sam()), 'NOTE_EMPTY',
    'sharing needs some feedback');
  perform tests.expect_fail(format($q$select public.save_coaching_note(null, %L, null, 'understand',
    tests.today(), 'x', null, null, null, null, 9, null, false)$q$, tests.sam()), '22023', 'rating is 1 to 5');

  v := public.save_coaching_note(null, tests.sam(), 'e0000000-0000-0000-0000-000000000001', 'understand', tests.today() - 1,
    '  Start line  ', 'Aim right', 'Square the face at impact', '20 balls gate drill', 'Better contact', 4, 'Talk less, show more', false);
  perform set_config('tests.n1', v::text, false);
  perform tests.assert((select lesson_objectives = 'Start line' and published_at is null and created_by = auth.uid()
                        and coach_id = app_private.my_coach_id() from public.coaching_notes where id = v), 'draft saved and trimmed');
  perform tests.assert((select coach_notes from public.coaching_private_notes where coaching_note_id = v) = 'Talk less, show more',
    'coach-only note kept separately');
  perform tests.expect_fail(format($q$select public.save_coaching_note(null, %L, 'e0000000-0000-0000-0000-000000000001', 'understand',
    tests.today(), null, null, 'x', null, null, null, null, false)$q$, tests.sam()), 'NOTE_EXISTS', 'one note per lesson');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.coaching_notes where id = current_setting('tests.n1')::uuid), 'drafts stay hidden');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.save_coaching_note(current_setting('tests.n1')::uuid, tests.sam(), 'e0000000-0000-0000-0000-000000000001', 'understand',
  tests.today() - 1, 'Start line', 'Aim right', 'Square the face at impact', '20 balls gate drill', 'Better contact', 4, '', true);
select tests.expect_fail($$select public.delete_coaching_note(current_setting('tests.n1')::uuid)$$, 'NOTE_SHARED',
  'a shared note cannot be deleted by its coach');
do $$ begin
  perform tests.assert(not exists (select 1 from public.coaching_private_notes where coaching_note_id = current_setting('tests.n1')::uuid),
    'clearing the coach-only note removes it');
  -- a draft can be deleted
  perform public.delete_coaching_note(public.save_coaching_note(null, tests.sam(), null, 'understand', tests.today(),
    'Scratch', null, null, null, null, null, null, false));
end $$;
commit;

do $$ begin
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'Lesson notes from%') = 1,
    'sharing tells the student once');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select public.save_coaching_note(current_setting('tests.n1')::uuid, tests.sam(), 'e0000000-0000-0000-0000-000000000001', 'understand',
  tests.today() - 1, 'Start line', 'Aim right', 'Square the face — updated', '20 balls gate drill', 'Better contact', 4, 'Private again', false);
commit;
do $$ begin
  perform tests.assert((select published_at is not null from public.coaching_notes where id = current_setting('tests.n1')::uuid),
    'a shared note stays shared when edited');
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'Lesson notes from%') = 1,
    'editing does not notify again');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform tests.assert((select technical_feedback from public.coaching_notes where id = current_setting('tests.n1')::uuid)
    = 'Square the face — updated', 'the student reads the shared note');
  perform tests.assert(not exists (select 1 from public.coaching_private_notes), 'never the coach-only note');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager: coaching.view_all, not coaching.manage
set local role authenticated;
do $$ begin
  perform tests.assert(exists (select 1 from public.coaching_notes where id = current_setting('tests.n1')::uuid), 'manager reads notes');
  perform tests.assert(not exists (select 1 from public.coaching_private_notes), 'coach-only notes are not for viewers');
  perform tests.expect_fail(format($q$select public.save_coaching_note(%L, %L, null, 'understand', tests.today(), 'x', null, 'y',
    null, null, null, null, false)$q$, current_setting('tests.n1'), tests.sam()), '42501', 'and cannot edit them');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-00000000000c');  -- Coach C
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.coaching_notes where student_id = tests.sam()), 'another coach does not see Sam''s notes');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- admin writes for a coach
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.save_coaching_note(null, tests.siti(), 'e0000000-0000-0000-0000-000000000004', 'nurture', tests.today() - 1,
    null, null, 'Good start', null, null, null, 'Admin view', true);
  perform tests.assert((select coach_id from public.coaching_notes where id = v) = tests.coach('a0000000-0000-0000-0000-000000000004'),
    'staff notes belong to the lesson''s coach');
  perform tests.assert(exists (select 1 from public.coaching_private_notes where coaching_note_id = v), 'staff who manage coaching read coach-only notes');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 3. Assessments
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail(format($q$select public.save_assessment(null, %L, null, 'nurture', 'initial', tests.today(),
    '{"Grip": 11}', null, null, null, null, null, false)$q$, tests.sam()), 'SCORES_INVALID', 'scores are 1 to 10');
  perform tests.expect_fail(format($q$select public.save_assessment(null, %L, null, 'nurture', 'initial', tests.today(),
    '{"Grip": 7.5}', null, null, null, null, null, false)$q$, tests.sam()), 'SCORES_INVALID', 'scores are whole numbers');
  perform tests.expect_fail(format($q$select public.save_assessment(null, %L, null, 'nurture', 'initial', tests.today(),
    '{"Grip": "good"}', null, null, null, null, null, false)$q$, tests.sam()), 'SCORES_INVALID', 'scores are numbers');
  perform tests.expect_fail(format($q$select public.save_assessment(null, %L, null, 'nurture', 'initial', tests.today(),
    '{}', null, null, null, null, 60, false)$q$, tests.sam()), 'HANDICAP_RANGE', 'handicap range');
  perform tests.expect_fail(format($q$select public.save_assessment(null, %L, null, 'nurture', 'initial', tests.today(),
    '{}', null, null, null, null, null, true)$q$, tests.sam()), 'NOTE_EMPTY', 'an empty assessment cannot be shared');
  v := public.save_assessment(null, tests.sam(), null, 'nurture', 'initial', tests.today() - 2,
    '{" Grip ": 6, "Posture": 7, "Short game": 4}', 'Good tempo', 'Chipping', 'Break 100', 'Solid base', 28.4, false);
  perform set_config('tests.a1', v::text, false);
  perform tests.assert((select scores = '{"Grip": 6, "Posture": 7, "Short game": 4}'::jsonb from public.assessments where id = v),
    'scores stored with clean names');
  perform tests.assert((select handicap from public.students where id = tests.sam()) is distinct from 28.4,
    'a draft does not change the handicap');
  perform public.save_assessment(v, tests.sam(), null, 'nurture', 'initial', tests.today() - 2,
    '{"Grip": 6, "Posture": 7, "Short game": 4}', 'Good tempo', 'Chipping', 'Break 100', 'Solid base', 28.4, true);
  perform tests.expect_fail(format('select public.delete_assessment(%L)', v), 'NOTE_SHARED', 'a shared assessment stays');
end $$;
commit;
do $$ begin
  perform tests.assert((select handicap from public.students where id = tests.sam()) = 28.4, 'sharing updates the student''s handicap');
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'New assessment%') = 1, 'student told');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.assessments where student_id = tests.sam()), 'other students see nothing');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 4. Milestones
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail(format($q$select public.save_milestone(null, %L, 'achieve', ' ', null, null)$q$, tests.sam()),
    'TITLE_REQUIRED', 'a milestone needs a title');
  v := public.save_milestone(null, tests.sam(), 'achieve', 'Break 100', 'On a full 18', tests.today() + 90);
  perform set_config('tests.m1', v::text, false);
  perform public.set_milestone_achieved(v, true);
  perform public.set_milestone_achieved(v, true);   -- no second notice
  perform tests.expect_fail(format('select public.delete_milestone(%L)', v), 'MILESTONE_ACHIEVED', 'achieved milestones stay');
  perform public.delete_milestone(public.save_milestone(null, tests.sam(), 'nurture', 'Temp', null, null));
end $$;
commit;
do $$ begin
  perform tests.assert((select achieved_at is not null and achieved_by = 'a0000000-0000-0000-0000-000000000003'
                        from public.student_milestones where id = current_setting('tests.m1')::uuid), 'milestone achieved with who');
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'Milestone reached:%') = 1,
    'student congratulated once');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.set_milestone_achieved(current_setting('tests.m1')::uuid, false)$$, '42501',
  'students cannot change milestones');
rollback;

-- -----------------------------------------------------------------------------
-- 5. Drill library
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.save_drill(null, 'Mine', 'putting', '', 'beginner', null, null, null, null, 'nurture', true, true)$$,
  '42501', 'students cannot add drills');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager: drills.manage
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail($q$select public.save_drill(null, 'Bad link', 'putting', '', 'beginner', null, null, null,
    'http://example.com', 'nurture', true, true)$q$, 'URL_INVALID', 'video links must be https');
  v := public.save_drill(null, 'Clock putting', 'putting', 'Eight balls round the hole', 'beginner', 'Start line', 8, 15,
    'https://example.com/clock', 'strengthen', true, true);
  perform set_config('tests.d1', v::text, false);
  perform tests.assert((select is_library and created_by = auth.uid() from public.drills where id = v), 'library drill added');
  perform set_config('tests.d2', public.save_drill(null, 'Retired drill', 'tempo', '', 'beginner', null, null, null, null,
    'nurture', true, false)::text, false);
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A
set local role authenticated;
select tests.expect_fail($$select public.save_drill(current_setting('tests.d1')::uuid, 'Hijack', 'putting', '', 'beginner', null, null,
  null, null, 'nurture', true, true)$$, '42501', 'a coach cannot edit the academy''s drills');
do $$
declare v uuid;
begin
  v := public.save_drill(null, 'My towel drill', 'iron_play', 'Towel behind the ball', 'intermediate', null, 20, null, null,
    'strengthen', true, true);
  perform tests.assert((select not is_library from public.drills where id = v), 'coaches cannot put drills in the library');
  perform public.save_drill(v, 'My towel drill v2', 'iron_play', 'Towel 10cm behind', 'intermediate', null, 20, null, null,
    'strengthen', true, true);
  perform tests.assert((select title from public.drills where id = v) = 'My towel drill v2', 'coach edits own drill');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 6. Assignments, practice, reviews
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail(format('select public.assign_drill(%L, %L, null, null, null)', current_setting('tests.d2'), tests.sam()),
    'DRILL_UNAVAILABLE', 'retired drills cannot be assigned');
  perform tests.expect_fail(format('select public.assign_drill(%L, %L, null, null, %L)', current_setting('tests.d1'), tests.sam(),
    tests.today() - 1), 'DUE_DATE', 'due date cannot be in the past');
  perform tests.expect_fail(format('select public.assign_drill(%L, %L, null, null, null)', current_setting('tests.d1'), tests.kay()),
    '42501', 'only own students');
  v := public.assign_drill(current_setting('tests.d1')::uuid, tests.sam(), 'Every day this week', 40, tests.today() + 7,
    'e0000000-0000-0000-0000-000000000001');
  perform set_config('tests.sd1', v::text, false);
  perform tests.expect_fail(format('select public.assign_drill(%L, %L, null, null, null)', current_setting('tests.d1'), tests.sam()),
    'DRILL_ALREADY_ASSIGNED', 'no duplicate open assignment');
  perform public.update_drill_assignment(v, 'Every day, 2 sets', 50, tests.today() + 10);
  perform tests.assert((select target_repetitions = 50 and assigned_by = auth.uid() from public.student_drills where id = v), 'plan updated');
end $$;
commit;
do $$ begin
  perform tests.assert(tests.noted('a0000000-0000-0000-0000-000000000005', 'drill_assigned'), 'student told about the new drill');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
select tests.expect_fail($$select public.log_practice(current_setting('tests.sd1')::uuid, tests.today(), 10, null, null, null)$$,
  '42501', 'someone else cannot log Sam''s practice');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare v uuid;
begin
  perform tests.expect_fail($q$select public.log_practice(current_setting('tests.sd1')::uuid, tests.today() + 1, 10, null, null, null)$q$,
    'PRACTICE_DATE', 'no practice in the future');
  perform tests.expect_fail($q$select public.log_practice(current_setting('tests.sd1')::uuid, tests.today() - 61, 10, null, null, null)$q$,
    'PRACTICE_DATE', 'nor long ago');
  perform tests.expect_fail($q$select public.log_practice(current_setting('tests.sd1')::uuid, tests.today(), null, null, 50, 'x')$q$,
    'PRACTICE_EMPTY', 'reps or minutes needed');
  v := public.log_practice(current_setting('tests.sd1')::uuid, tests.today() - 1, 25, 15, 60, 'Felt good');
  perform tests.assert((select status from public.student_drills where id = current_setting('tests.sd1')::uuid) = 'in_progress',
    'first log starts the drill');
  perform set_config('tests.pl1', v::text, false);
  perform public.log_practice(current_setting('tests.sd1')::uuid, tests.today(), 25, 15, 80, 'Done all 50', true, 5);
  perform tests.assert((select status = 'completed' and student_rating = 5 and student_feedback = 'Done all 50'
                        from public.student_drills where id = current_setting('tests.sd1')::uuid), 'student finishes the drill');
  perform tests.assert((select count(*) from public.practice_logs where student_drill_id = current_setting('tests.sd1')::uuid) = 2,
    'both sessions logged');
  perform tests.expect_fail($q$insert into public.practice_logs (student_drill_id, repetitions, logged_by)
    values (current_setting('tests.sd1')::uuid, 1, auth.uid())$q$, '42501', 'logs cannot be written directly');
end $$;
commit;
do $$ begin
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000003', 'system', 'Drill done:%') = 1,
    'the coach is told the drill is done');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$select public.review_drill(current_setting('tests.sd1')::uuid, '  ')$$, 'REVIEW_REQUIRED', 'a review needs words');
select public.review_drill(current_setting('tests.sd1')::uuid, 'Great consistency — move the tee further next week');
select tests.expect_fail($$select public.cancel_drill_assignment(current_setting('tests.sd1')::uuid)$$, 'DRILL_CLOSED', 'reviewed drills are closed');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.log_practice(current_setting('tests.sd1')::uuid, tests.today(), 5, null, null, null)$$,
  'DRILL_CLOSED', 'no logging after the review');
select tests.expect_fail($$select public.delete_practice_log(current_setting('tests.pl1')::uuid)$$, 'DRILL_CLOSED',
  'logs of a reviewed drill stay');
rollback;

-- Staff assign for a coach; a guardian logs for their junior.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- admin
set local role authenticated;
do $$ begin
  perform tests.expect_fail(format('select public.assign_drill(%L, %L, null, null, null)', current_setting('tests.d1'), tests.jay()),
    'COACH_REQUIRED', 'staff must say which coach when the student has none');
  perform set_config('tests.sd2', public.assign_drill(current_setting('tests.d1')::uuid, tests.jay(), null, 20, null, null,
    tests.coach('a0000000-0000-0000-0000-000000000004'))::text, false);
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat, guardian of Jay
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.log_practice(current_setting('tests.sd2')::uuid, tests.today(), 20, 10, 70, 'Jay enjoyed it');
  perform tests.assert((select logged_by from public.practice_logs where id = v) = auth.uid(), 'guardian logs for the junior');
  perform public.delete_practice_log(v);
  perform tests.assert(not exists (select 1 from public.practice_logs where id = v), 'and can remove their own log');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 7. Video consent
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam (adult, no video consent yet)
set local role authenticated;
select tests.expect_fail($$select public.start_video_upload(tests.sam(), 'video/mp4', 1000, 'Driver', 'face_on', 'Driver', null)$$,
  'VIDEO_CONSENT_REQUIRED', 'no uploads without video consent');
select tests.expect_fail($$select public.give_video_consent(tests.siti())$$, '42501', 'consent only for yourself');
select public.give_video_consent(tests.sam());
select public.give_video_consent(tests.sam());   -- idempotent
commit;
do $$ begin
  perform tests.assert(app_private.has_video_consent(tests.sam())
    and (select count(*) from public.consent_records where consent_type = 'video_recording' and student_id = tests.sam()) = 1,
    'consent recorded once');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager: students.manage
set local role authenticated;
select tests.expect_fail($$select public.give_video_consent(tests.siti(), 'paper_form', null)$$, 'CONSENT_DETAILS',
  'staff record how and by whom');
select public.give_video_consent(tests.siti(), 'paper_form', 'Siti (signed form)');
commit;
do $$ begin
  perform tests.assert(app_private.has_video_consent(tests.siti()), 'staff-recorded consent counts');
end $$;

-- Consent status: only for students the caller can see.
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform tests.assert((select array_agg(x) from public.video_consent_status(array[tests.sam(), tests.siti()]) x) = array[tests.sam()],
    'family sees consent only for their own student');
end $$;
commit;
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A teaches Sam and Siti
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.video_consent_status(array[tests.sam(), tests.siti(), tests.kay()])) = 2,
    'coach sees consent for their students only');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 8. Swing videos
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam uploads his own
set local role authenticated;
do $$
declare r jsonb;
begin
  perform tests.expect_fail($q$select public.start_video_upload(tests.sam(), 'video/avi', 1000, null, null, null, null)$q$,
    'VIDEO_TYPE', 'only mp4 / mov / webm');
  perform tests.expect_fail($q$select public.start_video_upload(tests.sam(), 'video/mp4', 600::bigint * 1024 * 1024, null, null, null, null)$q$,
    'VIDEO_TOO_LARGE', 'size limit from settings');
  r := public.start_video_upload(tests.sam(), 'video/quicktime', 2048, 'Driver face on', 'face_on', 'Driver', tests.today());
  perform set_config('tests.v1', r ->> 'id', false);
  perform tests.assert(r ->> 'path' = tests.sam() || '/' || (r ->> 'id') || '.mov', 'upload path is the student folder');
  perform tests.expect_fail(format('select public.finish_video_upload(%L)', r ->> 'id'), 'VIDEO_NOT_UPLOADED',
    'cannot finish before the file arrives');
  perform tests.expect_fail(format($q$select tests.put_file(%L)$q$, tests.sam() || '/' || gen_random_uuid() || '.mp4'),
    '42501', 'storage refuses paths that were not handed out');
  perform tests.put_file(r ->> 'path');
  perform public.finish_video_upload((r ->> 'id')::uuid, 12.34);
  perform tests.assert((select status = 'ready' and is_shared and duration_seconds = 12.3 and size_bytes = 2048
                        from public.swing_videos where id = (r ->> 'id')::uuid), 'video ready');
  perform tests.expect_fail(format($q$select tests.put_file(%L)$q$, r ->> 'path' || '.again'), '42501', 'no second file on a finished ticket');
end $$;
commit;
do $$ begin
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000003', 'system', '%uploaded a swing video') = 1,
    'the student''s coach is told');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-00000000000c');  -- Coach C (not Sam's coach)
set local role authenticated;
do $$ begin
  perform tests.assert(not exists (select 1 from public.swing_videos where student_id = tests.sam()), 'other coaches do not see it');
  perform tests.assert(not exists (select 1 from storage.objects where bucket_id = 'swing-videos'), 'nor the file');
  perform tests.expect_fail($q$select public.start_video_upload(tests.sam(), 'video/mp4', 10, null, null, null, null)$q$, '42501',
    'nor upload for Sam');
  perform tests.expect_fail(format($q$select public.save_video_feedback(%L, 'x', null, true)$q$, current_setting('tests.v1')), '42501',
    'nor give feedback');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- Coach A
set local role authenticated;
do $$
declare r jsonb;
begin
  perform tests.assert(exists (select 1 from storage.objects where bucket_id = 'swing-videos'), 'Sam''s coach can open the file');
  -- the family's own video stays visible to them even if the coach says "not shared"
  perform public.save_video_feedback(current_setting('tests.v1')::uuid, 'Weight is on the toes at the top', 'Early extension', false);
  perform tests.assert((select is_shared and coach_feedback is not null from public.swing_videos where id = current_setting('tests.v1')::uuid),
    'feedback saved, family video still shared');
  -- a coach-only clip
  r := public.start_video_upload(tests.sam(), 'video/mp4', 4096, 'Coach reference', 'down_the_line', null, null, null,
    current_setting('tests.n1')::uuid, false);
  perform set_config('tests.v2', r ->> 'id', false);
  perform tests.put_file(r ->> 'path');
  perform public.finish_video_upload((r ->> 'id')::uuid);
  perform tests.expect_fail(format($q$select public.finish_video_upload(%L)$q$, current_setting('tests.v1')), '42501',
    'only the uploader finishes an upload');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.swing_videos) = 1, 'the coach-only clip is hidden from the student');
  perform tests.assert((select coach_feedback from public.swing_videos) = 'Weight is on the toes at the top', 'student reads the feedback');
  perform tests.expect_fail($q$update public.swing_videos set coach_feedback = 'Perfect'$q$, '42501', 'videos cannot be edited directly');
end $$;
rollback;

do $$ begin
  perform tests.assert(tests.notes_for('a0000000-0000-0000-0000-000000000005', 'coaching_feedback', 'New swing video%') = 0,
    'no notice for a coach-only clip');
end $$;

-- Deleting: other families cannot; the student can (file first, then the record).
begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
select tests.expect_fail($$select public.delete_swing_video(current_setting('tests.v1')::uuid)$$, '42501', 'Siti cannot delete Sam''s video');
do $$
declare n integer;
begin
  delete from storage.objects where bucket_id = 'swing-videos';
  get diagnostics n = row_count;
  perform tests.assert(n = 0, 'nor his files');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
do $$
declare n integer;
begin
  delete from storage.objects where bucket_id = 'swing-videos'
    and name = (select storage_path from public.swing_videos where id = current_setting('tests.v1')::uuid);
  get diagnostics n = row_count;
  perform tests.assert(n = 1, 'the student removes the file');
  perform public.delete_swing_video(current_setting('tests.v1')::uuid);
  perform tests.assert(not exists (select 1 from public.swing_videos where id = current_setting('tests.v1')::uuid), 'and the record');
end $$;
commit;

-- Junior: the guardian gives consent and uploads.
begin;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat
set local role authenticated;
do $$
declare r jsonb;
begin
  perform public.give_video_consent(tests.jay());
  r := public.start_video_upload(tests.jay(), 'video/mp4', 1024, 'Jay putting', 'face_on', 'Putter', null);
  perform tests.assert((select is_shared from public.swing_videos where id = (r ->> 'id')::uuid), 'family uploads are always shared');
end $$;
commit;

-- -----------------------------------------------------------------------------
-- 9. Direct writes refused; audit trail
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$insert into public.assessments (student_id, coach_id, stage, assessment_type)
  values (tests.sam(), app_private.my_coach_id(), 'nurture', 'initial')$$, '42501', 'assessments only through the function');
select tests.expect_fail($$insert into public.student_milestones (student_id, stage, title) values (tests.sam(), 'nurture', 'x')$$,
  '42501', 'milestones only through the function');
select tests.expect_fail($$insert into public.drills (title, category) values ('x', 'putting')$$, '42501', 'drills only through the function');
rollback;

do $$ begin
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'coaching_notes'
                               and actor_id = 'a0000000-0000-0000-0000-000000000003'), 'lesson notes are audited with who');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'assessments'), 'assessments are audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'swing_videos' and action = 'delete'),
    'video deletion is audited');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'students'
                               and new_data ->> 'nusa_stage' = 'understand'), 'stage changes are audited');
end $$;

select 'phase 5 suite: OK' as result;
