-- =============================================================================
-- Phase 2 test-suite: staff-created students + recorded consent, guardian
-- linking, coach assignment, coach locations, opening hours, safety rails,
-- system settings, dashboard figures. Runs after 10_access_control.sql and
-- reuses its people (a000…01 admin, …02 manager, …03/04 coaches,
-- …05/06 adult students, …07/08 parents) and locations (b000…01/02).
-- =============================================================================
\set ON_ERROR_STOP 1

-- Runs p_sql and passes only if it fails with the expected hint or SQLSTATE.
create function tests.expect_fail(p_sql text, p_expect text, p_msg text) returns void language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
    if p_expect in (v_state, v_hint) then
      return;
    end if;
    raise exception using errcode = 'TF001',
      message = format('TEST FAILED: %s (expected %s, got %s / %s)', p_msg, p_expect, v_state, coalesce(v_hint, '-'));
  end;
  raise exception using errcode = 'TF001', message = 'TEST FAILED: ' || p_msg || ' (no error raised)';
end $$;
grant execute on function tests.expect_fail(text, text, text) to authenticated, anon;

-- Suite 10 ends with the manager's student permissions removed and Coach B
-- suspended; restore the defaults this suite starts from.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
select public.set_role_permission('manager', 'students.view', true);
select public.set_role_permission('manager', 'students.manage', true);
select public.set_profile_status('a0000000-0000-0000-0000-000000000004', 'active');
commit;

-- -----------------------------------------------------------------------------
-- 1. Staff-created students with recorded PDPA consent
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (students.manage by default)
set local role authenticated;
select public.staff_create_student('Walk', 'In', date '1990-04-01', 'male', 'beginner',
  'b0000000-0000-0000-0000-000000000001', 'walkin@example.com', '+60 12-345 6789', null, null,
  'paper_form', 'Walk In', true);
select public.staff_create_student('Tiny', 'Tee', current_date - 9 * 365, 'female', 'new_to_golf',
  'b0000000-0000-0000-0000-000000000002', null, null, 'Mum Tee', '+60123456780',
  'verbal', 'Mum Tee', false);
do $$
declare
  v_walk uuid := (select id from public.students where first_name = 'Walk');
  v_tiny uuid := (select id from public.students where first_name = 'Tiny');
begin
  perform tests.assert(v_walk is not null and (select profile_id from public.students where id = v_walk) is null,
    'staff can create a student without a login');
  perform tests.assert((select contact_phone from public.students where id = v_walk) = '+60 12-345 6789', 'contact phone stored');
  perform tests.assert(exists (select 1 from public.consent_records where student_id = v_walk and consent_type = 'pdpa_processing'
      and profile_id is null and recorded_by = 'a0000000-0000-0000-0000-000000000002'
      and consent_method = 'paper_form' and given_by_name = 'Walk In'),
    'adult PDPA consent recorded with who recorded it, how and who gave it');
  perform tests.assert(exists (select 1 from public.consent_records where student_id = v_walk and consent_type = 'video_recording'),
    'optional video consent recorded when ticked');
  perform tests.assert((select is_junior from public.students where id = v_tiny), 'a staff-created under-18 is flagged junior');
  perform tests.assert(exists (select 1 from public.consent_records where student_id = v_tiny and consent_type = 'guardian_consent'),
    'junior gets guardian consent, not adult consent');
  perform tests.assert(not exists (select 1 from public.consent_records where student_id = v_tiny and consent_type = 'video_recording'),
    'video consent not recorded when not ticked');
end $$;
select tests.expect_fail($$select public.staff_create_student('No', 'Consent', null, null, 'beginner', null, null, null, null, null, 'paper_form', '', false)$$,
  'CONSENT_REQUIRED', 'a student cannot be created without recording consent');
select tests.expect_fail($$select public.staff_create_student('No', 'Method', null, null, 'beginner', null, null, null, null, null, 'in_app', 'Someone', false)$$,
  'CONSENT_REQUIRED', 'staff cannot claim in-app consent');
