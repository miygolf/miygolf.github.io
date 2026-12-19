-- =============================================================================
-- Packages priced from the coach. A package can be set to "price per coach":
-- its price is then the chosen coach's single-lesson price x its lessons, minus an
-- optional discount percent (0 = no discount). The student picks the coach when
-- buying; the price is fixed into the purchase. Other packages keep one fixed
-- price. The coach a package was bought for is kept on the purchase
-- (package_purchases.coach_id), and is the reference for the "pay the difference"
-- rule when the student books a different coach.
-- =============================================================================
alter table public.packages
  add column price_per_coach boolean not null default false,
  add column discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 90);
alter table public.package_purchases
  add column coach_id uuid references public.coaches (id) on delete set null;
create index package_purchases_coach_idx on public.package_purchases (coach_id);

create or replace function app_private.package_price_for(p_package_id uuid, p_coach_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k public.packages%rowtype;
  v_prog uuid;
  v_base numeric;
begin
  select * into k from public.packages where id = p_package_id;
  if k.id is null then
    return null;
  end if;
  if not k.price_per_coach or p_coach_id is null then
    return k.price_myr;
  end if;
  select pr.id into v_prog
  from public.programmes pr
  where pr.is_active and pr.max_participants = 1
    and (not exists (select 1 from public.package_programmes x where x.package_id = k.id)
         or pr.id in (select x.programme_id from public.package_programmes x where x.package_id = k.id))
  order by pr.sort_order, pr.name
  limit 1;
  v_base := app_private.lesson_price(p_coach_id, v_prog, null);
  if v_base is null then
    return k.price_myr;
  end if;
  return round(v_base * k.credits * (100 - k.discount_percent) / 100.0, 0);
end;
$$;

-- Price of every on-sale package for every active coach, in one call (for the buy page).
create or replace function public.package_prices()
returns table (package_id uuid, coach_id uuid, price_myr numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, c.id, app_private.package_price_for(k.id, c.id)
  from public.packages k cross join public.coaches c
  where k.is_active and k.price_per_coach and c.is_active and auth.uid() is not null;
$$;
revoke all on function public.package_prices() from public, anon;
grant execute on function public.package_prices() to authenticated;

drop function if exists app_private.create_purchase(uuid, uuid, numeric, boolean, text);
drop function if exists public.sell_package(uuid, uuid, numeric, boolean, text);
drop function if exists public.purchase_package(uuid, uuid, uuid);

create or replace function app_private.create_purchase(
  p_student_id uuid, p_package_id uuid, p_price numeric, p_staff boolean, p_note text, p_coach_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pkg public.packages%rowtype;
  v_student public.students%rowtype;
  v_id uuid;
  v_coach uuid := p_coach_id;
  v_price numeric;
begin
  select * into v_pkg from public.packages where id = p_package_id;
  if v_pkg.id is null or not v_pkg.is_active
     or (v_pkg.sale_ends_on is not null and v_pkg.sale_ends_on < (now() at time zone 'Asia/Kuala_Lumpur')::date) then
    raise exception 'This package is not on sale' using errcode = 'P0001', hint = 'PACKAGE_UNAVAILABLE';
  end if;
  select * into v_student from public.students where id = p_student_id;
  if v_student.id is null then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_student.status <> 'active' then
    raise exception 'This student is not active' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  if (v_pkg.audience = 'junior' and not v_student.is_junior) or (v_pkg.audience = 'adult' and v_student.is_junior) then
    raise exception 'This package is not for this student''s age group' using errcode = 'P0001', hint = 'STUDENT_AUDIENCE';
  end if;
  if not p_staff and exists (
      select 1 from public.package_purchases
      where student_id = p_student_id and package_id = p_package_id and status = 'pending_payment') then
    raise exception 'This package is already waiting for payment' using errcode = 'P0001', hint = 'PURCHASE_PENDING';
  end if;
  if v_coach is not null and not exists (select 1 from public.coaches c where c.id = v_coach and c.is_active) then
    raise exception 'That coach is not available' using errcode = 'P0001', hint = 'COACH_INACTIVE';
  end if;
  if v_pkg.price_per_coach and v_coach is null then
    raise exception 'Choose a coach for this package' using errcode = 'P0001', hint = 'COACH_REQUIRED';
  end if;
  if v_coach is null then
    select (array_agg(x.coach_id))[1] into v_coach from public.package_coaches x where x.package_id = p_package_id having count(*) = 1;
  end if;
  v_price := coalesce(p_price, app_private.package_price_for(p_package_id, v_coach));
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Note is too long' using errcode = '22001';
  end if;

  insert into public.package_purchases (student_id, package_id, package_name, price_myr, credits_total, coach_id, notes, created_by)
  values (p_student_id, p_package_id, v_pkg.name, v_price, v_pkg.credits, v_coach,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  if v_price = 0 then
    perform app_private.activate_purchase(v_id);
  end if;
  return v_id;
end;
$$;
create or replace function public.sell_package(
  p_student_id uuid, p_package_id uuid, p_price_myr numeric default null,
  p_activate boolean default false, p_note text default null, p_coach_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_list numeric;
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to sell packages' using errcode = '42501';
  end if;
  select app_private.package_price_for(id, p_coach_id) into v_list from public.packages where id = p_package_id;
  if p_price_myr is not null then
    if p_price_myr < 0 or p_price_myr >= 1000000 or round(p_price_myr, 2) <> p_price_myr then
      raise exception 'Price is not valid' using errcode = '22023';
    end if;
    if p_price_myr <> v_list and char_length(trim(coalesce(p_note, ''))) < 3 then
      raise exception 'Say why the price is different' using errcode = 'P0001', hint = 'REASON_REQUIRED';
    end if;
  end if;
  v_id := app_private.create_purchase(p_student_id, p_package_id, p_price_myr, true, p_note, p_coach_id);
  if p_activate then
    perform app_private.activate_purchase(v_id);
  end if;
  return v_id;
end;
$$;
create or replace function public.purchase_package(p_student_id uuid, p_package_id uuid, p_terms_version_id uuid default null, p_coach_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not coalesce(p_student_id = any (app_private.bookable_student_ids()), false) then
    raise exception 'You cannot buy packages for this student' using errcode = '42501';
  end if;
  if p_terms_version_id is distinct from app_private.current_terms_id() then
    perform app_private.record_terms(p_student_id, p_terms_version_id, 'package', null, null);  -- raises
  end if;
  v_id := app_private.create_purchase(p_student_id, p_package_id, null, false, null, p_coach_id);
  perform app_private.record_terms(p_student_id, p_terms_version_id, 'package', null, v_id);
  return v_id;
end;
$$;
create or replace function app_private.pick_package(
  p_student_id uuid, p_programme_id uuid, p_location_id uuid, p_starts_at timestamptz, p_ignore_booking uuid,
  p_coach_id uuid default null)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pp.id
  from public.package_purchases pp
  join public.package_balances pb on pb.package_purchase_id = pp.id
  where pp.student_id = p_student_id
    and pp.status = 'active'
    and (pp.expires_at is null or pp.expires_at > p_starts_at)
    and (not exists (select 1 from public.package_programmes x where x.package_id = pp.package_id)
         or exists (select 1 from public.package_programmes x where x.package_id = pp.package_id and x.programme_id = p_programme_id))
    and (not exists (select 1 from public.package_locations x where x.package_id = pp.package_id)
         or exists (select 1 from public.package_locations x where x.package_id = pp.package_id and x.location_id = p_location_id))
    and pb.credits_remaining - (
      select count(*) from public.bookings b
      where b.package_purchase_id = pp.id
        and b.status in ('requested', 'confirmed')
        and b.id is distinct from p_ignore_booking
        and not exists (select 1 from public.credit_ledger cl
                        where cl.booking_id = b.id and cl.entry_type = 'lesson_deduction')) > 0
  order by case when pp.coach_id = p_coach_id then 0 when pp.coach_id is not null then 2 when exists (select 1 from public.package_coaches x where x.package_id = pp.package_id and x.coach_id = p_coach_id) then 0
                when not exists (select 1 from public.package_coaches x where x.package_id = pp.package_id) then 1
                else 2 end,
           pp.expires_at nulls last, pp.created_at
  limit 1;
$$;
create or replace function app_private.place_booking(
  p_student_id uuid, p_coach_id uuid, p_location_id uuid, p_programme_id uuid,
  p_starts_at timestamptz, p_status public.booking_status, p_method public.booking_method,
  p_note text, p_staff boolean, p_minutes integer, p_rescheduled_from uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prog public.programmes%rowtype;
  v_student public.students%rowtype;
  v_ends timestamptz;
  v_problem text;
  v_session uuid;
  v_package uuid;
  v_price numeric(10, 2);
  v_id uuid;
  v_bought numeric;
  v_topup numeric := 0;
begin
  select * into v_prog from public.programmes where id = p_programme_id;
  select * into v_student from public.students where id = p_student_id;
  if v_student.id is null then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_student.status <> 'active' then
    raise exception 'This student is not active' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  if v_prog.id is null then
    raise exception 'Programme not found' using errcode = 'P0001', hint = 'PROGRAMME_NOT_OFFERED';
  end if;
  if (v_prog.audience = 'junior' and not v_student.is_junior)
     or (v_prog.audience = 'adult' and v_student.is_junior) then
    raise exception 'This programme is not for this student''s age group' using errcode = 'P0001', hint = 'STUDENT_AUDIENCE';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'Note is too long' using errcode = '22001';
  end if;

  v_ends := p_starts_at + make_interval(mins => coalesce(p_minutes, v_prog.default_duration_minutes));

  -- One booking at a time per coach: availability, overlap and capacity are
  -- read and written under this lock (the constraints remain the final guard).
  perform pg_advisory_xact_lock(hashtext('coach:' || p_coach_id::text));

  v_problem := app_private.slot_problem(p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, p_staff);
  if v_problem is not null then
    raise exception 'That time cannot be booked (%)', v_problem using errcode = 'P0001', hint = v_problem;
  end if;

  v_session := app_private.joinable_session(p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends);
  if v_session is null and exists (
      select 1 from public.lesson_sessions s
      where s.coach_id = p_coach_id and s.status <> 'cancelled'
        and s.during && tstzrange(p_starts_at, v_ends, '[)')) then
    raise exception 'That time was just taken' using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end if;
  if exists (
      select 1 from public.bookings b
      where b.student_id = p_student_id and b.status in ('requested', 'confirmed')
        and b.id is distinct from p_rescheduled_from
        and b.during && tstzrange(p_starts_at, v_ends, '[)')) then
    raise exception 'The student already has a lesson at that time' using errcode = 'P0001', hint = 'STUDENT_BUSY';
  end if;

  v_package := app_private.pick_package(p_student_id, p_programme_id, p_location_id, p_starts_at, null, p_coach_id);
  -- One single (pay-per-lesson) private lesson per student per month; more needs a package,
  -- or (if the academy allows) a coach's approval.
  if v_package is null and not p_staff
     and app_private.single_limit_hit(p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, p_rescheduled_from)
     and not (p_status = 'requested' and app_private.setting_bool('booking.single_over_limit_request', false)) then
    raise exception 'Only % single lesson(s) a month without a package', app_private.setting_int('booking.single_lessons_per_month', 1)
      using errcode = 'P0001', hint = 'SINGLE_LESSON_LIMIT';
  end if;

  if v_package is null then
    v_price := app_private.lesson_price(p_coach_id, p_programme_id, p_location_id);
  elsif v_prog.max_participants = 1 then
    -- The package was bought for one coach and the student chose another who
    -- charges more: the student pays the difference for this lesson.
    select app_private.lesson_price(coalesce(pu.coach_id, t.only_coach), p_programme_id, p_location_id) into v_bought
    from public.package_purchases pu
    left join (select x.package_id, (array_agg(x.coach_id))[1] as only_coach, count(*) as n
               from public.package_coaches x group by x.package_id) t on t.package_id = pu.package_id and t.n = 1
    where pu.id = v_package and coalesce(pu.coach_id, t.only_coach) is not null;
    if v_bought is not null then
      v_topup := greatest(0, coalesce(app_private.lesson_price(p_coach_id, p_programme_id, p_location_id), 0) - v_bought);
      if v_topup > 0 then
        v_price := v_topup;
      end if;
    end if;
  end if;

  if p_status = 'confirmed' and v_session is null then
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, created_by)
    values (p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, v_prog.max_participants, auth.uid())
    returning id into v_session;
  end if;

  insert into public.bookings (
    session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
    status, method, package_purchase_id, price_myr, coach_top_up_myr, student_note, requested_by,
    decided_by, decided_at, rescheduled_from_id)
  values (
    case when p_status = 'confirmed' then v_session end,
    p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends,
    p_status, p_method, v_package, v_price, v_topup, nullif(trim(coalesce(p_note, '')), ''), auth.uid(),
    case when p_status = 'confirmed' then auth.uid() end,
    case when p_status = 'confirmed' then now() end,
    p_rescheduled_from)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.sell_package(uuid, uuid, numeric, boolean, text, uuid) from public, anon;
grant execute on function public.sell_package(uuid, uuid, numeric, boolean, text, uuid) to authenticated;
revoke all on function public.purchase_package(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.purchase_package(uuid, uuid, uuid, uuid) to authenticated;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
