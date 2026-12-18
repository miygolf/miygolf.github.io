-- =============================================================================
-- Pay at booking. A single lesson with no package credit is confirmed, then the
-- student is taken straight to pay (receipt upload). If nothing has been paid or
-- submitted within booking.pay_within_minutes (default 120; 0 = off) of the
-- lesson being confirmed, the time is released again. Staff-created bookings and
-- lessons that already have a payment are never released.
-- =============================================================================
insert into public.system_settings (key, value, description, is_public) values
  ('booking.pay_within_minutes', '120', 'Minutes a student has to pay (or send the receipt for) a single lesson before the time is released (0 = no limit)', true)
on conflict (key) do nothing;

create or replace function app_private.release_unpaid_bookings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes integer := app_private.setting_int('booking.pay_within_minutes', 120);
  r record;
  v_count integer := 0;
begin
  if v_minutes <= 0 then
    return 0;
  end if;
  for r in
    select b.id, b.student_id, b.coach_id
    from public.bookings b
    where b.status = 'confirmed'
      and b.method <> 'staff_created'
      and b.package_purchase_id is null
      and coalesce(b.price_myr, 0) > 0
      and b.late_fee_percent is null
      and b.starts_at > now()
      and greatest(b.created_at, coalesce(b.decided_at, b.created_at)) < now() - make_interval(mins => v_minutes)
      and not exists (select 1 from public.payments p
                      where p.booking_id = b.id and p.status in ('submitted', 'verified', 'partially_refunded', 'refunded'))
    for update of b skip locked
  loop
    perform app_private.cancel_booking_row(r.id, 'Not paid in time', false);
    perform app_private.notify_student_side(r.student_id, 'booking_cancelled', 'Lesson time released',
      app_private.booking_label(r.id) || ' was not paid in time, so the time was released. Book again and pay to keep it.', r.id);
    perform app_private.notify_coach(r.coach_id, 'booking_cancelled', 'Lesson released (not paid)', app_private.booking_label(r.id), r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function public.release_unpaid_bookings()
returns integer
language sql
security definer
set search_path = ''
as $$
  select app_private.release_unpaid_bookings();
$$;
revoke all on function public.release_unpaid_bookings() from public, anon;
grant execute on function public.release_unpaid_bookings() to authenticated, service_role;

create or replace function public.book_lesson(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_note text default null, p_terms_version_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auto boolean;
  v_pay boolean;
  v_id uuid;
  v_label text;
begin
  if not (coalesce(p_student_id = any (app_private.bookable_student_ids()), false) or app_private.has_permission('bookings.manage')) then
    raise exception 'You cannot book lessons for this student' using errcode = '42501';
  end if;
  if coalesce(p_student_id = any (app_private.bookable_student_ids()), false) and p_terms_version_id is distinct from app_private.current_terms_id() then
    perform app_private.record_terms(p_student_id, p_terms_version_id, 'booking', null, null);  -- raises
  end if;
  perform app_private.release_unpaid_bookings();
  v_auto := public.booking_mode(p_coach_id, p_location_id, p_programme_id) = 'automatic';
  -- Over the monthly single-lesson limit: a request for the coach to approve (when the academy allows it).
  if v_auto and app_private.setting_bool('booking.single_over_limit_request', false)
     and app_private.single_limit_hit(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, null) then
    v_auto := false;
  end if;
  v_id := app_private.place_booking(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at,
    case when v_auto then 'confirmed' else 'requested' end::public.booking_status,
    case when v_auto then 'automatic' else 'manual_request' end::public.booking_method,
    p_note, false, null, null);
  perform app_private.record_terms(p_student_id, p_terms_version_id, 'booking', v_id, null);
  v_pay := v_auto and exists (select 1 from public.bookings b where b.id = v_id and b.package_purchase_id is null and coalesce(b.price_myr, 0) > 0)
           and app_private.setting_int('booking.pay_within_minutes', 120) > 0;
  v_label := app_private.booking_label(v_id);
  if v_auto then
    perform app_private.notify_coach(p_coach_id, 'booking_confirmed', 'New lesson booked', v_label, v_id);
    perform app_private.notify_student_side(p_student_id, 'booking_confirmed', 'Lesson confirmed', v_label, v_id);
  else
    perform app_private.notify_coach(p_coach_id, 'booking_requested', 'New booking request', v_label, v_id);
  end if;
  return jsonb_build_object('booking_id', v_id, 'status', case when v_auto then 'confirmed' else 'requested' end, 'pay_now', v_pay);
end;
$$;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
