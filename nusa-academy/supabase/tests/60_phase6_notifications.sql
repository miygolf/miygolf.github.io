-- =============================================================================
-- Phase 6 test-suite: delivery preferences, the email / WhatsApp queue and the
-- worker functions (service role only), daily jobs (lesson reminders, package
-- expiry warnings, de-duplication), delivery status and retry, announcements
-- (audiences, locations, in-app only), reports overview (finance only with
-- finance access) and who may do what.
-- People from suite 10: …01 admin, …02 manager, …03 Coach A, …04 Coach B,
-- …05 Sam, …06 Siti, …07 Pat (guardian of Jay), …08 Quinn (guardian of Kay).
-- =============================================================================
-- Tests book several single lessons for one student in a month: the monthly limit is tested in 99e.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create function tests.outbox(p_notification uuid) returns text language sql stable security definer as $$
  select coalesce(string_agg(channel::text, ',' order by channel::text), '') from public.notification_outbox
  where notification_id = p_notification;
$$;
create function tests.ping(p_profile uuid, p_data jsonb default '{}') returns uuid language sql security definer as $$
  insert into public.notifications (recipient_id, type, title, body, data)
  values (p_profile, 'system', 'Test ping', 'Hello', p_data) returning id;
$$;
create function tests.count_type(p_profile uuid, p_type public.notification_type) returns integer language sql stable security definer as $$
  select count(*)::integer from public.notifications where recipient_id = p_profile and type = p_type;
$$;
grant execute on all functions in schema tests to authenticated, anon, service_role;

-- Clear what earlier suites queued so the worker tests see only their own rows.
update public.notification_outbox set status = 'sent', sent_at = now() where status = 'pending';

-- -----------------------------------------------------------------------------
-- 1. Delivery preferences: own row, two columns only
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000005');  -- Sam
set local role authenticated;
update public.profiles set notify_whatsapp = true, phone = '012-345 6789' where id = auth.uid();
update public.profiles set notify_email = false where id = 'a0000000-0000-0000-0000-000000000006';  -- Siti: not mine
select tests.expect_fail($$update public.profiles set status = 'active' where id = auth.uid()$$, '42501', 'status is not a preference');
commit;
do $$ begin
  perform tests.assert((select notify_whatsapp from public.profiles where id = 'a0000000-0000-0000-0000-000000000005'), 'Sam turned WhatsApp on');
  perform tests.assert((select notify_email from public.profiles where id = 'a0000000-0000-0000-0000-000000000006'), 'nobody changes another person''s preferences');
end $$;

-- -----------------------------------------------------------------------------
-- 2. Queue: email by default, WhatsApp only when the academy and the person opt in
-- -----------------------------------------------------------------------------
do $$
declare n uuid;
begin
  n := tests.ping('a0000000-0000-0000-0000-000000000005');
  perform tests.assert(tests.outbox(n) = 'email', 'WhatsApp is off academy-wide by default, email on: ' || tests.outbox(n));
  update public.system_settings set value = 'true' where key = 'notifications.whatsapp_enabled';
  n := tests.ping('a0000000-0000-0000-0000-000000000005');
  perform tests.assert(tests.outbox(n) = 'email,whatsapp', 'both channels once switched on: ' || tests.outbox(n));
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  perform tests.assert(tests.outbox(n) = 'email', 'Siti has no WhatsApp opt-in (or phone): ' || tests.outbox(n));
  n := tests.ping('a0000000-0000-0000-0000-000000000005', '{"in_app_only": true}');
  perform tests.assert(tests.outbox(n) = '', 'in-app-only notifications are not sent out');
  update public.system_settings set value = 'false' where key = 'notifications.email_enabled';
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  perform tests.assert(tests.outbox(n) = '', 'email switched off academy-wide');
  update public.system_settings set value = 'true' where key = 'notifications.email_enabled';
  update public.profiles set status = 'suspended' where id = 'a0000000-0000-0000-0000-000000000006';
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  perform tests.assert(tests.outbox(n) = '', 'suspended people get nothing sent');
  update public.profiles set status = 'active' where id = 'a0000000-0000-0000-0000-000000000006';
