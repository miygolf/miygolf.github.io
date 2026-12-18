-- =============================================================================
-- Packages per coach: coaches do not all charge the same. A package may be
-- limited to some coaches (no rows = every coach). A student's lesson takes a
-- credit only from a package that covers the booked coach. For different prices
-- make one package per coach (or group of coaches) and tick the coach(es).
-- =============================================================================
create table public.package_coaches (
  package_id uuid not null references public.packages (id) on delete cascade,
  coach_id   uuid not null references public.coaches (id) on delete cascade,
  primary key (package_id, coach_id)
);
create index package_coaches_coach_idx on public.package_coaches (coach_id);
alter table public.package_coaches enable row level security;
create policy package_coaches_select on public.package_coaches for select to authenticated using (true);
create policy package_coaches_write on public.package_coaches for all to authenticated
  using ((select app_private.has_permission('packages.manage')))
  with check ((select app_private.has_permission('packages.manage')));
grant select, insert, update, delete on public.package_coaches to authenticated;

drop function if exists app_private.pick_package(uuid, uuid, uuid, timestamptz, uuid);
drop function if exists public.set_package_scope(uuid, uuid[], uuid[]);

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
    and (not exists (select 1 from public.package_coaches x where x.package_id = pp.package_id)
         or exists (select 1 from public.package_coaches x where x.package_id = pp.package_id and x.coach_id = p_coach_id))
    and pb.credits_remaining - (
      select count(*) from public.bookings b
      where b.package_purchase_id = pp.id
        and b.status in ('requested', 'confirmed')
        and b.id is distinct from p_ignore_booking
        and not exists (select 1 from public.credit_ledger cl
                        where cl.booking_id = b.id and cl.entry_type = 'lesson_deduction')) > 0
  order by pp.expires_at nulls last, pp.created_at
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
    select coalesce(pl.price_myr, v_prog.base_price_myr) into v_price
    from public.programme_locations pl where pl.programme_id = p_programme_id and pl.location_id = p_location_id;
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
             price_myr = (select coalesce(pl.price_myr, p.base_price_myr, 0)
                          from public.programmes p
                          left join public.programme_locations pl on pl.programme_id = p.id and pl.location_id = b.location_id
                          where p.id = b.programme_id)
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
create or replace function public.set_package_scope(p_package_id uuid, p_programme_ids uuid[], p_location_ids uuid[], p_coach_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('packages.manage') then
    raise exception 'You do not have permission to manage packages' using errcode = '42501';
  end if;
  if not exists (select 1 from public.packages where id = p_package_id) then
    raise exception 'Package not found' using errcode = 'P0001', hint = 'PACKAGE_UNAVAILABLE';
  end if;
  delete from public.package_programmes where package_id = p_package_id;
  delete from public.package_locations where package_id = p_package_id;
  -- null = leave the coach list as it is; empty = every coach
  if p_coach_ids is not null then
    delete from public.package_coaches where package_id = p_package_id;
    insert into public.package_coaches (package_id, coach_id)
    select p_package_id, x from unnest(p_coach_ids) x
    where exists (select 1 from public.coaches c where c.id = x)
    on conflict do nothing;
  end if;
  insert into public.package_programmes (package_id, programme_id)
  select p_package_id, x from unnest(coalesce(p_programme_ids, '{}')) x
  where exists (select 1 from public.programmes p where p.id = x)
  on conflict do nothing;
  insert into public.package_locations (package_id, location_id)
  select p_package_id, x from unnest(coalesce(p_location_ids, '{}')) x
  where exists (select 1 from public.locations l where l.id = x)
  on conflict do nothing;
end;
$$;
revoke all on function public.set_package_scope(uuid, uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.set_package_scope(uuid, uuid[], uuid[], uuid[]) to authenticated;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
