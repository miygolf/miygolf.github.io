-- =============================================================================
-- NUSA Golf Academy · Migration 0018 · Phase 7: phone push, data retention, hardening
-- * Web Push: devices subscribe through a checked function; the delivery queue
--   gains a push copy for people with a subscribed device.
-- * Storage clean-up queue: a deleted swing-video record queues its file, which
--   the server removes through the Storage API (files cannot be removed in SQL).
-- * Retention (PDPA): videos go some days after video consent is withdrawn,
--   archived students are anonymised after data.retention_months, unfinished
--   uploads and old audit entries are cleared. A super admin can anonymise an
--   archived student at once (erasure request).
-- * Indexes on every foreign key (deletes and joins never scan whole tables).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Settings
-- -----------------------------------------------------------------------------
insert into public.system_settings (key, value, description, is_public) values
  ('notifications.push_enabled', 'true', 'Send notifications to phones that turned on app notifications (needs VAPID keys on the server)', true),
  ('privacy.video_removal_days', '30', 'Days after video consent is withdrawn before the student''s swing videos are deleted', false),
  ('data.audit_retention_months', '36', 'Months to keep audit log entries', false)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 2. Web Push subscriptions (one row per device; the device belongs to whoever
--    subscribed it last, so a shared phone never notifies the previous person)
-- -----------------------------------------------------------------------------
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://[^/\s]+/\S*$' or char_length(p_endpoint) > 1000
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}={0,2}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{16,32}={0,2}$' then
    raise exception 'This phone gave an invalid subscription' using errcode = 'P0001', hint = 'PUSH_INVALID';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and profile_id <> v_uid;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth_key, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth_key = excluded.auth_key, user_agent = excluded.user_agent, updated_at = now();
  -- At most 10 devices per person: the oldest go.
  delete from public.push_subscriptions
  where profile_id = v_uid and id not in (
    select id from public.push_subscriptions where profile_id = v_uid order by updated_at desc limit 10);
end;
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and profile_id = auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- 3. Delivery queue: a push copy for people with a subscribed device
-- -----------------------------------------------------------------------------
create or replace function app_private.queue_delivery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.profiles%rowtype;
begin
  if new.data -> 'in_app_only' = 'true'::jsonb then
    return new;
  end if;
  select * into p from public.profiles where id = new.recipient_id;
  if p.id is null or p.status <> 'active' then
    return new;
  end if;
  if app_private.setting_bool('notifications.email_enabled', true) and p.notify_email and p.email is not null then
    insert into public.notification_outbox (notification_id, channel) values (new.id, 'email')
    on conflict (notification_id, channel) do nothing;
  end if;
  if app_private.setting_bool('notifications.whatsapp_enabled', false) and p.notify_whatsapp and p.phone is not null then
    insert into public.notification_outbox (notification_id, channel) values (new.id, 'whatsapp')
    on conflict (notification_id, channel) do nothing;
  end if;
  if app_private.setting_bool('notifications.push_enabled', true)
     and exists (select 1 from public.push_subscriptions s where s.profile_id = p.id) then
    insert into public.notification_outbox (notification_id, channel) values (new.id, 'push')
    on conflict (notification_id, channel) do nothing;
  end if;
  return new;
end;
$$;