end $$;

-- -----------------------------------------------------------------------------
-- 3. Worker functions belong to the server (service role) only
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- even the super admin
set local role authenticated;
select tests.expect_fail($$select * from public.claim_outbox(10)$$, '42501', 'browsers cannot claim the queue');
select tests.expect_fail($$select public.finish_outbox(gen_random_uuid(), 'sent')$$, '42501', 'browsers cannot mark messages sent');
select tests.expect_fail($$select public.run_daily_jobs()$$, '42501', 'the scheduled job is server-only');
select tests.expect_fail($$select count(*) from public.notification_outbox$$, '42501', 'the queue is not readable from the app');
select tests.expect_fail($$insert into public.notifications (recipient_id, type, title) values (auth.uid(), 'system', 'x')$$,
  '42501', 'nobody writes notifications directly');
rollback;
begin;
set local role anon;
select tests.expect_fail($$select * from public.claim_outbox(10)$$, '42501', 'anon cannot claim the queue');
rollback;

begin;
set local role service_role;
create temp table claimed on commit drop as select * from public.claim_outbox(100);
do $$
declare
  v_email uuid; v_wa uuid; v_n integer;
begin
  select count(*) into v_n from claimed;
  perform tests.assert(v_n = 4, 'four queued messages claimed, got ' || v_n);
  perform tests.assert((select count(*) from claimed where channel = 'whatsapp' and phone = '012-345 6789' and title = 'Test ping') = 1,
    'the claim carries the phone number and text');
  perform tests.assert((select count(*) from claimed where channel = 'email' and email = 'stua@nusa.test') = 2, 'and the email address');
  perform tests.assert(not exists (select 1 from public.claim_outbox(100)), 'claimed rows are leased, not handed out twice');
  select id into v_wa from claimed where channel = 'whatsapp';
  select id into v_email from claimed where channel = 'email' limit 1;
  perform public.finish_outbox(v_email, 'sent');
  perform tests.assert((select status = 'sent' and sent_at is not null from public.notification_outbox where id = v_email), 'sent is recorded');
  perform public.finish_outbox(v_wa, 'failed', 'Template not approved');
  perform tests.assert((select status = 'pending' and next_attempt_at > now() and last_error = 'Template not approved'
                        from public.notification_outbox where id = v_wa), 'a failure is retried later');
  update public.notification_outbox set attempts = 5 where id = v_wa;
  perform public.finish_outbox(v_wa, 'failed', 'Still failing');
  perform tests.assert((select status = 'failed' from public.notification_outbox where id = v_wa), 'five failures and it stops');
  perform tests.expect_fail(format('select public.finish_outbox(%L, %L)', v_wa, 'done'), '22023', 'unknown results refused');
end $$;
commit;

-- Opting out after a message was queued: the worker skips it.
do $$
declare n uuid;
begin
  n := tests.ping('a0000000-0000-0000-0000-000000000006');
  update public.profiles set notify_email = false where id = 'a0000000-0000-0000-0000-000000000006';
  set local role service_role;
  perform tests.assert(not exists (select 1 from public.claim_outbox(100) c join public.notification_outbox o on o.id = c.id
                                   where o.notification_id = n), 'an opted-out message is not handed to the worker');
  reset role;
  perform tests.assert((select status = 'skipped' from public.notification_outbox where notification_id = n), 'it is marked skipped');
  update public.profiles set notify_email = true where id = 'a0000000-0000-0000-0000-000000000006';
end $$;

