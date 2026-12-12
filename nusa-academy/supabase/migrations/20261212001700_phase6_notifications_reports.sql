-- =============================================================================
-- NUSA Golf Academy · Migration 0017 · Phase 6: notifications, delivery, reports
-- Email / WhatsApp preferences and the delivery queue (outbox) that a server
-- worker drains with the service role, daily jobs (lesson reminders, package
-- expiry warnings, expiring packages, clean-up), staff announcements and the
-- reports overview. Every write goes through a function that checks who may.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Delivery preferences on the profile (the person edits their own)
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists notify_email boolean not null default true,
  add column if not exists notify_whatsapp boolean not null default false;
grant update (notify_email, notify_whatsapp) on public.profiles to authenticated;

insert into public.system_settings (key, value, description, is_public) values
  ('notifications.email_enabled',    'true',  'Send notifications by email as well as in the app (needs SMTP settings on the server)', false),
  ('notifications.whatsapp_enabled', 'false', 'Send notifications by WhatsApp as well (needs WhatsApp Cloud API settings on the server)', true),
  ('notifications.reminder_hours',   '36',    'Lesson reminders go out for confirmed lessons starting within this many hours', false)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 2. Queue email / WhatsApp copies when a notification is created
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
  return new;
end;
$$;
drop trigger if exists notifications_queue_delivery on public.notifications;
create trigger notifications_queue_delivery after insert on public.notifications
  for each row execute function app_private.queue_delivery();