select tests.expect_fail($$select public.staff_create_student('Bad', 'Phone', null, null, 'beginner', null, null, 'call me', null, null, 'verbal', 'Bad Phone', false)$$,
  '23514', 'invalid contact phone refused by the database');
select tests.expect_fail($$select public.staff_create_student('', 'Blank', null, null, 'beginner', null, null, null, null, null, 'verbal', 'Blank', false)$$,
  'NAME_REQUIRED', 'first name required');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach A
set local role authenticated;
select tests.expect_fail($$select public.staff_create_student('Coach', 'Made', null, null, 'beginner', null, null, null, null, null, 'verbal', 'Coach Made', false)$$,
  '42501', 'a coach cannot create students');
select tests.expect_fail($$insert into public.consent_records (student_id, consent_type, policy_version, recorded_by, consent_method, given_by_name)
  select id, 'marketing', 'x', 'a0000000-0000-0000-0000-000000000003', 'verbal', 'Fake' from public.students limit 1$$,
  '42501', 'consent on someone else''s behalf only through the staff function');
rollback;

-- -----------------------------------------------------------------------------
-- 2. Guardian linking, coach assignment, protected contact details
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
select public.link_guardian((select id from public.students where first_name = 'Tiny'), 'PARQ@nusa.test', 'mother', true);
select tests.expect_fail($$select public.link_guardian((select id from public.students where first_name = 'Tiny'), 'nobody@nusa.test', 'mother', true)$$,
  'PARENT_NOT_FOUND', 'linking an unknown email is refused');
select tests.expect_fail($$select public.link_guardian((select id from public.students where first_name = 'Tiny'), 'coacha@nusa.test', 'father', true)$$,
  'PARENT_NOT_FOUND', 'only parent accounts can be linked as guardians');