-- -----------------------------------------------------------------------------
-- 4. Delivery status and retry (staff who send notifications)
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');  -- coach
set local role authenticated;
select tests.expect_fail($$select public.outbox_overview()$$, '42501', 'coaches do not see delivery status');
select tests.expect_fail($$select public.staff_run_daily_jobs()$$, '42501', 'coaches cannot run the daily jobs');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager
set local role authenticated;
do $$
declare v jsonb; v_failed uuid; v_sent uuid;
begin
  v := public.outbox_overview();
  perform tests.assert((v -> 'counts' ->> 'whatsapp.failed')::integer = 1, 'failed WhatsApp counted: ' || v::text);
  perform tests.assert((v ->> 'whatsapp_enabled')::boolean, 'shows the switches');
  perform tests.assert(jsonb_array_length(v -> 'problems') >= 2, 'failures and skips are listed');
  select (p ->> 'id')::uuid into v_failed from jsonb_array_elements(v -> 'problems') p where p ->> 'status' = 'failed' limit 1;
  perform public.retry_outbox(v_failed);
  perform tests.assert((public.outbox_overview() -> 'counts' ->> 'whatsapp.pending')::integer = 1, 'retry puts it back in the queue');
  perform tests.expect_fail(format('select public.retry_outbox(%L)', v_failed), 'RETRY_STATE', 'only failed or skipped can be retried');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 5. Daily jobs: lesson reminders and package expiry warnings, once each
-- -----------------------------------------------------------------------------
select tests.lesson('e6000000-0000-0000-0000-000000000001', tests.coach('a0000000-0000-0000-0000-000000000003'), tests.sam(),
                    'c0000000-0000-0000-0000-000000000005', date_trunc('hour', now()) + interval '20 hours 7 minutes', null, 200);
select tests.lesson('e6000000-0000-0000-0000-000000000002', tests.coach('a0000000-0000-0000-0000-000000000004'), tests.siti(),
                    'c0000000-0000-0000-0000-000000000005', date_trunc('hour', now()) + interval '5 days 7 minutes', null, 200);
insert into public.package_purchases (id, student_id, package_id, package_name, price_myr, credits_total, starts_at, expires_at, status)
values ('f6000000-0000-0000-0000-000000000001', tests.siti(), 'd0000000-0000-0000-0000-000000000001', 'P4 Four Lessons', 600, 4,
        now() - interval '50 days', now() + interval '5 days', 'active'),
       ('f6000000-0000-0000-0000-000000000002', tests.siti(), 'd0000000-0000-0000-0000-000000000001', 'P4 Four Lessons', 600, 4,
        now() - interval '50 days', now() + interval '40 days', 'active');
insert into public.credit_ledger (package_purchase_id, entry_type, credits) values
  ('f6000000-0000-0000-0000-000000000001', 'purchase', 4), ('f6000000-0000-0000-0000-000000000002', 'purchase', 4);

begin;
set local role service_role;
do $$
declare v jsonb;
begin
  v := public.run_daily_jobs();
  perform tests.assert((v ->> 'lesson_reminders')::integer >= 1, 'reminders sent: ' || v::text);
  perform tests.assert((select count(*) from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000005'
                        and type = 'lesson_reminder' and data ->> 'booking_id' = 'e6000000-0000-0000-0000-000000000001') = 1,
    'Sam is reminded about tomorrow''s lesson');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000005'
                               and type = 'lesson_reminder' and link = '/student/bookings'
                               and data ->> 'booking_id' = 'e6000000-0000-0000-0000-000000000001'), 'the reminder links to the booking');
  perform tests.assert(not exists (select 1 from public.notifications where type = 'lesson_reminder'
                                   and data ->> 'booking_id' = 'e6000000-0000-0000-0000-000000000002'), 'lessons days away wait');
  perform tests.assert(exists (select 1 from public.notifications where recipient_id = 'a0000000-0000-0000-0000-000000000006'
                               and type = 'package_expiring' and data ->> 'package_purchase_id' = 'f6000000-0000-0000-0000-000000000001'
                               and body like '4 credits left%'), 'Siti is warned her package expires soon');
  perform tests.assert(not exists (select 1 from public.notifications where type = 'package_expiring'
                                   and data ->> 'package_purchase_id' = 'f6000000-0000-0000-0000-000000000002'), 'not the one with 40 days left');
  v := public.run_daily_jobs();
  perform tests.assert((select count(*) from public.notifications where type = 'lesson_reminder'
                        and data ->> 'booking_id' = 'e6000000-0000-0000-0000-000000000001') = 1,
    'running again sends no second reminder');
  perform tests.assert((select count(*) from public.notifications where type = 'package_expiring'
                        and data ->> 'package_purchase_id' = 'f6000000-0000-0000-0000-000000000001') = 1, 'nor a second warning');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');  -- manager runs it by hand