-- claim_outbox now also returns the recipient (the worker looks up their devices).
drop function if exists public.claim_outbox(integer);
create function public.claim_outbox(p_limit integer default 20)
returns table (
  id uuid, channel public.delivery_channel, attempts integer, recipient_id uuid, recipient_name text,
  email text, phone text, language text, title text, body text, link text,
  type public.notification_type, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Recipient opted out, lost the address or device, or was suspended since it was queued.
  update public.notification_outbox o
     set status = 'skipped', last_error = 'Recipient opted out or has no address'
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  where o.notification_id = n.id and o.status = 'pending'
    and (p.status <> 'active'
         or (o.channel = 'email' and (not p.notify_email or p.email is null))
         or (o.channel = 'whatsapp' and (not p.notify_whatsapp or p.phone is null))
         or (o.channel = 'push' and not exists (select 1 from public.push_subscriptions s where s.profile_id = p.id)));
  -- News that is days old is no longer worth sending.
  update public.notification_outbox o
     set status = 'skipped', last_error = 'Too old to send'
  where o.status = 'pending' and o.created_at < now() - interval '3 days';

  return query
  with picked as (
    select o.id from public.notification_outbox o
    where o.status = 'pending' and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  ), leased as (
    update public.notification_outbox o
       set attempts = o.attempts + 1, next_attempt_at = now() + interval '10 minutes'
    from picked where o.id = picked.id
    returning o.id, o.channel, o.attempts, o.notification_id
  )
  select l.id, l.channel, l.attempts::integer, p.id, p.full_name, p.email, p.phone, p.preferred_language,
         n.title, n.body, n.link, n.type, n.created_at
  from leased l
  join public.notifications n on n.id = l.notification_id
  join public.profiles p on p.id = n.recipient_id;
end;
$$;

create or replace function public.outbox_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'email_enabled', app_private.setting_bool('notifications.email_enabled', true),
    'whatsapp_enabled', app_private.setting_bool('notifications.whatsapp_enabled', false),
    'push_enabled', app_private.setting_bool('notifications.push_enabled', true),
    'push_devices', (select count(*) from public.push_subscriptions),
    'counts', coalesce((
      select jsonb_object_agg(k, n) from (
        select o.channel::text || '.' || o.status::text as k, count(*) as n
        from public.notification_outbox o where o.created_at > now() - interval '30 days'
        group by 1) t), '{}'::jsonb),
    'due', (select count(*) from public.notification_outbox o where o.status = 'pending' and o.next_attempt_at <= now()),
    'problems', coalesce((
      select jsonb_agg(t order by t.at desc) from (
        select o.id, o.channel, o.status, o.attempts, o.last_error as error, o.updated_at as at,
               n.title, p.full_name as recipient
        from public.notification_outbox o
        join public.notifications n on n.id = o.notification_id
        join public.profiles p on p.id = n.recipient_id
        where o.status in ('failed', 'skipped') or (o.status = 'pending' and o.attempts > 0)
        order by o.updated_at desc
        limit 25) t), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Storage clean-up queue (files are removed by the server's Storage API call)
-- -----------------------------------------------------------------------------
create table if not exists app_private.storage_deletions (
  id              uuid primary key default gen_random_uuid(),
  bucket          text not null,
  path            text not null,
  reason          text not null,
  attempts        smallint not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  unique (bucket, path)
);
alter table app_private.storage_deletions enable row level security;
revoke all on app_private.storage_deletions from public, anon, authenticated;

create or replace function app_private.queue_video_file_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into app_private.storage_deletions (bucket, path, reason)
  values ('swing-videos', old.storage_path, 'video record deleted')
  on conflict (bucket, path) do nothing;
  return old;
end;
$$;
drop trigger if exists swing_videos_queue_file_removal on public.swing_videos;
create trigger swing_videos_queue_file_removal after delete on public.swing_videos
  for each row execute function app_private.queue_video_file_removal();

create or replace function public.claim_storage_deletions(p_limit integer default 50)
returns table (id uuid, bucket text, path text)
language sql
security definer
set search_path = ''
as $$
  update app_private.storage_deletions d
     set attempts = d.attempts + 1, next_attempt_at = now() + interval '1 hour'
   where d.id in (
     select x.id from app_private.storage_deletions x
     where x.next_attempt_at <= now() and x.attempts < 10
     order by x.created_at
     limit greatest(1, least(coalesce(p_limit, 50), 200))
     for update skip locked)
  returning d.id, d.bucket, d.path;
$$;

create or replace function public.finish_storage_deletion(p_id uuid, p_ok boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ok then
    delete from app_private.storage_deletions where id = p_id;
  else
    update app_private.storage_deletions
       set last_error = left(coalesce(p_error, 'Unknown error'), 500)
     where id = p_id;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Anonymising a student (retention or erasure request)
-- -----------------------------------------------------------------------------
alter table public.students add column if not exists anonymised_at timestamptz;

-- Removes the student's personal and coaching data, keeps lesson, package and
-- payment history (financial records) under an anonymous name, and deletes
-- the student's own login when it is used for nothing else.
create or replace function app_private.anonymise_student(p_student_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
  v_user_gone boolean := false;
begin
  select profile_id into v_profile from public.students
  where id = p_student_id and anonymised_at is null for update;
  if not found then
    return false;
  end if;

  delete from public.swing_videos where student_id = p_student_id;   -- files queued by trigger
  delete from public.coaching_notes where student_id = p_student_id; -- private notes cascade
  delete from public.assessments where student_id = p_student_id;
  delete from public.student_milestones where student_id = p_student_id;
  delete from public.student_drills where student_id = p_student_id;  -- practice logs cascade
  delete from public.parent_students where student_id = p_student_id;
  delete from public.student_coaches where student_id = p_student_id;
  update public.bookings set student_note = null where student_id = p_student_id and student_note is not null;
  update public.consent_records set given_by_name = null where student_id = p_student_id and given_by_name is not null;

  update public.students set
    first_name = 'Former student', last_name = '', date_of_birth = null, gender = null,
    handicap = null, goals = null, learning_preferences = null, medical_notes = null,
    emergency_contact_name = null, emergency_contact_phone = null, profile_id = null,
    status = 'archived', anonymised_at = now()
  where id = p_student_id;

  -- The student's own login goes too, unless it is also a parent, coach or staff account.
  if v_profile is not null
     and not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
                     where ur.user_id = v_profile and r.key <> 'student')
     and not exists (select 1 from public.coaches c where c.profile_id = v_profile)
     and not exists (select 1 from public.parents pa join public.parent_students ps on ps.parent_id = pa.id
                     where pa.profile_id = v_profile)
     and not exists (select 1 from public.students s where s.profile_id = v_profile) then
    begin
      delete from auth.users where id = v_profile;
      v_user_gone := true;
    exception when others then
      update public.profiles set full_name = 'Former student', phone = null, avatar_path = null,
                                 status = 'archived', notify_email = false, notify_whatsapp = false
      where id = v_profile;
      delete from public.push_subscriptions where profile_id = v_profile;
    end;
  end if;

  -- Audit entries keep what happened and when, without the personal data.
  update public.audit_logs set old_data = null, new_data = null
  where (old_data is not null or new_data is not null)
    and (record_id = p_student_id
         or (v_profile is not null and record_id = v_profile)
         or old_data ->> 'student_id' = p_student_id::text
         or new_data ->> 'student_id' = p_student_id::text
         or (v_profile is not null and (old_data ->> 'profile_id' = v_profile::text
                                        or new_data ->> 'profile_id' = v_profile::text
                                        or old_data ->> 'user_id' = v_profile::text
                                        or new_data ->> 'user_id' = v_profile::text)));
  return true;
end;
$$;

-- Erasure request: a super admin (Manage users) anonymises an archived student now.
create or replace function public.anonymise_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.student_status;
  v_anon timestamptz;
begin
  if not app_private.has_permission('users.manage') then
    raise exception 'Only a super admin can erase a student''s data' using errcode = '42501';
  end if;
  select status, anonymised_at into v_status, v_anon from public.students where id = p_student_id;
  if not found then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'NOT_FOUND';
  end if;
  if v_anon is not null then
    raise exception 'This student''s data was already erased' using errcode = 'P0001', hint = 'ALREADY_ANONYMISED';
  end if;
  if v_status <> 'archived' then
    raise exception 'Archive the student first' using errcode = 'P0001', hint = 'ARCHIVE_FIRST';
  end if;
  if exists (select 1 from public.bookings b where b.student_id = p_student_id
             and b.status in ('requested', 'confirmed') and b.starts_at > now()) then
    raise exception 'Cancel the student''s upcoming lessons first' using errcode = 'P0001', hint = 'HAS_UPCOMING';
  end if;
  perform app_private.anonymise_student(p_student_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Retention jobs, run with the daily jobs
-- -----------------------------------------------------------------------------
create or replace function app_private.retention_jobs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_months integer := least(greatest(app_private.setting_int('data.retention_months', 24), 1), 240);
  v_video_days integer := least(greatest(app_private.setting_int('privacy.video_removal_days', 30), 0), 365);
  v_audit_months integer := least(greatest(app_private.setting_int('data.audit_retention_months', 36), 6), 240);
  v_students integer := 0;
  v_videos integer := 0;
  v_uploads integer := 0;
  v_n integer;
  r record;
begin
  -- Swing videos of students whose video consent was withdrawn (and not given again).
  delete from public.swing_videos v
  where v.student_id in (
    select c.student_id from public.consent_records c
    where c.consent_type = 'video_recording' and c.student_id is not null and c.withdrawn_at is not null
    group by c.student_id
    having max(c.withdrawn_at) < now() - make_interval(days => v_video_days))
    and not app_private.has_video_consent(v.student_id);
  get diagnostics v_videos = row_count;

  -- Uploads that never finished.
  delete from public.swing_videos where status = 'uploading' and created_at < now() - interval '2 days';
  get diagnostics v_uploads = row_count;

  -- Archived students past the retention period.
  for r in
    select s.id from public.students s
    where s.status = 'archived' and s.anonymised_at is null
      and s.archived_at < now() - make_interval(months => v_months)
      and not exists (select 1 from public.bookings b where b.student_id = s.id
                      and b.status in ('requested', 'confirmed') and b.starts_at > now())
    limit 200
  loop
    if app_private.anonymise_student(r.id) then
      v_students := v_students + 1;
    end if;
  end loop;

  delete from public.audit_logs where created_at < now() - make_interval(months => v_audit_months);
  delete from public.notifications where created_at < now() - interval '365 days';
  get diagnostics v_n = row_count;

  return jsonb_build_object('students_anonymised', v_students, 'videos_removed', v_videos,
                            'unfinished_uploads_removed', v_uploads, 'old_notifications_removed', v_n);
end;
$$;

create or replace function public.run_daily_jobs()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select app_private.daily_jobs() || app_private.retention_jobs();
$$;

create or replace function public.staff_run_daily_jobs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return app_private.daily_jobs() || app_private.retention_jobs();
end;
$$;

-- What retention will do next, for the settings page.
create or replace function public.retention_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_months integer := least(greatest(app_private.setting_int('data.retention_months', 24), 1), 240);
begin
  if not app_private.has_permission('settings.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'retention_months', v_months,
    'video_removal_days', app_private.setting_int('privacy.video_removal_days', 30),
    'archived_students', (select count(*) from public.students where status = 'archived' and anonymised_at is null),
    'due_for_anonymising', (select count(*) from public.students where status = 'archived' and anonymised_at is null
                              and archived_at < now() - make_interval(months => v_months)),
    'anonymised', (select count(*) from public.students where anonymised_at is not null),
    'files_waiting_removal', (select count(*) from app_private.storage_deletions),
    'files_failing', (select count(*) from app_private.storage_deletions where last_error is not null));
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Indexes on foreign keys
-- -----------------------------------------------------------------------------
create index if not exists announcements_location_id_fk_idx on public.announcements (location_id);
create index if not exists announcements_sent_by_fk_idx on public.announcements (sent_by);
create index if not exists assessments_booking_id_fk_idx on public.assessments (booking_id);
create index if not exists assessments_created_by_fk_idx on public.assessments (created_by);
create index if not exists booking_attendance_marked_by_fk_idx on public.booking_attendance (marked_by);
create index if not exists bookings_cancelled_by_fk_idx on public.bookings (cancelled_by);
create index if not exists bookings_decided_by_fk_idx on public.bookings (decided_by);
create index if not exists bookings_programme_id_fk_idx on public.bookings (programme_id);
create index if not exists bookings_requested_by_fk_idx on public.bookings (requested_by);
create index if not exists bookings_rescheduled_from_id_fk_idx on public.bookings (rescheduled_from_id);
create index if not exists coach_availability_coach_id_location_id_fk_idx on public.coach_availability (coach_id, location_id);
create index if not exists coach_earnings_adjusted_by_fk_idx on public.coach_earnings (adjusted_by);
create index if not exists coach_earnings_booking_id_fk_idx on public.coach_earnings (booking_id);
create index if not exists coach_earnings_rule_id_fk_idx on public.coach_earnings (rule_id);
create index if not exists coach_earnings_statement_id_fk_idx on public.coach_earnings (statement_id);
create index if not exists coach_pay_rules_approved_by_fk_idx on public.coach_pay_rules (approved_by);
create index if not exists coach_pay_rules_location_id_fk_idx on public.coach_pay_rules (location_id);
create index if not exists coach_pay_rules_programme_id_fk_idx on public.coach_pay_rules (programme_id);
create index if not exists coach_statements_approved_by_fk_idx on public.coach_statements (approved_by);
create index if not exists coach_time_off_created_by_fk_idx on public.coach_time_off (created_by);
create index if not exists coaching_notes_created_by_fk_idx on public.coaching_notes (created_by);
create index if not exists consent_records_recorded_by_fk_idx on public.consent_records (recorded_by);
create index if not exists credit_ledger_performed_by_fk_idx on public.credit_ledger (performed_by);
create index if not exists drills_created_by_fk_idx on public.drills (created_by);
create index if not exists lesson_sessions_created_by_fk_idx on public.lesson_sessions (created_by);
create index if not exists lesson_sessions_programme_id_fk_idx on public.lesson_sessions (programme_id);
create index if not exists package_purchases_created_by_fk_idx on public.package_purchases (created_by);
create index if not exists package_purchases_package_id_fk_idx on public.package_purchases (package_id);
create index if not exists parent_students_created_by_fk_idx on public.parent_students (created_by);
create index if not exists payments_method_id_fk_idx on public.payments (method_id);
create index if not exists payments_submitted_by_fk_idx on public.payments (submitted_by);
create index if not exists payments_verified_by_fk_idx on public.payments (verified_by);
create index if not exists practice_logs_logged_by_fk_idx on public.practice_logs (logged_by);
create index if not exists refunds_approved_by_fk_idx on public.refunds (approved_by);
create index if not exists refunds_method_id_fk_idx on public.refunds (method_id);
create index if not exists refunds_requested_by_fk_idx on public.refunds (requested_by);
create index if not exists role_permissions_granted_by_fk_idx on public.role_permissions (granted_by);
create index if not exists student_coaches_assigned_by_fk_idx on public.student_coaches (assigned_by);
create index if not exists student_drills_assigned_by_fk_idx on public.student_drills (assigned_by);
create index if not exists student_drills_booking_id_fk_idx on public.student_drills (booking_id);
create index if not exists student_milestones_achieved_by_fk_idx on public.student_milestones (achieved_by);
create index if not exists student_milestones_coach_id_fk_idx on public.student_milestones (coach_id);
create index if not exists students_created_by_fk_idx on public.students (created_by);
create index if not exists system_settings_updated_by_fk_idx on public.system_settings (updated_by);
create index if not exists user_roles_granted_by_fk_idx on public.user_roles (granted_by);
create index if not exists coach_availability_location_id_fk_idx on public.coach_availability (location_id);
create index if not exists lesson_sessions_facility_id_fk_idx on public.lesson_sessions (facility_id);
create index if not exists payments_booking_id_fk_idx on public.payments (booking_id);
create index if not exists swing_videos_uploaded_by_fk_idx on public.swing_videos (uploaded_by);
create index if not exists coach_pay_rules_coach_id_fk_idx on public.coach_pay_rules (coach_id);

-- -----------------------------------------------------------------------------
-- 8. Grants
-- -----------------------------------------------------------------------------
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
revoke all on function public.claim_outbox(integer) from public, anon, authenticated;
revoke all on function public.claim_storage_deletions(integer) from public, anon, authenticated;
revoke all on function public.finish_storage_deletion(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.anonymise_student(uuid) from public, anon;
revoke all on function public.retention_overview() from public, anon;
revoke all on function public.outbox_overview() from public, anon;
revoke all on function public.run_daily_jobs() from public, anon, authenticated;
revoke all on function public.staff_run_daily_jobs() from public, anon;
revoke all on function app_private.anonymise_student(uuid) from public, anon, authenticated;
revoke all on function app_private.retention_jobs() from public, anon, authenticated;
revoke all on function app_private.queue_video_file_removal() from public, anon, authenticated;

grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
grant execute on function public.claim_outbox(integer) to service_role;
grant execute on function public.claim_storage_deletions(integer) to service_role;
grant execute on function public.finish_storage_deletion(uuid, boolean, text) to service_role;
grant execute on function public.anonymise_student(uuid) to authenticated;
grant execute on function public.retention_overview() to authenticated;
grant execute on function public.outbox_overview() to authenticated;
grant execute on function public.run_daily_jobs() to service_role;
grant execute on function public.staff_run_daily_jobs() to authenticated;
grant execute on function app_private.anonymise_student(uuid) to service_role;
grant execute on function app_private.retention_jobs() to service_role;