-- Sam's primary coach was Coach A; make Coach B primary.
select public.assign_student_coach(
  (select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000005'),
  (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004'), true);
do $$
declare v_sam uuid := (select id from public.students where profile_id = 'a0000000-0000-0000-0000-000000000005');
begin
  perform tests.assert((select count(*) from public.student_coaches where student_id = v_sam and is_primary) = 1, 'one primary coach per student');
  perform tests.assert((select c.profile_id from public.student_coaches sc join public.coaches c on c.id = sc.coach_id
                        where sc.student_id = v_sam and sc.is_primary) = 'a0000000-0000-0000-0000-000000000004',
    'new primary coach replaces the old one');
  perform tests.assert((select count(*) from public.student_coaches where student_id = v_sam) = 2, 'previous coach stays assigned');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000008');  -- parent Q
set local role authenticated;
do $$ begin
  perform tests.assert(exists (select 1 from public.students where first_name = 'Tiny'), 'linked guardian now sees the junior');
  perform tests.assert(not exists (select 1 from public.students where first_name = 'Walk'), 'guardian does not see unrelated students');
end $$;
do $$
declare n int;
begin
  update public.consent_records set withdrawn_at = now() where given_by_name = 'Mum Tee';
  get diagnostics n = row_count;
  perform tests.assert(n = 0, 'a guardian cannot withdraw consent that staff recorded (staff record the withdrawal)');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach A, still assigned to Sam
set local role authenticated;
select tests.expect_fail($$update public.students set contact_phone = '+60111111111' where profile_id = 'a0000000-0000-0000-0000-000000000005'$$,
  '42501', 'a coach cannot change a student''s contact details');
do $$
declare n int;
begin
  update public.students set goals = 'Break 90' where profile_id = 'a0000000-0000-0000-0000-000000000005';
  get diagnostics n = row_count;
  perform tests.assert(n = 1, 'a coach can still update golf goals of an assigned student');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$
declare n int;
begin
  update public.consent_records set withdrawn_at = now() where given_by_name = 'Mum Tee' and consent_type = 'guardian_consent';
  get diagnostics n = row_count;
  perform tests.assert(n = 1, 'staff can record withdrawal of a consent they recorded');
end $$;
-- Archive stamps archived_at, reactivating clears it.
update public.students set status = 'archived' where first_name = 'Walk';
do $$ begin
  perform tests.assert((select archived_at from public.students where first_name = 'Walk') is not null, 'archiving stamps archived_at');
end $$;
update public.students set status = 'active' where first_name = 'Walk';
do $$ begin
  perform tests.assert((select archived_at from public.students where first_name = 'Walk') is null, 'reactivating clears archived_at');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 3. Opening hours: atomic replace, no overlaps, staff only
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager (locations.manage)
set local role authenticated;
select public.set_location_hours('b0000000-0000-0000-0000-000000000002',
  '[{"weekday":2,"opens_at":"07:00","closes_at":"12:00"},{"weekday":2,"opens_at":"14:00","closes_at":"21:00"},{"weekday":6,"opens_at":"08:00","closes_at":"15:00"}]');
select tests.expect_fail($$select public.set_location_hours('b0000000-0000-0000-0000-000000000002',
  '[{"weekday":3,"opens_at":"07:00","closes_at":"12:00"},{"weekday":3,"opens_at":"11:00","closes_at":"13:00"}]')$$,
  'HOURS_OVERLAP', 'overlapping hours on the same day are refused');
select tests.expect_fail($$select public.set_location_hours('b0000000-0000-0000-0000-000000000002',
  '[{"weekday":4,"opens_at":"12:00","closes_at":"09:00"}]')$$,
  '23514', 'closing before opening is refused');
do $$ begin
  perform tests.assert((select count(*) from public.location_operating_hours where location_id = 'b0000000-0000-0000-0000-000000000002') = 3,
    'a refused change leaves the saved hours untouched');
end $$;
commit;
do $$ begin
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'location_operating_hours'
    and actor_id = 'a0000000-0000-0000-0000-000000000002'), 'hour changes are audited with the actor');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach
set local role authenticated;
select tests.expect_fail($$select public.set_location_hours('b0000000-0000-0000-0000-000000000002', '[]')$$,
  '42501', 'a coach cannot change opening hours');
select tests.expect_fail($$select public.location_summary()$$, '42501', 'a coach cannot read academy-wide location figures');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- adult student
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.location_operating_hours where location_id = 'b0000000-0000-0000-0000-000000000002') = 3,
    'students can read opening hours');
end $$;
select tests.expect_fail($$select public.admin_overview()$$, '42501', 'a student cannot read dashboard figures');
rollback;