set local role authenticated;
do $$ begin
  perform tests.assert((public.staff_run_daily_jobs() ->> 'lesson_reminders')::integer = 0, 'staff can run the jobs; still no duplicates');
end $$;
rollback;

-- -----------------------------------------------------------------------------
-- 6. Announcements
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$select public.send_announcement('Hi', 'Body', 'everyone')$$, '42501', 'coaches cannot announce');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
select tests.expect_fail($$select public.send_announcement(' ', 'Body', 'everyone')$$, 'TITLE_REQUIRED', 'a title is needed');
select tests.expect_fail($$select public.send_announcement('Hi', '', 'everyone')$$, 'MESSAGE_REQUIRED', 'a message is needed');
select tests.expect_fail($$select public.send_announcement('Hi', 'Body', 'aliens')$$, 'AUDIENCE_INVALID', 'known audiences only');
select tests.expect_fail($$select public.send_announcement('Hi', 'Body', 'everyone', 'https://evil.example')$$, 'LINK_INVALID',
  'links stay inside the app');
select tests.expect_fail($$select public.send_announcement('Hi', 'Body', 'everyone', '/x', gen_random_uuid())$$, 'LOCATION_INVALID',
  'unknown location refused');
do $$
declare v_n integer; v_parents integer;
begin
  select count(*) into v_parents from public.parents pa join public.profiles p on p.id = pa.profile_id
  where p.status = 'active' and exists (select 1 from public.parent_students ps join public.students s on s.id = ps.student_id
                                        where ps.parent_id = pa.id and s.status <> 'archived');
  v_n := public.send_announcement('Range closed Monday', 'Maintenance all day.', 'parents', '/parent/bookings');
  perform tests.assert(v_n = v_parents and v_n >= 2, format('every parent with a junior is told (%s of %s)', v_n, v_parents));
  perform tests.assert((select count(*) from public.notifications where title = 'Range closed Monday'
                        and recipient_id = 'a0000000-0000-0000-0000-000000000005') = 0, 'students were not in this audience');
  perform tests.assert((select recipients from public.announcements where title = 'Range closed Monday') = v_n, 'the count is kept');

  v_n := public.send_announcement('Phase four news', 'Only at this range.', 'coaches', null,
                                  'b0000000-0000-0000-0000-000000000004', false);
  perform tests.assert(v_n = (select count(*) from public.coaches c join public.profiles p on p.id = c.profile_id
                              join public.coach_locations cl on cl.coach_id = c.id
                              where c.is_active and p.status = 'active' and cl.location_id = 'b0000000-0000-0000-0000-000000000004'),
    'location filter: coaches at that location');
  perform tests.assert(not exists (select 1 from public.notifications where title = 'Phase four news'
                                   and tests.outbox(id) <> ''), 'in-app-only announcements are not emailed');
  perform tests.assert((select count(*) from public.announcements) = 2, 'staff see the announcement history');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000007');  -- Pat
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.notifications where title = 'Range closed Monday') = 1, 'Pat sees only their own copy');
  perform tests.assert((select count(*) from public.announcements) = 0, 'parents do not see the announcement log');
end $$;
select tests.expect_fail($$insert into public.announcements (title, body, audience) values ('x', 'y', 'everyone')$$, '42501',
  'the log is written only by the function');
