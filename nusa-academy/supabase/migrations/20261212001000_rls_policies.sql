-- =============================================================================
-- NUSA Golf Academy · Migration 0010 · Grants + Row Level Security.
--
-- Rules of thumb
--   * anon (signed-out) gets NOTHING.
--   * authenticated gets table privileges, RLS decides which rows.
--   * Multi-table or money-moving writes go through SECURITY DEFINER RPCs
--     (bookings, credits, payment verification, role changes); for those tables
--     the direct write privilege is revoked or limited to staff.
--   * Column-level grants / guard triggers stop owners editing protected columns.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema app_private revoke execute on functions from public;

-- Append-only / RPC-only tables.
revoke insert, update, delete on public.audit_logs from authenticated;
revoke all on public.notification_outbox from authenticated;
revoke insert, update, delete on public.user_roles from authenticated;
revoke insert, update, delete on public.role_permissions from authenticated;
revoke insert, update, delete on public.roles from authenticated;
revoke insert, update, delete on public.permissions from authenticated;
revoke update, delete on public.credit_ledger from authenticated;
revoke insert on public.credit_ledger from authenticated;

-- Profiles: owners edit only these columns; status changes go through RPC.
revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name, phone, avatar_path, preferred_language, last_seen_at) on public.profiles to authenticated;

-- Consent: users may only withdraw (set withdrawn_at); never edit history.
revoke update, delete on public.consent_records from authenticated;
grant update (withdrawn_at) on public.consent_records to authenticated;

-- Notifications: created by the system; recipients may only mark read / delete.
revoke insert, update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Views (security_invoker): read-only.
revoke all on public.package_balances, public.purchase_balances from authenticated;
grant select on public.package_balances, public.purchase_balances to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS on every table
-- ---------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Identity & access
-- ---------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using ((select app_private.can_view_profile(id)));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy roles_select on public.roles for select to authenticated using (true);
create policy permissions_select on public.permissions for select to authenticated using (true);
create policy role_permissions_select on public.role_permissions for select to authenticated using (true);

create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select app_private.has_permission('users.view')));

create policy consent_select on public.consent_records for select to authenticated
  using (profile_id = (select auth.uid())
         or (student_id is not null and student_id = any ((select app_private.my_student_ids())::uuid[]))
         or (select app_private.has_permission('students.view')));
create policy consent_insert on public.consent_records for insert to authenticated
  with check (profile_id = (select auth.uid())
              and (student_id is null or student_id = any ((select app_private.my_student_ids())::uuid[]))
              and withdrawn_at is null);
create policy consent_withdraw on public.consent_records for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

create policy audit_select on public.audit_logs for select to authenticated
  using ((select app_private.has_permission('audit.view')));

create policy settings_select on public.system_settings for select to authenticated
  using (is_public or (select app_private.has_permission('settings.manage')));
create policy settings_update on public.system_settings for update to authenticated
  using ((select app_private.has_permission('settings.manage')))
  with check ((select app_private.has_permission('settings.manage')));
create policy settings_insert on public.system_settings for insert to authenticated
  with check ((select app_private.is_super_admin()));

-- notification_outbox: RLS on, no policies → service role only.

-- ---------------------------------------------------------------------------
-- Locations (readable by every signed-in user so students can browse)
-- ---------------------------------------------------------------------------
create policy locations_select on public.locations for select to authenticated
  using (is_active or (select app_private.has_permission('locations.manage')));
create policy locations_write on public.locations for all to authenticated
  using ((select app_private.has_permission('locations.manage')))
  with check ((select app_private.has_permission('locations.manage')));

create policy location_hours_select on public.location_operating_hours for select to authenticated using (true);
create policy location_hours_write on public.location_operating_hours for all to authenticated
  using ((select app_private.has_permission('locations.manage')))
  with check ((select app_private.has_permission('locations.manage')));

create policy location_closures_select on public.location_closures for select to authenticated using (true);
create policy location_closures_write on public.location_closures for all to authenticated
  using ((select app_private.has_permission('locations.manage')))
  with check ((select app_private.has_permission('locations.manage')));

create policy location_facilities_select on public.location_facilities for select to authenticated
  using (is_active or (select app_private.has_permission('locations.manage')));