-- -----------------------------------------------------------------------------
-- 4. Coach locations and safety rails for upcoming lessons
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
insert into public.coach_locations (coach_id, location_id)
select id, 'b0000000-0000-0000-0000-000000000002' from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004';
select public.set_primary_coach_location((select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004'),
  'b0000000-0000-0000-0000-000000000001');
select public.set_primary_coach_location((select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004'),
  'b0000000-0000-0000-0000-000000000002');
do $$
declare v_b uuid := (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004');
begin
  perform tests.assert((select count(*) from public.coach_locations where coach_id = v_b and is_primary) = 1, 'one primary location per coach');
  perform tests.assert((select location_id from public.coach_locations where coach_id = v_b and is_primary) = 'b0000000-0000-0000-0000-000000000002',
    'primary location switched');
end $$;
select tests.expect_fail($$select public.set_primary_coach_location((select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003'),
  'b0000000-0000-0000-0000-000000000002')$$, 'COACH_NOT_AT_LOCATION', 'primary location must be one the coach works at');
-- An upcoming lesson for Coach B at the Hills location.
insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at)
select id, 'b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', '2031-03-04 09:00+08', '2031-03-04 10:00+08'
from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004';
select tests.expect_fail($$delete from public.coach_locations where location_id = 'b0000000-0000-0000-0000-000000000002'
  and coach_id = (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004')$$,
  'COACH_HAS_SESSIONS', 'a coach with upcoming lessons cannot be removed from that location');
select tests.expect_fail($$update public.locations set is_active = false where id = 'b0000000-0000-0000-0000-000000000002'$$,
  'LOCATION_HAS_SESSIONS', 'a location with upcoming lessons cannot be deactivated');
do $$ begin
  perform tests.assert((select count(*) from public.location_summary()) >= 2, 'manager reads per-location figures');
  perform tests.assert((select coaches from public.location_summary() where location_id = 'b0000000-0000-0000-0000-000000000002') = 1,
    'location figures count coaches at the location');
  perform tests.assert((select open_days from public.location_summary() where location_id = 'b0000000-0000-0000-0000-000000000002') = 2,
    'location figures count open days');
  perform tests.assert((public.admin_overview() ->> 'students_junior')::int >= 2, 'overview counts juniors');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 4b. Programme locations and prices (manager was granted programmes.manage in suite 10)
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
select public.set_programme_locations('c0000000-0000-0000-0000-000000000002',
  '[{"location_id":"b0000000-0000-0000-0000-000000000001","price_myr":120},{"location_id":"b0000000-0000-0000-0000-000000000002","price_myr":null}]');
select public.set_programme_locations('c0000000-0000-0000-0000-000000000002',
  '[{"location_id":"b0000000-0000-0000-0000-000000000002","price_myr":95.5}]');
do $$ begin
  perform tests.assert((select count(*) from public.programme_locations where programme_id = 'c0000000-0000-0000-0000-000000000002') = 1,
    'unticked locations are removed from a programme');
  perform tests.assert((select price_myr from public.programme_locations where programme_id = 'c0000000-0000-0000-0000-000000000002') = 95.50,
    'location price saved');
end $$;
select tests.expect_fail($$select public.set_programme_locations('c0000000-0000-0000-0000-000000000002',
  '[{"location_id":"b0000000-0000-0000-0000-000000000001","price_myr":-1}]')$$, '23514', 'negative prices refused');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$select public.set_programme_locations('c0000000-0000-0000-0000-000000000002', '[]')$$,
  '42501', 'a coach cannot change programme pricing');
rollback;

-- -----------------------------------------------------------------------------
-- 5. System settings: Super Admin only, value type and range checked
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager: no settings.manage by default
set local role authenticated;
do $$
declare n int;
begin
  update public.system_settings set value = '1' where key = 'booking.min_lead_hours';
  get diagnostics n = row_count;
  perform tests.assert(n = 0, 'a manager without settings.manage cannot change settings');
end $$;
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- super admin
set local role authenticated;
update public.system_settings set value = '24' where key = 'booking.min_lead_hours';
do $$ begin
  perform tests.assert((select value from public.system_settings where key = 'booking.min_lead_hours') = '24'::jsonb, 'super admin changes a setting');
  perform tests.assert((select updated_by from public.system_settings where key = 'booking.min_lead_hours') = 'a0000000-0000-0000-0000-000000000001',
    'who changed a setting is recorded');
end $$;
select tests.expect_fail($$update public.system_settings set value = '"soon"' where key = 'booking.min_lead_hours'$$,
  'SETTING_TYPE', 'a number setting cannot become text');
select tests.expect_fail($$update public.system_settings set value = '-5' where key = 'booking.min_lead_hours'$$,
  'SETTING_RANGE', 'negative numbers refused');
select tests.expect_fail($$update public.system_settings set value = '""' where key = 'academy.name'$$,
  'SETTING_RANGE', 'empty text refused');
select tests.expect_fail($$update public.system_settings set is_public = true where key = 'data.retention_months'$$,
  '42501', 'only the value of a setting can change');
rollback;

select 'phase 2 suite: OK' as result;