-- -----------------------------------------------------------------------------
-- 3. Worker functions: service role only (the server holds the key)
-- -----------------------------------------------------------------------------
-- Takes up to p_limit due messages and leases them for 10 minutes, so two
-- workers never send the same message and a crashed worker's rows come back.
create or replace function public.claim_outbox(p_limit integer default 20)
returns table (
  id uuid, channel public.delivery_channel, attempts integer, recipient_name text, email text,
  phone text, language text, title text, body text, link text, type public.notification_type,
  created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Recipient opted out, lost the address or was suspended since it was queued.
  update public.notification_outbox o
     set status = 'skipped', last_error = 'Recipient opted out or has no address'
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  where o.notification_id = n.id and o.status = 'pending'
    and (p.status <> 'active'
         or (o.channel = 'email' and (not p.notify_email or p.email is null))
         or (o.channel = 'whatsapp' and (not p.notify_whatsapp or p.phone is null))
         or o.channel = 'push');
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
  select l.id, l.channel, l.attempts::integer, p.full_name, p.email, p.phone, p.preferred_language,
         n.title, n.body, n.link, n.type, n.created_at
  from leased l
  join public.notifications n on n.id = l.notification_id
  join public.profiles p on p.id = n.recipient_id;
end;
$$;

-- p_result: 'sent', 'failed' (retried with back-off, failed for good after 5
-- tries) or 'skipped' (cannot be sent, e.g. the channel is not set up).
create or replace function public.finish_outbox(p_id uuid, p_result text, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_result not in ('sent', 'failed', 'skipped') then
    raise exception 'Unknown result %', p_result using errcode = '22023';
  end if;
  update public.notification_outbox o set
    status = (case
      when p_result = 'sent' then 'sent'
      when p_result = 'skipped' then 'skipped'
      when o.attempts >= 5 then 'failed'
      else 'pending' end)::public.delivery_status,
    sent_at = case when p_result = 'sent' then now() end,
    last_error = case when p_result = 'sent' then null else left(coalesce(p_error, 'Unknown error'), 500) end,
    next_attempt_at = case when p_result = 'failed'
      then now() + make_interval(mins => 5 * (2 ^ greatest(o.attempts - 1, 0))::integer)
      else o.next_attempt_at end
  where o.id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Daily jobs: lesson reminders, package expiry warnings, expiry, clean-up
-- -----------------------------------------------------------------------------
-- Remembers which reminders went out (users may delete their notifications,
-- so the notification itself cannot be the record). Not reachable from the API.
create table if not exists app_private.reminders_sent (
  kind    text not null,
  ref_id  uuid not null,
  sent_at timestamptz not null default now(),
  primary key (kind, ref_id)
);
alter table app_private.reminders_sent enable row level security;
revoke all on app_private.reminders_sent from public, anon, authenticated;

create or replace function app_private.daily_jobs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text := coalesce((select s.value #>> '{}' from public.system_settings s where s.key = 'academy.timezone'), 'Asia/Kuala_Lumpur');
  v_hours integer := least(greatest(app_private.setting_int('notifications.reminder_hours', 36), 1), 168);
  v_days integer := least(greatest(app_private.setting_int('packages.expiry_warning_days', 14), 0), 90);
  v_expired integer;
  v_lessons integer := 0;
  v_packages integer := 0;
  v_cleaned integer := 0;
  v_n integer;
  r record;
begin
  v_expired := app_private.expire_purchases(null);

  for r in
    select b.id, b.student_id, c.display_name as coach, l.name as location
    from public.bookings b
    join public.coaches c on c.id = b.coach_id
    join public.locations l on l.id = b.location_id
    where b.status = 'confirmed' and b.starts_at > now() and b.starts_at <= now() + make_interval(hours => v_hours)
      and not exists (select 1 from app_private.reminders_sent x where x.kind = 'lesson' and x.ref_id = b.id)
    order by b.starts_at
  loop
    insert into app_private.reminders_sent (kind, ref_id) values ('lesson', r.id);
    perform app_private.notify_family(r.student_id, 'lesson_reminder',
      'Lesson reminder: ' || app_private.booking_label(r.id),
      'With ' || r.coach || ' at ' || r.location || '. Need to change it? Open your bookings to reschedule or cancel.',
      'bookings', jsonb_build_object('booking_id', r.id));
    v_lessons := v_lessons + 1;
  end loop;

  if v_days > 0 then
    for r in
      select pp.id, pp.student_id, pp.package_name, pp.expires_at, app_private.purchase_balance(pp.id) as left_credits
      from public.package_purchases pp
      where pp.status = 'active' and pp.expires_at > now() and pp.expires_at <= now() + make_interval(days => v_days)
        and not exists (select 1 from app_private.reminders_sent x where x.kind = 'package_expiring' and x.ref_id = pp.id)
    loop
      insert into app_private.reminders_sent (kind, ref_id) values ('package_expiring', r.id);
      if r.left_credits > 0 then
        perform app_private.notify_family(r.student_id, 'package_expiring',
          r.package_name || ' expires on ' || to_char(r.expires_at at time zone v_tz, 'FMDD Mon YYYY'),
          r.left_credits || ' credit' || case when r.left_credits = 1 then '' else 's' end
            || ' left. Book your lessons before the package expires.',
          'packages', jsonb_build_object('package_purchase_id', r.id));
        v_packages := v_packages + 1;
      end if;
    end loop;
  end if;

  delete from public.notifications where read_at is not null and read_at < now() - interval '180 days';
  get diagnostics v_n = row_count;
  v_cleaned := v_n;
  delete from public.notification_outbox where status in ('sent', 'skipped') and updated_at < now() - interval '60 days';
  delete from app_private.reminders_sent where sent_at < now() - interval '400 days';

  return jsonb_build_object('expired_packages', v_expired, 'lesson_reminders', v_lessons,
                            'expiry_warnings', v_packages, 'old_notifications_removed', v_cleaned);
end;
$$;

-- The scheduled job (server, service role).
create or replace function public.run_daily_jobs()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select app_private.daily_jobs();
$$;

-- Staff can run the same jobs now from the Messages page.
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
  return app_private.daily_jobs();
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Delivery status for staff
-- -----------------------------------------------------------------------------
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

create or replace function public.retry_outbox(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.notification_outbox
     set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, created_at = now()
   where id = p_id and status in ('failed', 'skipped');
  if not found then
    raise exception 'Only failed or skipped messages can be retried' using errcode = 'P0001', hint = 'RETRY_STATE';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Announcements from the academy
-- -----------------------------------------------------------------------------
create table if not exists public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 160),
  body          text not null check (char_length(body) between 1 and 1000),
  link          text check (link is null or link ~ '^/'),
  audience      text not null check (audience in ('everyone', 'students', 'parents', 'coaches', 'staff')),
  location_id   uuid references public.locations (id) on delete set null,
  send_external boolean not null default true,
  recipients    integer not null default 0,
  sent_by       uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists announcements_created_idx on public.announcements (created_at desc);
alter table public.announcements enable row level security;
revoke insert, update, delete on public.announcements from authenticated;
grant select on public.announcements to authenticated;
drop policy if exists announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated
  using ((select app_private.has_permission('notifications.send')));
create trigger announcements_audit after insert or update or delete on public.announcements
  for each row execute function app_private.audit_row();

create or replace function public.send_announcement(
  p_title text, p_body text, p_audience text, p_link text default null,
  p_location_id uuid default null, p_send_external boolean default true)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(btrim(p_title), '');
  v_body text := nullif(btrim(p_body), '');
  v_link text := nullif(btrim(p_link), '');
  v_id uuid;
  v_n integer;
begin
  if not app_private.has_permission('notifications.send') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_title is null or char_length(v_title) > 160 then
    raise exception 'A title is needed' using errcode = 'P0001', hint = 'TITLE_REQUIRED';
  end if;
  if v_body is null or char_length(v_body) > 1000 then
    raise exception 'A message is needed' using errcode = 'P0001', hint = 'MESSAGE_REQUIRED';
  end if;
  if p_audience is null or p_audience not in ('everyone', 'students', 'parents', 'coaches', 'staff') then
    raise exception 'Unknown audience' using errcode = 'P0001', hint = 'AUDIENCE_INVALID';
  end if;
  if v_link is not null and v_link !~ '^/[A-Za-z0-9/_?=&.%-]*$' then
    raise exception 'Links must be a page in the app, starting with /' using errcode = 'P0001', hint = 'LINK_INVALID';
  end if;
  if p_location_id is not null and not exists (select 1 from public.locations where id = p_location_id) then
    raise exception 'Unknown location' using errcode = 'P0001', hint = 'LOCATION_INVALID';
  end if;

  insert into public.announcements (title, body, link, audience, location_id, send_external, sent_by)
  values (v_title, v_body, v_link, p_audience, p_location_id, coalesce(p_send_external, true), auth.uid())
  returning id into v_id;

  insert into public.notifications (recipient_id, type, title, body, link, data)
  select r.pid, 'system', v_title, v_body, v_link,
         jsonb_build_object('announcement_id', v_id, 'in_app_only', not coalesce(p_send_external, true))
  from (
    select s.profile_id as pid from public.students s
    where p_audience in ('everyone', 'students') and s.profile_id is not null and s.status <> 'archived'
      and (p_location_id is null or s.home_location_id = p_location_id)
    union
    select pa.profile_id from public.parents pa
    where p_audience in ('everyone', 'parents')
      and exists (select 1 from public.parent_students ps join public.students s on s.id = ps.student_id
                  where ps.parent_id = pa.id and s.status <> 'archived'
                    and (p_location_id is null or s.home_location_id = p_location_id))
    union
    select c.profile_id from public.coaches c
    where p_audience in ('everyone', 'coaches') and c.is_active
      and (p_location_id is null or exists (select 1 from public.coach_locations cl
                                            where cl.coach_id = c.id and cl.location_id = p_location_id))
    union
    select ur.user_id from public.user_roles ur join public.roles ro on ro.id = ur.role_id
    where p_audience in ('everyone', 'staff') and ro.key in ('super_admin', 'manager')
  ) r
  join public.profiles p on p.id = r.pid and p.status = 'active';
  get diagnostics v_n = row_count;

  update public.announcements set recipients = v_n where id = v_id;
  return v_n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Reports overview (figures for one period; money only with finance access)
-- -----------------------------------------------------------------------------
create or replace function public.report_overview(p_from date, p_to date, p_location_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text := coalesce((select s.value #>> '{}' from public.system_settings s where s.key = 'academy.timezone'), 'Asia/Kuala_Lumpur');
  v_start timestamptz;
  v_end timestamptz;
  v_fin boolean := coalesce(app_private.has_permission('finance.view') or app_private.has_permission('payments.view'), false);
  v_out jsonb;
begin
  if not app_private.has_permission('reports.generate') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to one year' using errcode = 'P0001', hint = 'REPORT_RANGE';
  end if;
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;

  with bk as (
    select b.* from public.bookings b
    where b.starts_at >= v_start and b.starts_at < v_end
      and (p_location_id is null or b.location_id = p_location_id)
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'location_id', p_location_id, 'finance', v_fin,
    'lessons', (select jsonb_build_object(
        'total', count(*),
        'requested', count(*) filter (where status = 'requested'),
        'confirmed', count(*) filter (where status = 'confirmed'),
        'completed', count(*) filter (where status = 'completed'),
        'no_show', count(*) filter (where status = 'no_show'),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'late_cancelled', count(*) filter (where status = 'cancelled' and is_late_cancellation),
        'rejected', count(*) filter (where status = 'rejected'),
        'students', count(distinct student_id) filter (where status = 'completed'))
      from bk),
    'attendance', (select jsonb_build_object(
        'present', count(*) filter (where a.status = 'present'),
        'late', count(*) filter (where a.status = 'late'),
        'absent', count(*) filter (where a.status = 'absent'),
        'excused', count(*) filter (where a.status = 'excused'))
      from bk join public.booking_attendance a on a.booking_id = bk.id),
    'by_coach', coalesce((select jsonb_agg(t order by t.completed desc, t.name) from (
        select c.display_name as name,
               count(*) filter (where bk.status = 'completed') as completed,
               count(*) filter (where bk.status = 'no_show') as no_show,
               count(*) filter (where bk.status = 'cancelled') as cancelled,
               count(distinct bk.student_id) filter (where bk.status = 'completed') as students
        from bk join public.coaches c on c.id = bk.coach_id group by c.id, c.display_name) t), '[]'::jsonb),
    'by_programme', coalesce((select jsonb_agg(t order by t.completed desc, t.name) from (
        select p.name, count(*) filter (where bk.status = 'completed') as completed,
               count(*) filter (where bk.status in ('requested', 'confirmed', 'completed', 'no_show')) as booked
        from bk join public.programmes p on p.id = bk.programme_id group by p.id, p.name) t), '[]'::jsonb),
    'by_location', coalesce((select jsonb_agg(t order by t.completed desc, t.name) from (
        select l.name, count(*) filter (where bk.status = 'completed') as completed,
               count(distinct bk.student_id) filter (where bk.status = 'completed') as students
        from bk join public.locations l on l.id = bk.location_id group by l.id, l.name) t), '[]'::jsonb),
    'weekly', coalesce((select jsonb_agg(t order by t.week) from (
        select w::date as week,
               (select count(*) from bk where bk.status = 'completed'
                  and (bk.starts_at at time zone v_tz)::date >= w::date
                  and (bk.starts_at at time zone v_tz)::date < w::date + 7) as completed,
               case when v_fin then (select coalesce(sum(pay.amount_myr), 0) from public.payments pay
                  where pay.status in ('verified', 'partially_refunded', 'refunded')
                    and pay.verified_at >= greatest(w::timestamp at time zone v_tz, v_start)
                    and pay.verified_at < least((w::date + 7)::timestamp at time zone v_tz, v_end)) end as received
        from generate_series(date_trunc('week', p_from::timestamp), p_to::timestamp, interval '1 week') w) t), '[]'::jsonb),
    'students', (select jsonb_build_object(
        'active', count(*) filter (where s.status = 'active'),
        'juniors', count(*) filter (where s.status = 'active' and s.is_junior),
        'new', count(*) filter (where s.created_at >= v_start and s.created_at < v_end),
        'stages', jsonb_build_object(
          'nurture', count(*) filter (where s.status = 'active' and s.nusa_stage = 'nurture'),
          'understand', count(*) filter (where s.status = 'active' and s.nusa_stage = 'understand'),
          'strengthen', count(*) filter (where s.status = 'active' and s.nusa_stage = 'strengthen'),
          'achieve', count(*) filter (where s.status = 'active' and s.nusa_stage = 'achieve')))
      from public.students s where p_location_id is null or s.home_location_id = p_location_id),
    'packages', jsonb_build_object(
        'sold', (select count(*) from public.package_purchases pp
                 where pp.created_at >= v_start and pp.created_at < v_end
                   and pp.status not in ('pending_payment', 'cancelled')),
        'credits_sold', (select coalesce(sum(pp.credits_total), 0) from public.package_purchases pp
                 where pp.created_at >= v_start and pp.created_at < v_end
                   and pp.status not in ('pending_payment', 'cancelled')),
        'credits_used', (select coalesce(-sum(cl.credits), 0) from public.credit_ledger cl
                 where cl.entry_type = 'lesson_deduction' and cl.created_at >= v_start and cl.created_at < v_end),
        'credits_expired', (select coalesce(-sum(cl.credits), 0) from public.credit_ledger cl
                 where cl.entry_type = 'expiry' and cl.created_at >= v_start and cl.created_at < v_end),
        'expiring_30d', (select count(*) from public.package_purchases pp
                 where pp.status = 'active' and pp.expires_at > now() and pp.expires_at <= now() + interval '30 days')),
    'money', case when v_fin then jsonb_build_object(
        'received', (select coalesce(sum(pay.amount_myr), 0) from public.payments pay
                     where pay.status in ('verified', 'partially_refunded', 'refunded')
                       and pay.verified_at >= v_start and pay.verified_at < v_end),
        'payments', (select count(*) from public.payments pay
                     where pay.status in ('verified', 'partially_refunded', 'refunded')
                       and pay.verified_at >= v_start and pay.verified_at < v_end),
        'refunded', (select coalesce(sum(r.amount_myr), 0) from public.refunds r
                     where r.status = 'processed' and r.processed_at >= v_start and r.processed_at < v_end),
        'awaiting_count', (select count(*) from public.payments pay where pay.status = 'submitted'),
        'awaiting_amount', (select coalesce(sum(pay.amount_myr), 0) from public.payments pay where pay.status = 'submitted'),
        'coach_pay', (select coalesce(sum(e.amount_myr), 0) from public.coach_earnings e
                      join public.lesson_sessions ls on ls.id = e.session_id
                      where e.status <> 'void' and ls.starts_at >= v_start and ls.starts_at < v_end
                        and (p_location_id is null or ls.location_id = p_location_id)),
        'by_method', coalesce((select jsonb_agg(t order by t.amount desc) from (
            select m.name, coalesce(sum(pay.amount_myr), 0) as amount, count(*) as payments
            from public.payments pay join public.payment_methods m on m.id = pay.method_id
            where pay.status in ('verified', 'partially_refunded', 'refunded')
              and pay.verified_at >= v_start and pay.verified_at < v_end
            group by m.id, m.name) t), '[]'::jsonb))
      end)
  into v_out;
  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Grants
-- -----------------------------------------------------------------------------
revoke all on function app_private.queue_delivery() from public, anon, authenticated;
revoke all on function app_private.daily_jobs() from public, anon, authenticated;
grant execute on function app_private.daily_jobs() to service_role;

revoke all on function public.claim_outbox(integer) from public, anon, authenticated;
revoke all on function public.finish_outbox(uuid, text, text) from public, anon, authenticated;
revoke all on function public.run_daily_jobs() from public, anon, authenticated;
grant execute on function public.claim_outbox(integer) to service_role;
grant execute on function public.finish_outbox(uuid, text, text) to service_role;
grant execute on function public.run_daily_jobs() to service_role;

revoke all on function public.staff_run_daily_jobs() from public, anon;
revoke all on function public.outbox_overview() from public, anon;
revoke all on function public.retry_outbox(uuid) from public, anon;
revoke all on function public.send_announcement(text, text, text, text, uuid, boolean) from public, anon;
revoke all on function public.report_overview(date, date, uuid) from public, anon;
grant execute on function public.staff_run_daily_jobs() to authenticated;
grant execute on function public.outbox_overview() to authenticated;
grant execute on function public.retry_outbox(uuid) to authenticated;
grant execute on function public.send_announcement(text, text, text, text, uuid, boolean) to authenticated;
grant execute on function public.report_overview(date, date, uuid) to authenticated;