create policy location_facilities_write on public.location_facilities for all to authenticated
  using ((select app_private.has_permission('locations.manage')))
  with check ((select app_private.has_permission('locations.manage')));

-- ---------------------------------------------------------------------------
-- Coaches
-- ---------------------------------------------------------------------------
create policy coaches_select on public.coaches for select to authenticated
  using (is_active or profile_id = (select auth.uid()) or (select app_private.has_permission('coaches.view')));
create policy coaches_insert on public.coaches for insert to authenticated
  with check ((select app_private.has_permission('coaches.manage')));
create policy coaches_update on public.coaches for update to authenticated
  using ((select app_private.has_permission('coaches.manage')) or profile_id = (select auth.uid()))
  with check ((select app_private.has_permission('coaches.manage')) or profile_id = (select auth.uid()));

create policy coach_locations_select on public.coach_locations for select to authenticated using (true);
create policy coach_locations_write on public.coach_locations for all to authenticated
  using ((select app_private.has_permission('coaches.manage')))
  with check ((select app_private.has_permission('coaches.manage')));

create policy coach_availability_select on public.coach_availability for select to authenticated using (true);
create policy coach_availability_write on public.coach_availability for all to authenticated
  using ((select app_private.has_permission('schedules.manage'))
         or (coach_id = (select app_private.my_coach_id()) and (select app_private.has_permission('availability.manage_own'))))
  with check ((select app_private.has_permission('schedules.manage'))
         or (coach_id = (select app_private.my_coach_id()) and (select app_private.has_permission('availability.manage_own'))));

create policy coach_time_off_select on public.coach_time_off for select to authenticated
  using ((select app_private.has_permission('schedules.manage'))
         or (select app_private.has_permission('bookings.view_all'))
         or coach_id = (select app_private.my_coach_id()));
create policy coach_time_off_write on public.coach_time_off for all to authenticated
  using ((select app_private.has_permission('schedules.manage'))
         or (coach_id = (select app_private.my_coach_id()) and (select app_private.has_permission('availability.manage_own'))))
  with check ((select app_private.has_permission('schedules.manage'))
         or (coach_id = (select app_private.my_coach_id()) and (select app_private.has_permission('availability.manage_own'))));

-- ---------------------------------------------------------------------------
-- Students, parents, links
-- ---------------------------------------------------------------------------
create policy students_select on public.students for select to authenticated
  using ((select app_private.can_view_student(id)));
create policy students_insert on public.students for insert to authenticated
  with check ((select app_private.has_permission('students.manage')));
create policy students_update on public.students for update to authenticated
  using ((select app_private.has_permission('students.manage'))
         or id = any ((select app_private.my_student_ids())::uuid[])
         or id = any ((select app_private.coach_student_ids())::uuid[]))
  with check ((select app_private.has_permission('students.manage'))
         or id = any ((select app_private.my_student_ids())::uuid[])
         or id = any ((select app_private.coach_student_ids())::uuid[]));

create policy parents_select on public.parents for select to authenticated
  using (profile_id = (select auth.uid())
         or (select app_private.has_permission('students.view'))
         or exists (select 1 from public.parent_students ps
                    where ps.parent_id = parents.id
                      and ps.student_id = any ((select app_private.coach_student_ids())::uuid[])));
create policy parents_insert on public.parents for insert to authenticated
  with check ((select app_private.has_permission('students.manage')));

