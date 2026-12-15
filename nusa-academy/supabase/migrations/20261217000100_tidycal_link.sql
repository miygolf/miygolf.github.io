-- =============================================================================
-- TidyCal link: lessons booked on a coach's TidyCal page come off the client's
-- lesson pack here, with no counting by hand.
--   * A coach pastes a TidyCal API key once in My account and ticks which of
--     their TidyCal booking pages are pack lessons (pages with "package" in
--     the name are ticked at first). Other pages, and team pages they only
--     host (another academy's), are never read into this app.
--   * The server reads the coach's TidyCal bookings every few minutes while the
--     app is in use, and once a day. Each pack booking is matched to a student
--     by the booker's email: the student's own login email, or the email of a
--     parent who has exactly one active student.
--   * A matched booking becomes a confirmed lesson here. Like any booking, it
--     holds one lesson of the student's pack straight away (shown as booked),
--     and the lesson is used once it has ended: the register is marked
--     Present automatically an hour after the end if the coach has not marked it (the coach can
--     still change it to Absent or Excused, which follows the academy's
--     no-show rules).
--   * Cancelled on TidyCal → cancelled here. Inside the academy's cancellation
--     window it is a late cancellation (the academy's late-cancel rule
--     decides whether a lesson is used). A booking moved on TidyCal is moved
--     here (old one cancelled without charge, new one booked).
--   * Bookings with no matching student, or a student with no lessons left,
--     are listed for the coach to sort out; nothing is guessed.
--   * Lessons are only read from the moment the link is made, so lessons
--     already counted by hand are not counted again.
--   * The API key is a secret: kept where the app cannot read it, used only by
--     the server. The coach only ever sees the TidyCal account name.
--   * No emails: the student and coach already have the lesson from TidyCal,
--     so this app sends them no second calendar invitation for it.
-- =============================================================================

create table app_private.tidycal_links (
  coach_id         uuid primary key references public.coaches (id) on delete cascade,
  api_key          text not null check (char_length(api_key) between 20 and 4000 and api_key !~ '\s'),
  account_name     text,
  account_email    text,
  booking_type_ids bigint[],                  -- null until the first read (then the "package" pages)
  location_id      uuid references public.locations (id) on delete set null,
  programme_id     uuid references public.programmes (id) on delete set null,
  auto_complete    boolean not null default true,
  added_at         timestamptz not null default now(),
  checked_at       timestamptz,               -- last read started
  synced_at        timestamptz,               -- last read that worked
  last_error       text
);
alter table app_private.tidycal_links enable row level security;
revoke all on app_private.tidycal_links from public, anon, authenticated;
comment on table app_private.tidycal_links is
  'TidyCal API key per coach (a secret) and which TidyCal pages are pack lessons. Read only through functions.';

-- Booking pages offered on the coach's TidyCal (their own pages only), as last read.
create table app_private.tidycal_booking_types (
  coach_id         uuid not null references app_private.tidycal_links (coach_id) on delete cascade,
  id               bigint not null,
  title            text not null,
  duration_minutes integer,
  is_disabled      boolean not null default false,
  primary key (coach_id, id)
);
alter table app_private.tidycal_booking_types enable row level security;
revoke all on app_private.tidycal_booking_types from public, anon, authenticated;

-- One row per TidyCal booking on a pack page, and what became of it here.
create table app_private.tidycal_bookings (
  tidycal_id      bigint primary key,
  coach_id        uuid not null references public.coaches (id) on delete cascade,
  booking_type_id bigint not null,
  contact_email   text not null,
  contact_name    text,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  cancelled_at    timestamptz,
  booking_id      uuid references public.bookings (id) on delete set null,
  outcome         text not null check (outcome in ('linked', 'no_student', 'several_students', 'failed', 'cancelled_before')),
  note            text,
  first_seen_at   timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index tidycal_bookings_coach_idx on app_private.tidycal_bookings (coach_id, starts_at desc);
create index tidycal_bookings_booking_idx on app_private.tidycal_bookings (booking_id);
alter table app_private.tidycal_bookings enable row level security;
revoke all on app_private.tidycal_bookings from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Acting as the coach inside a server job, so the normal booking, register
-- and cancellation rules (and their records) apply exactly as if the coach
-- had done it. Transaction-local.
-- -----------------------------------------------------------------------------
create or replace function app_private.act_as_coach(p_coach_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
begin
  select c.profile_id into v_profile from public.coaches c where c.id = p_coach_id and c.is_active;
  if v_profile is null then
    raise exception 'This coach is not active' using errcode = 'P0001', hint = 'NOT_A_COACH';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_profile, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_profile::text, true);
  return v_profile;
end;
$$;
revoke all on function app_private.act_as_coach(uuid) from public, anon, authenticated;

-- Student for a booker's email: their own login, or a parent with one active student.
create or replace function app_private.tidycal_student(p_email text, out student_id uuid, out matches integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ids uuid[];
begin
  select array_agg(distinct s.id) into v_ids
  from public.students s
  join public.profiles p on p.id = s.profile_id
  where lower(p.email) = v_email and s.status = 'active';
  if coalesce(cardinality(v_ids), 0) = 0 then
    select array_agg(distinct s.id) into v_ids
    from public.profiles p
    join public.parents pa on pa.profile_id = p.id
    join public.parent_students ps on ps.parent_id = pa.id
    join public.students s on s.id = ps.student_id
    where lower(p.email) = v_email and s.status = 'active';
  end if;
  matches := coalesce(cardinality(v_ids), 0);
  student_id := case when matches = 1 then v_ids[1] end;
end;
$$;
revoke all on function app_private.tidycal_student(text) from public, anon, authenticated;

-- Books one TidyCal lesson here (as the coach). Skips the open-hours and
-- busy-calendar checks on purpose: the time was already agreed on TidyCal,
-- and the coach's own calendar shows that same lesson as busy.
create or replace function app_private.tidycal_book(
  p_coach_id uuid, p_location_id uuid, p_programme_id uuid, p_student_id uuid,
  p_starts_at timestamptz, p_ends_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prog public.programmes%rowtype;
  v_session uuid;
  v_package uuid;
  v_price numeric(10, 2);
  v_id uuid;
begin
  select * into v_prog from public.programmes where id = p_programme_id;
  if not exists (select 1 from public.coach_locations cl where cl.coach_id = p_coach_id and cl.location_id = p_location_id) then
    raise exception 'Coach does not work at this location' using errcode = 'P0001', hint = 'COACH_NOT_AT_LOCATION';
  end if;
  if exists (select 1 from public.bookings b
             where b.student_id = p_student_id and b.status in ('requested', 'confirmed')
               and b.during && tstzrange(p_starts_at, p_ends_at, '[)')) then
    raise exception 'The student already has a lesson at that time' using errcode = 'P0001', hint = 'STUDENT_BUSY';
  end if;

  v_package := app_private.pick_package(p_student_id, p_programme_id, p_location_id, p_starts_at, null);
  if v_package is null then
    select coalesce(pl.price_myr, v_prog.base_price_myr) into v_price
    from public.programmes p
    left join public.programme_locations pl on pl.programme_id = p.id and pl.location_id = p_location_id
    where p.id = p_programme_id;
  end if;

  insert into public.lesson_sessions (coach_id, location_id, programme_id, starts_at, ends_at, capacity, notes, created_by)
  values (p_coach_id, p_location_id, p_programme_id, p_starts_at, p_ends_at, 1, 'Booked on TidyCal', auth.uid())
  returning id into v_session;

  insert into public.bookings (
    session_id, student_id, coach_id, location_id, programme_id, starts_at, ends_at,
    status, method, package_purchase_id, price_myr, student_note, requested_by, decided_by, decided_at)
  values (
    v_session, p_student_id, p_coach_id, p_location_id, p_programme_id, p_starts_at, p_ends_at,
    'confirmed', 'staff_created', v_package, v_price, 'Booked on TidyCal', auth.uid(), auth.uid(), now())
  returning id into v_id;

  -- They already have it from TidyCal: no second invitation from here.
  delete from app_private.student_invite_queue where booking_id = v_id;
  delete from app_private.calendar_invite_queue where session_id = v_session;
  return v_id;
end;
$$;
revoke all on function app_private.tidycal_book(uuid, uuid, uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The coach's own settings
-- -----------------------------------------------------------------------------

-- Saves (or replaces) the API key. Reading TidyCal is done by the server next.
create or replace function public.set_tidycal_link(p_api_key text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_coach uuid := app_private.own_coach_id();
  v_key text := btrim(coalesce(p_api_key, ''));
  v_loc uuid;
begin
  if char_length(v_key) < 20 or char_length(v_key) > 4000 or v_key ~ '\s' then
    raise exception 'Paste the whole TidyCal API key (a long code with no spaces)' using errcode = '22023', hint = 'TIDYCAL_KEY';
  end if;
  if exists (select 1 from app_private.tidycal_links l where l.coach_id = v_coach) then
    update app_private.tidycal_links
       set api_key = v_key, checked_at = null, last_error = null
     where coach_id = v_coach;
    return;
  end if;
  -- A coach who teaches at one place: lessons go there.
  select min(cl.location_id::text)::uuid into v_loc
  from public.coach_locations cl join public.locations l on l.id = cl.location_id
  where cl.coach_id = v_coach and l.is_active
  having count(*) = 1;
  insert into app_private.tidycal_links (coach_id, api_key, location_id, programme_id)
  values (v_coach, v_key, v_loc,
          (select p.id from public.programmes p
            where p.is_active and p.max_participants = 1 and p.audience <> 'junior'
            order by p.sort_order, p.created_at limit 1));
end;
$$;

create or replace function public.delete_tidycal_link()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from app_private.tidycal_links where coach_id = app_private.own_coach_id();
$$;

-- Which pages are pack lessons, and where / as what the lessons are booked here.
create or replace function public.set_tidycal_options(
  p_booking_type_ids bigint[], p_location_id uuid, p_programme_id uuid, p_auto_complete boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_coach uuid := app_private.own_coach_id();
begin
  if not exists (select 1 from app_private.tidycal_links where coach_id = v_coach) then
    raise exception 'Connect TidyCal first' using errcode = 'P0001', hint = 'TIDYCAL_NOT_LINKED';
  end if;
  if p_location_id is not null and not exists (
      select 1 from public.coach_locations cl join public.locations l on l.id = cl.location_id
      where cl.coach_id = v_coach and cl.location_id = p_location_id and l.is_active) then
    raise exception 'Choose a location where you teach' using errcode = 'P0001', hint = 'COACH_NOT_AT_LOCATION';
  end if;
  if p_programme_id is not null and not exists (select 1 from public.programmes p where p.id = p_programme_id and p.is_active) then
    raise exception 'Choose an active programme' using errcode = 'P0001', hint = 'PROGRAMME_NOT_OFFERED';
  end if;
  update app_private.tidycal_links
     set booking_type_ids = coalesce((select array_agg(distinct x) from unnest(coalesce(p_booking_type_ids, '{}')) x
                                       where exists (select 1 from app_private.tidycal_booking_types t
                                                      where t.coach_id = v_coach and t.id = x)), '{}'),
         location_id = p_location_id,
         programme_id = p_programme_id,
         auto_complete = coalesce(p_auto_complete, true),
         checked_at = null
   where coach_id = v_coach;
end;
$$;

-- What the coach may see: the account name (never the key), the pages, and
-- counts of what was brought in.
create or replace function public.tidycal_link_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'account_name', l.account_name,
    'account_email', l.account_email,
    'added_at', l.added_at,
    'checked_at', l.checked_at,
    'synced_at', l.synced_at,
    'last_error', l.last_error,
    'location_id', l.location_id,
    'programme_id', l.programme_id,
    'auto_complete', l.auto_complete,
    'booking_types', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'duration_minutes', t.duration_minutes,
                                          'disabled', t.is_disabled, 'counted', t.id = any (coalesce(l.booking_type_ids, '{}')))
                       order by t.is_disabled, t.title)
      from app_private.tidycal_booking_types t where t.coach_id = l.coach_id), '[]'::jsonb),
    'linked', (select count(*) from app_private.tidycal_bookings b where b.coach_id = l.coach_id and b.outcome = 'linked'),
    'needs_you', (select count(*) from app_private.tidycal_bookings b
                   where b.coach_id = l.coach_id and b.cancelled_at is null and b.ends_at > now() - interval '30 days'
                     and (b.outcome in ('no_student', 'several_students', 'failed')
                          or (b.outcome = 'linked' and exists (
                                select 1 from public.bookings x where x.id = b.booking_id
                                 and x.package_purchase_id is null and x.status in ('confirmed', 'completed', 'no_show')))))
  )
  from app_private.tidycal_links l
  where l.coach_id = app_private.own_coach_id();
$$;

-- Recent TidyCal pack bookings and what happened to each (newest first).
create or replace function public.my_tidycal_bookings(p_limit integer default 30)
returns table (tidycal_id bigint, starts_at timestamptz, contact_name text, contact_email text, cancelled boolean,
               outcome text, note text, booking_id uuid, booking_status public.booking_status, student_name text,
               package_name text, lessons_left integer, lessons_total integer)
language sql
stable
security definer
set search_path = ''
as $$
  select t.tidycal_id, t.starts_at, t.contact_name, t.contact_email, t.cancelled_at is not null,
         case when t.outcome = 'linked' and b.package_purchase_id is null and b.status in ('confirmed', 'completed', 'no_show')
              then 'no_package' else t.outcome end,
         t.note, b.id, b.status,
         nullif(btrim(s.first_name || ' ' || s.last_name), ''),
         pb.package_name, pb.credits_remaining::integer, pb.credits_total
  from app_private.tidycal_bookings t
  left join public.bookings b on b.id = t.booking_id
  left join public.students s on s.id = b.student_id
  left join public.package_balances pb on pb.package_purchase_id = b.package_purchase_id
  where t.coach_id = app_private.own_coach_id()
  order by t.starts_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 200);
$$;

-- -----------------------------------------------------------------------------
-- Server only: which links to read now, and bringing in what was read.
-- -----------------------------------------------------------------------------
create or replace function public.tidycal_links_due(p_max_age_minutes integer, p_coach_ids uuid[] default null)
returns table (coach_id uuid, api_key text, since timestamptz)
language sql
volatile
security definer
set search_path = ''
as $$
  update app_private.tidycal_links l
     set checked_at = now()
   where (p_coach_ids is null or l.coach_id = any (p_coach_ids))
     and (l.checked_at is null or l.checked_at <= now() - make_interval(mins => greatest(p_max_age_minutes, 0)))
     and exists (select 1 from public.coaches c where c.id = l.coach_id and c.is_active)
  returning l.coach_id, l.api_key, l.added_at;
$$;

-- Stores the account and its booking pages, or the error. p_api_key must still
-- be the coach's key, so a key changed meanwhile is not mixed up.
create or replace function public.tidycal_store_account(
  p_coach_id uuid, p_api_key text, p_account jsonb, p_booking_types jsonb, p_error text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from app_private.tidycal_links l where l.coach_id = p_coach_id and l.api_key = p_api_key for update;
  if not found then
    return false;
  end if;
  if p_error is not null then
    update app_private.tidycal_links set last_error = left(p_error, 300) where coach_id = p_coach_id;
    return false;
  end if;
  update app_private.tidycal_links
     set account_name = left(p_account->>'name', 120), account_email = left(p_account->>'email', 200)
   where coach_id = p_coach_id;
  delete from app_private.tidycal_booking_types where coach_id = p_coach_id;
  insert into app_private.tidycal_booking_types (coach_id, id, title, duration_minutes, is_disabled)
  select p_coach_id, (x->>'id')::bigint, left(coalesce(x->>'title', 'Booking page'), 200),
         nullif(x->>'duration_minutes', '')::integer, coalesce(x->>'disabled_at', '') <> ''
  from jsonb_array_elements(coalesce(p_booking_types, '[]')) x
  where x->>'id' ~ '^[0-9]{1,18}$'
  on conflict do nothing;
  -- First read: pages named "package" are pack lessons.
  update app_private.tidycal_links l
     set booking_type_ids = coalesce((select array_agg(t.id) from app_private.tidycal_booking_types t
                                       where t.coach_id = p_coach_id and t.title ~* 'pack(age)?'), '{}')
   where l.coach_id = p_coach_id and l.booking_type_ids is null;
  return true;
end;
$$;

-- Brings in one batch of TidyCal bookings for a coach and finishes lessons
-- that have ended. p_items: TidyCal booking objects (id, booking_type_id,
-- starts_at, ends_at, cancelled_at, contact.email, contact_name).
-- Every booking is handled on its own: one that fails is noted and the rest go on.
create or replace function public.tidycal_apply(p_coach_id uuid, p_api_key text, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l app_private.tidycal_links%rowtype;
  x jsonb;
  t app_private.tidycal_bookings%rowtype;
  b public.bookings%rowtype;
  v_id bigint;
  v_type bigint;
  v_email text;
  v_name text;
  v_starts timestamptz;
  v_ends timestamptz;
  v_cancelled timestamptz;
  v_student uuid;
  v_matches integer;
  v_booking uuid;
  v_outcome text;
  v_note text;
  v_late boolean;
  v_new integer := 0;
  v_cancel integer := 0;
  v_moved integer := 0;
  v_done integer := 0;
  v_attention integer := 0;
  r record;
begin
  select * into l from app_private.tidycal_links where coach_id = p_coach_id and api_key = p_api_key for update;
  if l.coach_id is null then
    return jsonb_build_object('skipped', true);
  end if;
  if jsonb_typeof(coalesce(p_items, '[]')) <> 'array' or jsonb_array_length(coalesce(p_items, '[]')) > 2000 then
    raise exception 'Too many bookings at once' using errcode = '22023';
  end if;
  perform app_private.act_as_coach(p_coach_id);

  for x in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if coalesce(x->>'id', '') !~ '^[0-9]{1,18}$' or coalesce(x->>'booking_type_id', '') !~ '^[0-9]{1,18}$' then
      continue;
    end if;
    v_id := (x->>'id')::bigint;
    v_type := (x->>'booking_type_id')::bigint;
    if not (v_type = any (coalesce(l.booking_type_ids, '{}'))) then
      continue;
    end if;
    begin
      v_starts := (x->>'starts_at')::timestamptz;
      v_ends := (x->>'ends_at')::timestamptz;
      v_cancelled := nullif(x->>'cancelled_at', '')::timestamptz;
    exception when others then
      continue;
    end;
    if v_ends <= v_starts or v_ends - v_starts > interval '8 hours' or v_starts < l.added_at then
      continue;  -- lessons before the link was made were counted by hand
    end if;
    v_email := left(lower(btrim(coalesce(x#>>'{contact,email}', ''))), 200);
    v_name := left(nullif(btrim(coalesce(x->>'contact_name', x#>>'{contact,name}', '')), ''), 120);

    select * into t from app_private.tidycal_bookings where tidycal_id = v_id for update;

    begin
      if t.tidycal_id is not null and t.coach_id <> p_coach_id then
        continue;
      end if;
      b := null;
      if t.booking_id is not null then
        select * into b from public.bookings where id = t.booking_id for update;
      end if;

      -- Already brought in: follow cancellations and moves.
      if b.id is not null then
        if v_cancelled is not null then
          if b.status = 'confirmed' then
            v_late := v_cancelled > b.starts_at - make_interval(hours => app_private.setting_int('booking.cancel_window_hours', 24));
            perform app_private.cancel_booking_row(b.id, 'Cancelled on TidyCal', v_late);
            v_cancel := v_cancel + 1;
          end if;
          update app_private.tidycal_bookings set cancelled_at = v_cancelled, updated_at = now() where tidycal_id = v_id;
        elsif b.status = 'confirmed' and (b.starts_at <> v_starts or b.ends_at <> v_ends) then
          perform app_private.cancel_booking_row(b.id, 'Moved on TidyCal', false);
          v_booking := app_private.tidycal_book(p_coach_id, l.location_id, l.programme_id, b.student_id, v_starts, v_ends);
          update app_private.tidycal_bookings
             set booking_id = v_booking, starts_at = v_starts, ends_at = v_ends, note = null, updated_at = now()
           where tidycal_id = v_id;
          v_moved := v_moved + 1;
        end if;
        continue;
      end if;

      -- New (or not brought in before): find the student and book it.
      if t.tidycal_id is not null and t.outcome in ('linked', 'cancelled_before')
         and v_cancelled is not distinct from t.cancelled_at then
        continue;  -- the lesson was removed here by hand; leave it
      end if;
      v_booking := null;
      v_note := null;
      if v_cancelled is not null then
        v_outcome := 'cancelled_before';
      elsif l.location_id is null or l.programme_id is null then
        v_outcome := 'failed';
        v_note := 'Choose the location and programme for TidyCal lessons in My account.';
      else
        select s.student_id, s.matches into v_student, v_matches from app_private.tidycal_student(v_email) s;
        if v_matches = 0 then
          v_outcome := 'no_student';
        elsif v_matches > 1 then
          v_outcome := 'several_students';
        else
          begin
            v_booking := app_private.tidycal_book(p_coach_id, l.location_id, l.programme_id, v_student, v_starts, v_ends);
            v_outcome := 'linked';
            v_new := v_new + 1;
          exception when others then
            v_outcome := 'failed';
            v_note := left(sqlerrm, 200);
          end;
        end if;
      end if;
      if v_outcome <> 'linked' and v_outcome <> 'cancelled_before' then
        v_attention := v_attention + 1;
      end if;
      insert into app_private.tidycal_bookings as tb (
        tidycal_id, coach_id, booking_type_id, contact_email, contact_name, starts_at, ends_at, cancelled_at,
        booking_id, outcome, note)
      values (v_id, p_coach_id, v_type, v_email, v_name, v_starts, v_ends, v_cancelled, v_booking, v_outcome, v_note)
      on conflict (tidycal_id) do update
        set contact_email = excluded.contact_email, contact_name = excluded.contact_name,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, cancelled_at = excluded.cancelled_at,
            booking_id = excluded.booking_id, outcome = excluded.outcome, note = excluded.note, updated_at = now();
    exception when others then
      v_attention := v_attention + 1;
      insert into app_private.tidycal_bookings as tb (
        tidycal_id, coach_id, booking_type_id, contact_email, contact_name, starts_at, ends_at, cancelled_at, outcome, note)
      values (v_id, p_coach_id, v_type, v_email, v_name, v_starts, v_ends, v_cancelled, 'failed', left(sqlerrm, 200))
      on conflict (tidycal_id) do update set note = excluded.note, updated_at = now();
    end;
  end loop;

  -- Lessons that have ended and nobody marked: Present, which uses the lesson.
  if l.auto_complete then
    for r in
      select b2.id from app_private.tidycal_bookings tb
      join public.bookings b2 on b2.id = tb.booking_id
      where tb.coach_id = p_coach_id and b2.status = 'confirmed' and b2.ends_at <= now() - interval '1 hour'
        and not exists (select 1 from public.booking_attendance a where a.booking_id = b2.id)
      order by b2.starts_at
      limit 200
    loop
      begin
        perform public.mark_attendance(r.id, 'present', 'Marked automatically after a TidyCal lesson');
        v_done := v_done + 1;
      exception when others then
        update app_private.tidycal_bookings set note = left('Could not mark the register: ' || sqlerrm, 200), updated_at = now()
         where booking_id = r.id;
      end;
    end loop;
  end if;

  update app_private.tidycal_links set synced_at = now(), last_error = null where coach_id = p_coach_id;
  return jsonb_build_object('booked', v_new, 'cancelled', v_cancel, 'moved', v_moved, 'used', v_done, 'needs_you', v_attention);
end;
$$;

revoke all on function public.set_tidycal_link(text) from public, anon;
revoke all on function public.delete_tidycal_link() from public, anon;
revoke all on function public.set_tidycal_options(bigint[], uuid, uuid, boolean) from public, anon;
revoke all on function public.tidycal_link_status() from public, anon;
revoke all on function public.my_tidycal_bookings(integer) from public, anon;
revoke all on function public.tidycal_links_due(integer, uuid[]) from public, anon, authenticated;
revoke all on function public.tidycal_store_account(uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.tidycal_apply(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.set_tidycal_link(text) to authenticated;
grant execute on function public.delete_tidycal_link() to authenticated;
grant execute on function public.set_tidycal_options(bigint[], uuid, uuid, boolean) to authenticated;
grant execute on function public.tidycal_link_status() to authenticated;
grant execute on function public.my_tidycal_bookings(integer) to authenticated;
grant execute on function public.tidycal_links_due(integer, uuid[]) to service_role;
grant execute on function public.tidycal_store_account(uuid, text, jsonb, jsonb, text) to service_role;
grant execute on function public.tidycal_apply(uuid, text, jsonb) to service_role;
