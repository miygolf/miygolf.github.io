-- =============================================================================
-- Calendar invitations for students and parents.
--   * Every confirmed lesson is emailed as an iCalendar invitation to the
--     student (own login) and to each linked parent; Gmail puts it in Google
--     Calendar by itself. A moved lesson is cancelled at the old time and
--     invited at the new one; a cancelled lesson is removed.
--   * On for everyone with an email; anyone can turn it off for themselves in
--     My account (and on again, which sends their coming lessons).
--   * The queue fills from triggers on bookings and lessons, so every path
--     counts (student, parent, coach, staff, daily jobs). Only the server
--     worker (service role) reads and clears it.
--   * What was last sent to each person is kept, so nothing is sent twice and
--     updates carry a rising SEQUENCE.
-- =============================================================================

create table public.calendar_invite_optouts (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.calendar_invite_optouts enable row level security;
revoke all on public.calendar_invite_optouts from public, anon, authenticated;
comment on table public.calendar_invite_optouts is
  'People who turned off lesson invitations by email. Reached through functions only.';

create table app_private.student_invite_queue (
  booking_id  uuid primary key references public.bookings (id) on delete cascade,
  changes     integer not null default 1,
  attempts    integer not null default 0,
  not_before  timestamptz not null default now(),
  last_error  text
);
alter table app_private.student_invite_queue enable row level security;
revoke all on app_private.student_invite_queue from public, anon, authenticated;

create table app_private.student_invites_sent (
  booking_id  uuid not null references public.bookings (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  email       text not null,
  sequence    integer not null,
  state       text not null check (state in ('active', 'cancelled')),
  fingerprint text,
  sent_at     timestamptz not null default now(),
  primary key (booking_id, profile_id)
);
create index student_invites_sent_profile_idx on app_private.student_invites_sent (profile_id);
alter table app_private.student_invites_sent enable row level security;
revoke all on app_private.student_invites_sent from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Queue a booking when a calendar should show it, or already shows it.
-- -----------------------------------------------------------------------------
create or replace function app_private.queue_student_invite(p_booking_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.student_invite_queue as q (booking_id)
  select b.id from public.bookings b
  where b.id = p_booking_id
    and ((b.status in ('confirmed', 'completed', 'no_show') and b.ends_at > now())
         or exists (select 1 from app_private.student_invites_sent x where x.booking_id = b.id and x.state = 'active'))
  on conflict (booking_id) do update
    set changes = q.changes + 1, attempts = 0, not_before = now(), last_error = null;
$$;

create or replace function app_private.student_invite_booking_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.queue_student_invite(new.id);
  return null;
end;
$$;

create or replace function app_private.student_invite_session_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.queue_student_invite(b.id) from public.bookings b where b.session_id = new.id;
  return null;
end;
$$;

create trigger bookings_student_invite
  after insert or update of status, starts_at, ends_at, session_id, student_id, coach_id, location_id, programme_id
  on public.bookings
  for each row execute function app_private.student_invite_booking_trg();

create trigger lesson_sessions_student_invite
  after update of status, starts_at, ends_at, coach_id, location_id, programme_id
  on public.lesson_sessions
  for each row execute function app_private.student_invite_session_trg();

-- -----------------------------------------------------------------------------
-- Anyone signed in: turn their own invitations off or on, and see the setting.
-- Turning on again sends their lessons in the next 30 days.
-- -----------------------------------------------------------------------------
create or replace function public.set_my_calendar_invites(p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if coalesce(p_on, false) then
    delete from public.calendar_invite_optouts where profile_id = v_me;
    perform app_private.queue_student_invite(b.id)
    from public.bookings b
    where b.status = 'confirmed' and b.starts_at > now() and b.starts_at < now() + interval '30 days'
      and b.student_id in (select s.id from public.students s where s.profile_id = v_me
                           union
                           select ps.student_id from public.parent_students ps
                           join public.parents pa on pa.id = ps.parent_id where pa.profile_id = v_me);
  else
    insert into public.calendar_invite_optouts (profile_id) values (v_me) on conflict (profile_id) do nothing;
  end if;
end;
$$;

create or replace function public.my_calendar_invites_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and not exists (select 1 from public.calendar_invite_optouts o where o.profile_id = auth.uid());
$$;

-- -----------------------------------------------------------------------------
-- Server worker
-- -----------------------------------------------------------------------------
-- Leases up to p_limit queued bookings (10 minutes). Per booking: what the
-- calendars should now show, who should have it (recipients; "off" = turned
-- invitations off: sent nothing, not even a cancellation), and what each
-- person was last sent (sent).
create or replace function public.claim_student_invites(p_limit integer default 25)
returns table (
  booking_id uuid, changes integer, attempts integer, active boolean,
  starts_at timestamptz, ends_at timestamptz, programme text, location text, address text, timezone text,
  coach_name text, student_name text, recipients jsonb, sent jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Give up after five failures, and on lessons long past.
  delete from app_private.student_invite_queue q
  where q.attempts >= 5
     or exists (select 1 from public.bookings b where b.id = q.booking_id and b.ends_at < now() - interval '1 day');

  return query
  with picked as (
    select q.booking_id from app_private.student_invite_queue q
    where q.not_before <= now()
    order by q.not_before
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    for update skip locked
  ), leased as (
    update app_private.student_invite_queue q
       set attempts = q.attempts + 1, not_before = now() + interval '10 minutes'
    from picked where q.booking_id = picked.booking_id
    returning q.booking_id, q.changes, q.attempts
  )
  select l.booking_id, l.changes, l.attempts,
         (b.status in ('confirmed', 'completed', 'no_show') and coalesce(s.status::text, 'scheduled') <> 'cancelled'),
         b.starts_at, b.ends_at, pr.name, lo.name,
         nullif(concat_ws(', ', lo.address_line1, lo.city), ''), lo.timezone,
         co.display_name, st.first_name,
         coalesce((
           select jsonb_agg(jsonb_build_object('profile_id', r.pid, 'email', lower(r.email), 'name', r.full_name, 'role', r.role,
                                               'off', exists (select 1 from public.calendar_invite_optouts o where o.profile_id = r.pid)))
           from (
             select p.id as pid, p.email, p.full_name, 'student' as role
             from public.profiles p where p.id = st.profile_id
             union
             select p.id, p.email, p.full_name, 'parent'
             from public.parent_students ps
             join public.parents pa on pa.id = ps.parent_id
             join public.profiles p on p.id = pa.profile_id
             where ps.student_id = st.id and p.id is distinct from st.profile_id
           ) r
           join public.profiles p2 on p2.id = r.pid
           where p2.status = 'active' and r.email is not null
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('profile_id', x.profile_id, 'email', x.email, 'sequence', x.sequence,
                                               'state', x.state, 'fingerprint', x.fingerprint))
           from app_private.student_invites_sent x where x.booking_id = b.id
         ), '[]'::jsonb)
  from leased l
  join public.bookings b on b.id = l.booking_id
  join public.students st on st.id = b.student_id
  join public.coaches co on co.id = b.coach_id
  join public.programmes pr on pr.id = b.programme_id
  join public.locations lo on lo.id = b.location_id
  left join public.lesson_sessions s on s.id = b.session_id;
end;
$$;

-- p_records: [{profile_id, email, sequence, state, fingerprint}, …] for what
-- went out. Clears the queue entry unless the booking changed again meanwhile.
-- p_changes < 0 only records (after a partial failure; the entry is retried).
create or replace function public.finish_student_invite(p_booking_id uuid, p_changes integer, p_records jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into app_private.student_invites_sent as x (booking_id, profile_id, email, sequence, state, fingerprint, sent_at)
  select p_booking_id, (r->>'profile_id')::uuid, r->>'email', (r->>'sequence')::integer, r->>'state', r->>'fingerprint', now()
  from jsonb_array_elements(coalesce(p_records, '[]'::jsonb)) r
  on conflict (booking_id, profile_id) do update
    set email = excluded.email, sequence = excluded.sequence, state = excluded.state,
        fingerprint = excluded.fingerprint, sent_at = now();
  if p_changes >= 0 then
    delete from app_private.student_invite_queue where booking_id = p_booking_id and changes = p_changes;
    update app_private.student_invite_queue set not_before = now() where booking_id = p_booking_id;
  end if;
end;
$$;

create or replace function public.fail_student_invite(p_booking_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update app_private.student_invite_queue set last_error = left(p_error, 300) where booking_id = p_booking_id;
$$;

revoke all on function app_private.queue_student_invite(uuid) from public, anon, authenticated;
revoke all on function app_private.student_invite_booking_trg() from public, anon, authenticated;
revoke all on function app_private.student_invite_session_trg() from public, anon, authenticated;
revoke all on function public.set_my_calendar_invites(boolean) from public, anon;
revoke all on function public.my_calendar_invites_enabled() from public, anon;
revoke all on function public.claim_student_invites(integer) from public, anon, authenticated;
revoke all on function public.finish_student_invite(uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.fail_student_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.set_my_calendar_invites(boolean) to authenticated;
grant execute on function public.my_calendar_invites_enabled() to authenticated;
grant execute on function public.claim_student_invites(integer) to service_role;
grant execute on function public.finish_student_invite(uuid, integer, jsonb) to service_role;
grant execute on function public.fail_student_invite(uuid, text) to service_role;