create policy parent_students_select on public.parent_students for select to authenticated
  using (parent_id = (select app_private.my_parent_id())
         or student_id = any ((select app_private.my_student_ids())::uuid[])
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or (select app_private.has_permission('students.view')));
-- Only staff link guardians to EXISTING students (prevents a parent claiming someone else's child).
create policy parent_students_write on public.parent_students for all to authenticated
  using ((select app_private.has_permission('students.manage')))
  with check ((select app_private.has_permission('students.manage')));

create policy student_coaches_select on public.student_coaches for select to authenticated
  using ((select app_private.can_view_student(student_id)));
create policy student_coaches_write on public.student_coaches for all to authenticated
  using ((select app_private.has_permission('students.manage')))
  with check ((select app_private.has_permission('students.manage')));

-- ---------------------------------------------------------------------------
-- Programmes & packages (catalogue readable by all signed-in users)
-- ---------------------------------------------------------------------------
create policy programmes_select on public.programmes for select to authenticated
  using (is_active or (select app_private.has_permission('programmes.manage')));
create policy programmes_write on public.programmes for all to authenticated
  using ((select app_private.has_permission('programmes.manage')))
  with check ((select app_private.has_permission('programmes.manage')));

create policy programme_locations_select on public.programme_locations for select to authenticated
  using (is_active or (select app_private.has_permission('programmes.manage')));
create policy programme_locations_write on public.programme_locations for all to authenticated
  using ((select app_private.has_permission('programmes.manage')))
  with check ((select app_private.has_permission('programmes.manage')));

create policy packages_select on public.packages for select to authenticated
  using (is_active or (select app_private.has_permission('packages.manage')));
create policy packages_write on public.packages for all to authenticated
  using ((select app_private.has_permission('packages.manage')))
  with check ((select app_private.has_permission('packages.manage')));

create policy package_programmes_select on public.package_programmes for select to authenticated using (true);
create policy package_programmes_write on public.package_programmes for all to authenticated
  using ((select app_private.has_permission('packages.manage')))
  with check ((select app_private.has_permission('packages.manage')));
create policy package_locations_select on public.package_locations for select to authenticated using (true);
create policy package_locations_write on public.package_locations for all to authenticated
  using ((select app_private.has_permission('packages.manage')))
  with check ((select app_private.has_permission('packages.manage')));

-- Purchases & credits: owner/guardian and finance staff. Coaches see credit
-- counts through an RPC (Phase 4), never prices.
create policy package_purchases_select on public.package_purchases for select to authenticated
  using (student_id = any ((select app_private.my_student_ids())::uuid[])
         or (select app_private.has_permission('packages.view')));
create policy package_purchases_write on public.package_purchases for all to authenticated
  using ((select app_private.has_permission('packages.manage')))
  with check ((select app_private.has_permission('packages.manage')));

create policy credit_ledger_select on public.credit_ledger for select to authenticated
  using ((select app_private.has_permission('packages.view'))
         or exists (select 1 from public.package_purchases pp
                    where pp.id = credit_ledger.package_purchase_id
                      and pp.student_id = any ((select app_private.my_student_ids())::uuid[])));

-- ---------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------
create policy lesson_sessions_select on public.lesson_sessions for select to authenticated
  using ((select app_private.has_permission('bookings.view_all'))
         or coach_id = (select app_private.my_coach_id())
         or exists (select 1 from public.bookings b
                    where b.session_id = lesson_sessions.id
                      and b.student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy lesson_sessions_write on public.lesson_sessions for all to authenticated
  using ((select app_private.has_permission('schedules.manage')) or (select app_private.has_permission('bookings.manage')))
  with check ((select app_private.has_permission('schedules.manage')) or (select app_private.has_permission('bookings.manage')));

create policy bookings_select on public.bookings for select to authenticated
  using (student_id = any ((select app_private.my_student_ids())::uuid[])
         or coach_id = (select app_private.my_coach_id())
         or (select app_private.has_permission('bookings.view_all')));
-- Students/parents/coaches create and change bookings only through RPCs (Phase 3).
create policy bookings_write on public.bookings for all to authenticated
  using ((select app_private.has_permission('bookings.manage')))
  with check ((select app_private.has_permission('bookings.manage')));

create policy booking_attendance_select on public.booking_attendance for select to authenticated
  using (exists (select 1 from public.bookings b
                 where b.id = booking_attendance.booking_id
                   and (b.student_id = any ((select app_private.my_student_ids())::uuid[])
                        or b.coach_id = (select app_private.my_coach_id())))
         or (select app_private.has_permission('bookings.view_all')));
create policy booking_attendance_write on public.booking_attendance for all to authenticated
  using ((select app_private.has_permission('attendance.manage')))
  with check ((select app_private.has_permission('attendance.manage')));

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
create policy payment_methods_select on public.payment_methods for select to authenticated
  using (is_active or (select app_private.has_permission('payments.manage')));
create policy payment_methods_write on public.payment_methods for all to authenticated
  using ((select app_private.has_permission('payments.manage')))
  with check ((select app_private.has_permission('payments.manage')));

create policy payments_select on public.payments for select to authenticated
  using (student_id = any ((select app_private.my_student_ids())::uuid[])
         or submitted_by = (select auth.uid())
         or (select app_private.has_permission('payments.view')));
-- Payer submits proof: always lands as 'submitted', never verified.
create policy payments_insert_payer on public.payments for insert to authenticated
  with check (student_id = any ((select app_private.my_student_ids())::uuid[])
              and submitted_by = (select auth.uid())
              and status = 'submitted'
              and verified_by is null and verified_at is null
              and receipt_number is null
              and gateway is null and gateway_transaction_id is null and gateway_payload is null);
create policy payments_insert_staff on public.payments for insert to authenticated
  with check ((select app_private.has_permission('payments.manage')) and status = 'submitted');
-- Verification (status change, receipt number) happens in the verify_payment RPC.
create policy payments_update_staff on public.payments for update to authenticated
  using ((select app_private.has_permission('payments.manage')) and status = 'submitted')
  with check ((select app_private.has_permission('payments.manage')) and status = 'submitted');

create policy refunds_select on public.refunds for select to authenticated
  using ((select app_private.has_permission('payments.view'))
         or exists (select 1 from public.payments p
                    where p.id = refunds.payment_id
                      and p.student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy refunds_write on public.refunds for all to authenticated
  using ((select app_private.has_permission('refunds.manage')))
  with check ((select app_private.has_permission('refunds.manage')));

-- ---------------------------------------------------------------------------
-- Coaching records
-- ---------------------------------------------------------------------------
create policy coaching_notes_select on public.coaching_notes for select to authenticated
  using ((select app_private.has_permission('coaching.view_all'))
         or coach_id = (select app_private.my_coach_id())
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or (published_at is not null and student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy coaching_notes_insert on public.coaching_notes for insert to authenticated
  with check ((select app_private.has_permission('coaching.manage'))
              or (coach_id = (select app_private.my_coach_id())
                  and student_id = any ((select app_private.coach_student_ids())::uuid[])));
create policy coaching_notes_update on public.coaching_notes for update to authenticated
  using ((select app_private.has_permission('coaching.manage')) or coach_id = (select app_private.my_coach_id()))
  with check ((select app_private.has_permission('coaching.manage'))
              or (coach_id = (select app_private.my_coach_id())
                  and student_id = any ((select app_private.coach_student_ids())::uuid[])));
create policy coaching_notes_delete on public.coaching_notes for delete to authenticated
  using ((select app_private.has_permission('coaching.manage'))
         or (coach_id = (select app_private.my_coach_id()) and published_at is null));

create policy coaching_private_select on public.coaching_private_notes for all to authenticated
  using (exists (select 1 from public.coaching_notes n
                 where n.id = coaching_private_notes.coaching_note_id
                   and (n.coach_id = (select app_private.my_coach_id())
                        or (select app_private.has_permission('coaching.view_all')))))
  with check (exists (select 1 from public.coaching_notes n
                 where n.id = coaching_private_notes.coaching_note_id
                   and (n.coach_id = (select app_private.my_coach_id())
                        or (select app_private.has_permission('coaching.manage')))));

create policy assessments_select on public.assessments for select to authenticated
  using ((select app_private.has_permission('coaching.view_all'))
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or (shared_at is not null and student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy assessments_write on public.assessments for all to authenticated
  using ((select app_private.has_permission('coaching.manage')) or coach_id = (select app_private.my_coach_id()))
  with check ((select app_private.has_permission('coaching.manage'))
              or (coach_id = (select app_private.my_coach_id())
                  and student_id = any ((select app_private.coach_student_ids())::uuid[])));

create policy milestones_select on public.student_milestones for select to authenticated
  using ((select app_private.can_view_student(student_id)));
create policy milestones_write on public.student_milestones for all to authenticated
  using ((select app_private.has_permission('coaching.manage')) or student_id = any ((select app_private.coach_student_ids())::uuid[]))
  with check ((select app_private.has_permission('coaching.manage')) or student_id = any ((select app_private.coach_student_ids())::uuid[]));

-- Drills: coaches and staff see the whole library; students see library drills
-- plus any drill assigned to them.
create policy drills_select on public.drills for select to authenticated
  using ((select app_private.has_permission('drills.manage'))
         or (select app_private.my_coach_id()) is not null
         or (is_active and is_library)
         or exists (select 1 from public.student_drills sd
                    where sd.drill_id = drills.id
                      and sd.student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy drills_insert on public.drills for insert to authenticated
  with check ((select app_private.has_permission('drills.manage'))
              or ((select app_private.my_coach_id()) is not null and created_by = (select auth.uid())));
create policy drills_update on public.drills for update to authenticated
  using ((select app_private.has_permission('drills.manage')) or created_by = (select auth.uid()))
  with check ((select app_private.has_permission('drills.manage')) or created_by = (select auth.uid()));

create policy student_drills_select on public.student_drills for select to authenticated
  using ((select app_private.can_view_student(student_id)));
create policy student_drills_insert on public.student_drills for insert to authenticated
  with check ((select app_private.has_permission('coaching.manage'))
              or (coach_id = (select app_private.my_coach_id())
                  and student_id = any ((select app_private.coach_student_ids())::uuid[])));
create policy student_drills_update on public.student_drills for update to authenticated
  using ((select app_private.has_permission('coaching.manage'))
         or coach_id = (select app_private.my_coach_id())
         or student_id = any ((select app_private.my_student_ids())::uuid[]))
  with check ((select app_private.has_permission('coaching.manage'))
         or coach_id = (select app_private.my_coach_id())
         or student_id = any ((select app_private.my_student_ids())::uuid[]));

create policy practice_logs_select on public.practice_logs for select to authenticated
  using (exists (select 1 from public.student_drills sd
                 where sd.id = practice_logs.student_drill_id
                   and (select app_private.can_view_student(sd.student_id))));
create policy practice_logs_insert on public.practice_logs for insert to authenticated
  with check (logged_by = (select auth.uid())
              and exists (select 1 from public.student_drills sd
                          where sd.id = practice_logs.student_drill_id
                            and sd.student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy practice_logs_modify_own on public.practice_logs for update to authenticated
  using (logged_by = (select auth.uid())) with check (logged_by = (select auth.uid()));
create policy practice_logs_delete_own on public.practice_logs for delete to authenticated
  using (logged_by = (select auth.uid()));

create policy swing_videos_select on public.swing_videos for select to authenticated
  using ((select app_private.has_permission('coaching.view_all'))
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or (is_shared and student_id = any ((select app_private.my_student_ids())::uuid[]))
         or uploaded_by = (select auth.uid()));
create policy swing_videos_insert on public.swing_videos for insert to authenticated
  with check (uploaded_by = (select auth.uid())
              and ((select app_private.has_permission('coaching.manage'))
                   or student_id = any ((select app_private.coach_student_ids())::uuid[])
                   or student_id = any ((select app_private.my_student_ids())::uuid[])));
create policy swing_videos_update on public.swing_videos for update to authenticated
  using ((select app_private.has_permission('coaching.manage'))
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or uploaded_by = (select auth.uid()))
  with check ((select app_private.has_permission('coaching.manage'))
         or student_id = any ((select app_private.coach_student_ids())::uuid[])
         or uploaded_by = (select auth.uid()));
create policy swing_videos_delete on public.swing_videos for delete to authenticated
  using ((select app_private.has_permission('coaching.manage')) or uploaded_by = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Remuneration: a coach sees only their own; finance staff see all.
-- ---------------------------------------------------------------------------
create policy pay_rules_select on public.coach_pay_rules for select to authenticated
  using ((select app_private.has_permission('coach_pay.manage'))
         or (select app_private.has_permission('finance.view'))
         or coach_id = (select app_private.my_coach_id()));
create policy pay_rules_write on public.coach_pay_rules for all to authenticated
  using ((select app_private.has_permission('coach_pay.manage')))
  with check ((select app_private.has_permission('coach_pay.manage')));

create policy earnings_select on public.coach_earnings for select to authenticated
  using ((select app_private.has_permission('coach_pay.manage'))
         or (select app_private.has_permission('finance.view'))
         or coach_id = (select app_private.my_coach_id()));
create policy earnings_write on public.coach_earnings for all to authenticated
  using ((select app_private.has_permission('coach_pay.manage')))
  with check ((select app_private.has_permission('coach_pay.manage')));

create policy statements_select on public.coach_statements for select to authenticated
  using ((select app_private.has_permission('coach_pay.manage'))
         or (select app_private.has_permission('finance.view'))
         or coach_id = (select app_private.my_coach_id()));
create policy statements_write on public.coach_statements for all to authenticated
  using ((select app_private.has_permission('coach_pay.manage')))
  with check ((select app_private.has_permission('coach_pay.manage')));

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create policy notifications_select_own on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy notifications_delete_own on public.notifications for delete to authenticated
  using (recipient_id = (select auth.uid()));

create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Guard triggers: owners may edit only some columns of shared rows.
-- ---------------------------------------------------------------------------
create or replace function app_private.guard_student_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app_private.has_permission('students.manage') or auth.uid() is null then
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id
     or new.status is distinct from old.status
     or new.is_junior is distinct from old.is_junior
     or new.created_by is distinct from old.created_by
     or new.archived_at is distinct from old.archived_at then
    raise exception 'Only academy staff can change account status or links'
      using errcode = '42501';
  end if;
  -- Coaches (who are not the student/guardian) may only update coaching fields.
  if not (old.id = any (app_private.my_student_ids())) then
    if new.first_name is distinct from old.first_name
       or new.last_name is distinct from old.last_name
       or new.date_of_birth is distinct from old.date_of_birth
       or new.gender is distinct from old.gender
       or new.medical_notes is distinct from old.medical_notes
       or new.emergency_contact_name is distinct from old.emergency_contact_name
       or new.emergency_contact_phone is distinct from old.emergency_contact_phone
       or new.home_location_id is distinct from old.home_location_id then
      raise exception 'Coaches can only update golf details (level, handicap, goals, learning preferences)'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger students_guard before update on public.students
  for each row execute function app_private.guard_student_update();

create or replace function app_private.guard_coach_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app_private.has_permission('coaches.manage') or auth.uid() is null then
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id
     or new.is_active is distinct from old.is_active
     or new.auto_booking_enabled is distinct from old.auto_booking_enabled then
    raise exception 'Only academy staff can change coach status or booking settings'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger coaches_guard before update on public.coaches
  for each row execute function app_private.guard_coach_update();

create or replace function app_private.guard_student_drill_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null
     or app_private.has_permission('coaching.manage')
     or old.coach_id = app_private.my_coach_id() then
    return new;
  end if;
  -- Student / guardian: progress fields only.
  if new.drill_id is distinct from old.drill_id
     or new.student_id is distinct from old.student_id
     or new.coach_id is distinct from old.coach_id
     or new.booking_id is distinct from old.booking_id
     or new.instructions is distinct from old.instructions
     or new.target_repetitions is distinct from old.target_repetitions
     or new.due_on is distinct from old.due_on
     or new.coach_review is distinct from old.coach_review
     or new.reviewed_at is distinct from old.reviewed_at
     or new.status not in ('assigned', 'in_progress', 'completed') then
    raise exception 'Students can only update progress, completion and feedback'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger student_drills_guard before update on public.student_drills
  for each row execute function app_private.guard_student_drill_update();

create or replace function app_private.guard_swing_video_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null
     or app_private.has_permission('coaching.manage')
     or old.student_id = any (app_private.coach_student_ids()) then
    if new.student_id is distinct from old.student_id or new.storage_path is distinct from old.storage_path then
      raise exception 'A video cannot be moved to another student or file' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.student_id is distinct from old.student_id
     or new.storage_path is distinct from old.storage_path
     or new.coach_feedback is distinct from old.coach_feedback
     or new.technical_observations is distinct from old.technical_observations
     or new.is_shared is distinct from old.is_shared then
    raise exception 'Only the coach can add feedback to a video' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger swing_videos_guard before update on public.swing_videos
  for each row execute function app_private.guard_swing_video_update();

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
