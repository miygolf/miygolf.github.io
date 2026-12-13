-- =============================================================================
-- Coach calendar invitations by email: near-instant lessons in Google Calendar.
--   * A coach turns this on in My account. From then on every change to one of
--     their lessons (booked, moved, a golfer added, cancelled) queues the
--     lesson; the server sends an iCalendar invitation (REQUEST) or a
--     cancellation (CANCEL) to the coach's login email, and Gmail adds, moves
--     or removes the event in Google Calendar by itself.
--   * The queue fills from triggers, so every path that changes a lesson
--     counts (student, coach, staff, daily jobs). The server worker reads and
--     clears it with the service key only; the app cannot touch it.
--   * What was last sent per lesson is kept, so nothing is sent twice and
--     updates carry a rising SEQUENCE (calendars keep only the latest).
-- =============================================================================

create table public.coach_calendar_invites (
  coach_id   uuid primary key references public.coaches (id) on delete cascade,
  enabled_at timestamptz not null default now()
);
alter table public.coach_calendar_invites enable row level security;
revoke all on public.coach_calendar_invites from public, anon, authenticated;
comment on table public.coach_calendar_invites is
  'Coaches who get calendar invitations by email for their lessons. Reached through functions only.';

-- Lessons waiting to be (re)sent. `changes` counts edits, so an edit made
-- while the worker is sending is not lost.
create table app_private.calendar_invite_queue (
  session_id    uuid primary key references public.lesson_sessions (id) on delete cascade,
  changes       integer not null default 1,
  attempts      integer not null default 0,
  not_before    timestamptz not null default now(),
  last_error    text
);
alter table app_private.calendar_invite_queue enable row level security;
revoke all on app_private.calendar_invite_queue from public, anon, authenticated;

