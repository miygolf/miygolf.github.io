-- =============================================================================
-- Single-lesson price per coach. A coach may have their own price for a
-- programme; without one the location price applies, then the programme's base
-- price (unchanged behaviour). Used when a pay-per-lesson booking is placed or
-- billed. Packages are limited to coaches in the previous migration.
-- =============================================================================
create table public.coach_prices (
  coach_id     uuid not null references public.coaches (id) on delete cascade,
  programme_id uuid not null references public.programmes (id) on delete cascade,
  price_myr    numeric(10, 2) not null check (price_myr >= 0),
  updated_at   timestamptz not null default now(),
  primary key (coach_id, programme_id)
);
create index coach_prices_programme_idx on public.coach_prices (programme_id);
alter table public.coach_prices enable row level security;
create policy coach_prices_select on public.coach_prices for select to authenticated using (true);
create policy coach_prices_write on public.coach_prices for all to authenticated
  using ((select app_private.has_permission('coaches.manage')))
  with check ((select app_private.has_permission('coaches.manage')));
grant select, insert, update, delete on public.coach_prices to authenticated;

create or replace function app_private.lesson_price(p_coach_id uuid, p_programme_id uuid, p_location_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select cp.price_myr from public.coach_prices cp where cp.coach_id = p_coach_id and cp.programme_id = p_programme_id),
    (select pl.price_myr from public.programme_locations pl where pl.programme_id = p_programme_id and pl.location_id = p_location_id),
    (select p.base_price_myr from public.programmes p where p.id = p_programme_id));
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
  if v_package is null then
    v_price := app_private.lesson_price(p_coach_id, p_programme_id, p_location_id);
  end if;

  if p_status = 'confirmed' and v_session is null then
    insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, created_by)
    values (p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends, v_prog.max_participants, auth.uid())
    returning id into v_session;
  end if;

  insert into public.bookings (
    session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
    status, method, package_purchase_id, price_myr, student_note, requested_by,
    decided_by, decided_at, rescheduled_from_id)
  values (
    case when p_status = 'confirmed' then v_session end,
    p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, v_ends,
    p_status, p_method, v_package, v_price, nullif(trim(coalesce(p_note, '')), ''), auth.uid(),
    case when p_status = 'confirmed' then auth.uid() end,
    case when p_status = 'confirmed' then now() end,
    p_rescheduled_from)
  returning id into v_id;
  return v_id;
end;
$$;
create or replace function app_private.charge_booking(p_booking_id uuid, p_reason text, p_bill boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_pkg uuid;
  pp public.package_purchases%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id;
  if b.package_purchase_id is not null then
    select * into pp from public.package_purchases where id = b.package_purchase_id for update;
    if app_private.purchase_balance(pp.id) > 0
       and (pp.status = 'active' or (pp.status in ('expired', 'exhausted') and b.starts_at < pp.expires_at)) then
      v_pkg := pp.id;
    end if;
  end if;
  if v_pkg is null then
    v_pkg := app_private.pick_package(b.student_id, b.programme_id, b.location_id, b.starts_at, b.id, b.coach_id);
  end if;
  if v_pkg is null then
    if p_bill and b.price_myr is null then
      update public.bookings
         set package_purchase_id = null,
             price_myr = coalesce(app_private.lesson_price(b.coach_id, b.programme_id, b.location_id), 0)
       where id = b.id;
    end if;
    return null;
  end if;
  if v_pkg is distinct from b.package_purchase_id then
    update public.bookings set package_purchase_id = v_pkg, price_myr = null where id = b.id;
  end if;
  insert into public.credit_ledger (package_purchase_id, booking_id, entry_type, credits, reason, performed_by)
  values (v_pkg, b.id, 'lesson_deduction', -1, p_reason, auth.uid());
  return v_pkg;
end;
$$;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