rollback;

do $$ begin
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'announcements'
                               and actor_id = 'a0000000-0000-0000-0000-000000000002'), 'announcements are audited with who sent them');
end $$;

-- -----------------------------------------------------------------------------
-- 7. Reports overview
-- -----------------------------------------------------------------------------
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$select public.report_overview(current_date - 30, current_date)$$, '42501', 'coaches do not get academy reports');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.report_overview(current_date - 30, current_date)$$, '42501', 'students do not get reports');
rollback;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select tests.expect_fail($$select public.report_overview(current_date, current_date - 1)$$, 'REPORT_RANGE', 'end before start refused');
select tests.expect_fail($$select public.report_overview(current_date - 400, current_date)$$, 'REPORT_RANGE', 'more than a year refused');
do $$
declare
  v jsonb;
  v_from date := (now() at time zone 'Asia/Kuala_Lumpur')::date - 30;
  v_to date := (now() at time zone 'Asia/Kuala_Lumpur')::date + 30;
  v_total integer;
  v_done integer;
  v_received numeric;
begin
  v := public.report_overview(v_from, v_to);
  select count(*), count(*) filter (where status = 'completed') into v_total, v_done from public.bookings
  where starts_at >= v_from::timestamp at time zone 'Asia/Kuala_Lumpur'
    and starts_at < (v_to + 1)::timestamp at time zone 'Asia/Kuala_Lumpur';
  perform tests.assert((v -> 'lessons' ->> 'total')::integer = v_total and v_total > 0,
    format('lesson count matches the bookings (%s vs %s)', v -> 'lessons' ->> 'total', v_total));
  perform tests.assert((v -> 'lessons' ->> 'completed')::integer = v_done, 'completed lessons match');
  perform tests.assert((select coalesce(sum((w ->> 'completed')::integer), 0) from jsonb_array_elements(v -> 'weekly') w) = v_done,
    'weekly figures add up to the period');
  perform tests.assert((select coalesce(sum((c ->> 'completed')::integer), 0) from jsonb_array_elements(v -> 'by_coach') c) = v_done,
    'per-coach figures add up');
  select coalesce(sum(amount_myr), 0) into v_received from public.payments
  where status in ('verified', 'partially_refunded', 'refunded')
    and verified_at >= v_from::timestamp at time zone 'Asia/Kuala_Lumpur';
  perform tests.assert((v -> 'money' ->> 'received')::numeric = v_received and v_received > 0,
    format('money received matches verified payments (%s vs %s)', v -> 'money' ->> 'received', v_received));
  perform tests.assert((select coalesce(sum((w ->> 'received')::numeric), 0) from jsonb_array_elements(v -> 'weekly') w) = v_received,
    'weekly money adds up');
  v := public.report_overview(v_from, v_to, 'b0000000-0000-0000-0000-000000000004');
  perform tests.assert((v -> 'lessons' ->> 'total')::integer = (select count(*) from public.bookings
    where location_id = 'b0000000-0000-0000-0000-000000000004'
      and starts_at >= v_from::timestamp at time zone 'Asia/Kuala_Lumpur'
      and starts_at < (v_to + 1)::timestamp at time zone 'Asia/Kuala_Lumpur'), 'location filter applies');
end $$;
rollback;

-- Reports without finance access leave the money out.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
select public.set_role_permission('manager', 'finance.view', false);
select public.set_role_permission('manager', 'payments.view', false);
select public.set_role_permission('manager', 'reports.generate', true);
select tests.login('a0000000-0000-0000-0000-000000000002');
set local role authenticated;
do $$ begin
  perform tests.assert(public.report_overview(current_date - 7, current_date) -> 'money' = 'null'::jsonb, 'no finance access, no money figures');
  perform tests.assert(not (public.report_overview(current_date - 7, current_date) ->> 'finance')::boolean, 'and says so');
end $$;
rollback;

select 'phase 6 suite: OK' as result;