-- What each coach's calendar was last told about a lesson.
create table app_private.calendar_invites_sent (
  session_id  uuid primary key references public.lesson_sessions (id) on delete cascade,
  coach_id    uuid not null references public.coaches (id) on delete cascade,
  email       text not null,
  sequence    integer not null,
  state       text not null check (state in ('active', 'cancelled')),
  fingerprint text,
  sent_at     timestamptz not null default now()
);
create index calendar_invites_sent_coach_idx on app_private.calendar_invites_sent (coach_id);
alter table app_private.calendar_invites_sent enable row level security;
revoke all on app_private.calendar_invites_sent from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Queue a lesson when it matters: its coach gets invites, or a calendar was
-- already told about it (so a move to another coach still cancels there).
-- -----------------------------------------------------------------------------
create or replace function app_private.queue_calendar_invite(p_session_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.calendar_invite_queue as q (session_id)
  select s.id from public.lesson_sessions s
  where s.id = p_session_id
    and (exists (select 1 from public.coach_calendar_invites i where i.coach_id = s.coach_id)
         or exists (select 1 from app_private.calendar_invites_sent x where x.session_id = s.id))
  on conflict (session_id) do update
    set changes = q.changes + 1, attempts = 0, not_before = now(), last_error = null;
$$;

create or replace function app_private.calendar_invite_session_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.queue_calendar_invite(new.id);
  return null;
end;
$$;

create or replace function app_private.calendar_invite_booking_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.session_id is not null then
    perform app_private.queue_calendar_invite(old.session_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.session_id is not null
     and (tg_op = 'INSERT' or new.session_id is distinct from old.session_id) then
    perform app_private.queue_calendar_invite(new.session_id);
  end if;
  return null;
end;
$$;

create trigger lesson_sessions_calendar_invite
  after insert or update of status, starts_at, ends_at, coach_id, location_id, programme_id
  on public.lesson_sessions
  for each row execute function app_private.calendar_invite_session_trg();

create trigger bookings_calendar_invite
  after insert or delete or update of status, session_id, student_id
  on public.bookings
  for each row execute function app_private.calendar_invite_booking_trg();

-- -----------------------------------------------------------------------------
-- Coach: turn invitations on or off, and see the setting.
-- Turning on sends the lessons already booked in the next 30 days.
-- -----------------------------------------------------------------------------
create or replace function public.set_calendar_invites(p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_coach uuid := app_private.own_coach_id();
begin
  if coalesce(p_on, false) then
    insert into public.coach_calendar_invites (coach_id) values (v_coach)
    on conflict (coach_id) do nothing;
    perform app_private.queue_calendar_invite(s.id)
    from public.lesson_sessions s
    where s.coach_id = v_coach and s.status <> 'cancelled'
      and s.starts_at > now() and s.starts_at < now() + interval '30 days';
  else
    delete from public.coach_calendar_invites where coach_id = v_coach;
    -- Stop: nothing more is sent for this coach's lessons.
    delete from app_private.calendar_invite_queue q
    using public.lesson_sessions s
    where s.id = q.session_id and s.coach_id = v_coach;
    delete from app_private.calendar_invites_sent where coach_id = v_coach;
  end if;
end;
$$;

create or replace function public.calendar_invites_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.coach_calendar_invites i
    join public.coaches c on c.id = i.coach_id
    where c.profile_id = auth.uid());
$$;

-- -----------------------------------------------------------------------------
-- Server worker
-- -----------------------------------------------------------------------------
-- Leases up to p_limit queued lessons (10 minutes) and returns what the
-- calendar should now show, next to what it was last told.
create or replace function public.claim_calendar_invites(p_limit integer default 25)
returns table (
  session_id uuid, changes integer, attempts integer,
  coach_id uuid, coach_name text, email text, invites_on boolean, active boolean,
  starts_at timestamptz, ends_at timestamptz, programme text, location text, address text, timezone text,
  capacity integer, students text, golfers integer,
  sent_coach_id uuid, sent_email text, sent_sequence integer, sent_state text, sent_fingerprint text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Give up on lessons that failed five times, and on lessons long past.
  delete from app_private.calendar_invite_queue q
  where q.attempts >= 5
     or exists (select 1 from public.lesson_sessions s where s.id = q.session_id and s.ends_at < now() - interval '1 day');

  return query
  with picked as (
    select q.session_id from app_private.calendar_invite_queue q
    where q.not_before <= now()
    order by q.not_before
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    for update skip locked
  ), leased as (
    update app_private.calendar_invite_queue q
       set attempts = q.attempts + 1, not_before = now() + interval '10 minutes'
    from picked where q.session_id = picked.session_id
    returning q.session_id, q.changes, q.attempts
  )
  select l.session_id, l.changes, l.attempts,
         s.coach_id, co.display_name, p.email,
         (i.coach_id is not null and co.is_active and p.status = 'active' and p.email is not null),
         (s.status <> 'cancelled' and coalesce(b.golfers, 0) > 0),
         s.starts_at, s.ends_at, pr.name, lo.name,
         nullif(concat_ws(', ', lo.address_line1, lo.city), ''), lo.timezone,
         s.capacity, b.students, coalesce(b.golfers, 0),
         x.coach_id, x.email, x.sequence, x.state, x.fingerprint
  from leased l
  join public.lesson_sessions s on s.id = l.session_id
  join public.coaches co on co.id = s.coach_id
  join public.profiles p on p.id = co.profile_id
  join public.programmes pr on pr.id = s.programme_id
  join public.locations lo on lo.id = s.location_id
  left join public.coach_calendar_invites i on i.coach_id = s.coach_id
  left join app_private.calendar_invites_sent x on x.session_id = s.id
  left join lateral (
    select count(*)::integer as golfers,
           string_agg(st.first_name || coalesce(' ' || nullif(left(st.last_name, 1), '') || '.', ''), ', '
                      order by st.first_name) as students
    from public.bookings bk join public.students st on st.id = bk.student_id
    where bk.session_id = s.id and bk.status in ('confirmed', 'completed', 'no_show')
  ) b on true;
end;
$$;

-- Records what was sent (p_state null: nothing needed sending) and clears the
-- queue entry, unless the lesson changed again meanwhile. p_changes < 0 only
-- records (after a partial failure; the entry is retried later).
create or replace function public.finish_calendar_invite(
  p_session_id uuid, p_changes integer, p_coach_id uuid, p_email text,
  p_sequence integer, p_state text, p_fingerprint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_state is not null then
    insert into app_private.calendar_invites_sent as x (session_id, coach_id, email, sequence, state, fingerprint, sent_at)
    values (p_session_id, p_coach_id, p_email, p_sequence, p_state, p_fingerprint, now())
    on conflict (session_id) do update
      set coach_id = excluded.coach_id, email = excluded.email, sequence = excluded.sequence,
          state = excluded.state, fingerprint = excluded.fingerprint, sent_at = now();
  end if;
  if p_changes >= 0 then
    delete from app_private.calendar_invite_queue where session_id = p_session_id and changes = p_changes;
    -- Changed again while sending: send again straight away.
    update app_private.calendar_invite_queue set not_before = now() where session_id = p_session_id;
  end if;
end;
$$;

-- A send failed: try again in 10 minutes (the lease already says so).
create or replace function public.fail_calendar_invite(p_session_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update app_private.calendar_invite_queue set last_error = left(p_error, 300) where session_id = p_session_id;
$$;

revoke all on function app_private.queue_calendar_invite(uuid) from public, anon, authenticated;
revoke all on function public.set_calendar_invites(boolean) from public, anon;
revoke all on function public.calendar_invites_enabled() from public, anon;
revoke all on function public.claim_calendar_invites(integer) from public, anon, authenticated;
revoke all on function public.finish_calendar_invite(uuid, integer, uuid, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.fail_calendar_invite(uuid, text) from public, anon, authenticated;
grant execute on function public.set_calendar_invites(boolean) to authenticated;
grant execute on function public.calendar_invites_enabled() to authenticated;
grant execute on function public.claim_calendar_invites(integer) to service_role;
grant execute on function public.finish_calendar_invite(uuid, integer, uuid, text, integer, text, text) to service_role;
grant execute on function public.fail_calendar_invite(uuid, text) to service_role;
