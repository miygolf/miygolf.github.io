-- =============================================================================
-- One codebase, several academies (brands).
-- The same app and database run Nusa Golf and Riise Golf Academy, each with
-- its own Supabase project. Brand-specific wording lives in system_settings:
--   academy.journey          e.g. "RIISE Journey" (default "NUSA Journey")
--   journey.first_stage      the stage a new student starts on (default nurture)
--   payments.receipt_prefix  e.g. "RIISE" → RIISE-2026-1001 (default NUSA)
-- Nothing changes for an existing academy that does not set them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RIISE stages: Refine · Inspire · Improve · Strengthen · Excel.
--    Placed so that both journeys keep their order (set_student_stage compares
--    stages): nurture < understand < refine < inspire < improve < strengthen
--    < achieve < excel. Strengthen is shared.
-- -----------------------------------------------------------------------------
alter type public.nusa_stage add value if not exists 'refine' before 'strengthen';
alter type public.nusa_stage add value if not exists 'inspire' before 'strengthen';
alter type public.nusa_stage add value if not exists 'improve' before 'strengthen';
alter type public.nusa_stage add value if not exists 'excel' after 'achieve';

-- -----------------------------------------------------------------------------
-- 2. Text setting helper
-- -----------------------------------------------------------------------------
create or replace function app_private.setting_text(p_key text, p_default text)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(nullif(btrim((select s.value #>> '{}' from public.system_settings s
                   where s.key = p_key and jsonb_typeof(s.value) = 'string')), ''), p_default);
$$;
revoke all on function app_private.setting_text(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. A new student starts on the academy's first stage.
-- -----------------------------------------------------------------------------
create or replace function app_private.first_stage()
returns public.nusa_stage
language sql stable security definer set search_path = ''
as $$
  select app_private.setting_text('journey.first_stage', 'nurture')::public.nusa_stage;
$$;
revoke all on function app_private.first_stage() from public, anon;
grant execute on function app_private.first_stage() to authenticated, service_role;
alter table public.students alter column nusa_stage set default app_private.first_stage();

-- -----------------------------------------------------------------------------
-- 4. Receipt numbers use the academy's prefix.
-- -----------------------------------------------------------------------------
create or replace function app_private.verify_payment_row(p_payment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments%rowtype;
  v_receipt text;
begin
  select * into p from public.payments where id = p_payment_id for update;
  v_receipt := app_private.setting_text('payments.receipt_prefix', 'NUSA') || '-' || to_char(now() at time zone 'Asia/Kuala_Lumpur', 'YYYY') || '-' || nextval('public.receipt_number_seq');
  update public.payments
     set status = 'verified', verified_by = auth.uid(), verified_at = now(), receipt_number = v_receipt,
         paid_at = coalesce(paid_at, now())
   where id = p.id;
  if p.package_purchase_id is not null and app_private.purchase_due(p.package_purchase_id, false) <= 0 then
    perform app_private.activate_purchase(p.package_purchase_id);
  end if;
  perform app_private.notify_family(p.student_id, 'payment_verified', 'Payment received',
    'RM ' || to_char(p.amount_myr, 'FM999G999G990D00') || ' · receipt ' || v_receipt, 'packages',
    jsonb_build_object('payment_id', p.id));
  return v_receipt;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Stage-change message names the academy's journey.
-- -----------------------------------------------------------------------------
create or replace function public.set_student_stage(p_student_id uuid, p_stage public.nusa_stage)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.nusa_stage;
begin
  if not app_private.can_coach_student(p_student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  select nusa_stage into v_old from public.students where id = p_student_id for update;
  if not found then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_old = p_stage then return; end if;
  update public.students set nusa_stage = p_stage, stage_changed_at = now() where id = p_student_id;
  if p_stage > v_old then
    perform app_private.notify_family(p_student_id, 'coaching_feedback',
      'New stage: ' || initcap(p_stage::text),
      'Your coach moved you to the ' || initcap(p_stage::text) || ' stage of the ' || app_private.setting_text('academy.journey', 'NUSA Journey') || '.',
      'progress', jsonb_build_object('student_id', p_student_id, 'stage', p_stage));
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Reports: count students on every stage that is in use.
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
        'stages', coalesce((select jsonb_object_agg(x.stage, x.n) from (
          select s2.nusa_stage::text as stage, count(*) as n from public.students s2
           where s2.status = 'active' and (p_location_id is null or s2.home_location_id = p_location_id)
           group by s2.nusa_stage) x), '{}'::jsonb))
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

