-- MIY Golf Performance: full database setup in ONE paste.
-- Supabase -> SQL Editor -> New query -> paste all of this -> Run.
-- Safe to run again: every step checks first. It is the files in migrations/, in order,
-- plus table grants (needed when "expose new tables" is off) and a schema reload.
-- The last result lists the tables: you should see 10 rows.

-- ===== migrations/001_profiles.sql =====
-- MIY Golf Performance — Phase 1: player profiles.
-- Run in Supabase: SQL Editor → New query → paste → Run.
-- Safe to run more than once.

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (char_length(full_name) <= 80),
  handicap    numeric(4,1) check (handicap between -10 and 54),
  home_club   text not null default '' check (char_length(home_club) <= 80),
  units       text not null default 'yards' check (units in ('yards', 'metres')),
  -- 'coach' only changes what the app shows. Coaches will NOT see a student's
  -- data unless that student links to them (added in Phase 5).
  role        text not null default 'player' check (role in ('player', 'coach')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Row Level Security: each person can only read and change their own profile.
alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- No delete policy: a profile goes away only when the account is deleted.

-- Create an empty profile for every new account.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== migrations/002_rounds_courses.sql =====
-- MIY Golf Performance — Phase 2: rounds (scorecards + marked shots) and saved courses.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.

-- Records the server time of every insert/update, so phones can ask
-- "what changed since I last synced?" without trusting phone clocks.
create or replace function public.touch_synced_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.synced_at := now();
  return new;
end;
$$;

create table if not exists public.rounds (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data        jsonb not null,               -- the whole round: holes, scores, shots
  played_at   timestamptz not null,
  status      text not null check (status in ('in_progress', 'complete')),
  deleted     boolean not null default false,
  updated_at  timestamptz not null,         -- phone time of the last change (newest wins)
  synced_at   timestamptz not null default now(),
  check (octet_length(data::text) < 500000)
);
create index if not exists rounds_user_synced on public.rounds (user_id, synced_at);

create table if not exists public.courses (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data        jsonb not null,               -- name, holes, pars, green locations
  deleted     boolean not null default false,
  updated_at  timestamptz not null,
  synced_at   timestamptz not null default now(),
  check (octet_length(data::text) < 2000000)
);
create index if not exists courses_user_synced on public.courses (user_id, synced_at);

drop trigger if exists rounds_touch on public.rounds;
create trigger rounds_touch before insert or update on public.rounds for each row execute function public.touch_synced_at();
drop trigger if exists courses_touch on public.courses;
create trigger courses_touch before insert or update on public.courses for each row execute function public.touch_synced_at();

-- Row Level Security: only the owner can see or change their rounds and courses.
alter table public.rounds enable row level security;
alter table public.courses enable row level security;

do $$
declare t text;
begin
  foreach t in array array['rounds', 'courses'] loop
    execute format('drop policy if exists "%1$s: read own" on public.%1$I', t);
    execute format('create policy "%1$s: read own" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: insert own" on public.%1$I', t);
    execute format('create policy "%1$s: insert own" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('drop policy if exists "%1$s: update own" on public.%1$I', t);
    execute format('create policy "%1$s: update own" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;
-- No delete policy: deletes are sent as deleted = true so every device hears about them.

-- ===== migrations/003_bag.sql =====
-- MIY Golf Performance — Phase 3: the player's bag (clubs and their distances).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- The bag is part of the player's own profile row, so the existing
-- "own profile only" security rules already protect it.

alter table public.profiles add column if not exists bag jsonb;

alter table public.profiles drop constraint if exists profiles_bag_size;
alter table public.profiles add constraint profiles_bag_size
  check (bag is null or (jsonb_typeof(bag) = 'array' and jsonb_array_length(bag) <= 60));

-- ===== migrations/004_coaching.sql =====
-- MIY Golf Performance — Phase 5: coaches and students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- How sharing works:
--   1. A coach asks the app for a coach code (new_coach_code()).
--   2. The coach gives the code to a student.
--   3. The student types the code into the app (link_coach()). Only the student
--      can create the link, so nobody sees a student's data unless the student
--      chose to share it.
--   4. While linked, the coach can read the student's profile and rounds, and
--      write lessons and comments for that student. Either side can end the
--      link at any time; the coach then loses access to the student's data.

-- 1. Coach codes (one per coach). Read your own; changed only through new_coach_code().
create table if not exists public.coach_codes (
  coach_id   uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);
alter table public.coach_codes enable row level security;
drop policy if exists "coach_codes: read own" on public.coach_codes;
create policy "coach_codes: read own" on public.coach_codes
  for select to authenticated using ((select auth.uid()) = coach_id);

-- 2. Links between a coach and a student. Made only through link_coach();
--    either person can read or delete (end) their own links.
create table if not exists public.coach_links (
  coach_id   uuid not null references auth.users (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (coach_id, student_id),
  check (coach_id <> student_id)
);
create index if not exists coach_links_student on public.coach_links (student_id);
alter table public.coach_links enable row level security;
drop policy if exists "coach_links: read own" on public.coach_links;
create policy "coach_links: read own" on public.coach_links
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
drop policy if exists "coach_links: end own" on public.coach_links;
create policy "coach_links: end own" on public.coach_links
  for delete to authenticated using ((select auth.uid()) in (coach_id, student_id));

-- True when the signed-in person is the coach of `student` right now.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student
  );
$$;

-- 3. Coaches can read their students' profiles and rounds (nothing else, and only read).
drop policy if exists "profiles: coach reads students" on public.profiles;
create policy "profiles: coach reads students" on public.profiles
  for select to authenticated using (public.is_coach_of(id));

drop policy if exists "rounds: coach reads students" on public.rounds;
create policy "rounds: coach reads students" on public.rounds
  for select to authenticated using (public.is_coach_of(user_id));

-- 4. Lessons and round comments, written by a coach for one student.
create table if not exists public.coach_notes (
  id         uuid primary key,
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('lesson', 'comment')),
  round_id   uuid,                              -- set for a comment on a round
  note_date  date not null default current_date,
  title      text not null default '' check (char_length(title) <= 120),
  body       text not null default '' check (char_length(body) <= 5000),
  homework   text not null default '' check (char_length(homework) <= 2000),
  coach_name text not null default '',          -- filled in by the server
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists coach_notes_student on public.coach_notes (student_id, note_date desc);
alter table public.coach_notes enable row level security;

-- The student keeps their lesson history even after the link ends.
drop policy if exists "coach_notes: read own" on public.coach_notes;
create policy "coach_notes: read own" on public.coach_notes
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
drop policy if exists "coach_notes: coach writes" on public.coach_notes;
create policy "coach_notes: coach writes" on public.coach_notes
  for insert to authenticated with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "coach_notes: coach edits" on public.coach_notes;
create policy "coach_notes: coach edits" on public.coach_notes
  for update to authenticated using ((select auth.uid()) = coach_id)
  with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "coach_notes: coach deletes" on public.coach_notes;
create policy "coach_notes: coach deletes" on public.coach_notes
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- The coach's name is copied from their profile, so students see who wrote it.
create or replace function public.coach_notes_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.coach_id := coalesce(new.coach_id, auth.uid());
  new.coach_name := coalesce((select full_name from public.profiles where id = new.coach_id), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.student_id := old.student_id;
  end if;
  return new;
end;
$$;
drop trigger if exists coach_notes_fill on public.coach_notes;
create trigger coach_notes_fill before insert or update on public.coach_notes
  for each row execute function public.coach_notes_fill();

-- 5. Functions the app calls.

-- Gives the signed-in coach a new code (the old code stops working; students
-- already linked stay linked).
create or replace function public.new_coach_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.coach_codes where code = c);
  end loop;
  insert into public.coach_codes (coach_id, code, created_at) values (me, c, now())
  on conflict (coach_id) do update set code = excluded.code, created_at = now();
  return c;
end;
$$;

-- The student shares their data with the coach who owns `coach_code`.
create or replace function public.link_coach(coach_code text)
returns table (coach_id uuid, full_name text) language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  coach uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select cc.coach_id into coach from public.coach_codes cc where cc.code = upper(regexp_replace(coach_code, '\s', '', 'g'));
  if coach is null then raise exception 'No coach has that code. Check it with your coach.' using errcode = 'P0002'; end if;
  if coach = me then raise exception 'That is your own coach code.' using errcode = '22023'; end if;
  insert into public.coach_links (coach_id, student_id) values (coach, me) on conflict do nothing;
  return query select coach, coalesce((select p.full_name from public.profiles p where p.id = coach), '');
end;
$$;

-- The coaches the signed-in student shares with, and their names.
create or replace function public.my_coaches()
returns table (coach_id uuid, full_name text, home_club text, linked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.coach_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at
  from public.coach_links l left join public.profiles p on p.id = l.coach_id
  where l.student_id = (select auth.uid())
  order by l.created_at;
$$;

-- Only signed-in people may call these (each also checks who is calling).
revoke execute on function public.new_coach_code() from public, anon;
revoke execute on function public.link_coach(text) from public, anon;
revoke execute on function public.my_coaches() from public, anon;
grant execute on function public.new_coach_code() to authenticated;
grant execute on function public.link_coach(text) to authenticated;
grant execute on function public.my_coaches() to authenticated;

-- ===== migrations/005_notifications.sql =====
-- MIY Golf Performance — Phase 7: phone notifications (Web Push).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- What happens:
--   * Each phone that turns on notifications saves its push address here
--     (save_push_subscription). Only its owner can see or remove it.
--   * When a coach adds a lesson or comment, a student finishes a round, or a
--     student connects to a coach, a trigger asks the `notify` Edge Function
--     to send the notification. The function reads the row again itself, so a
--     made-up call cannot invent a message, and push_sent makes sure each event
--     is sent only once.
--   * Saving a round never waits for, or fails because of, a notification.
--
-- The last statement holds this project's Edge Function address. If you copy
-- this file to another Supabase project, change the address there.

create extension if not exists pg_net;   -- lets the database make the HTTPS call to the function

-- 1. Push addresses, one row per phone (browser). Written only through the functions below.
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and char_length(endpoint) < 1000),
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) < 200),
  auth       text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_subscriptions: read own" on public.push_subscriptions;
create policy "push_subscriptions: read own" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

-- 2. Server-only tables: no policies, so the app's keys cannot read them.
create table if not exists public.push_sent (           -- each event is sent once
  key        text primary key,
  created_at timestamptz not null default now()
);
create table if not exists public.push_keys (           -- the VAPID key pair, made by the function on first use
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_jwk jsonb not null,
  created_at  timestamptz not null default now()
);
create table if not exists public.push_tests (          -- "Send a test notification" requests
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.push_settings (
  id           int primary key default 1 check (id = 1),
  function_url text not null check (function_url ~ '^https://')
);
alter table public.push_sent enable row level security;
alter table public.push_keys enable row level security;
alter table public.push_tests enable row level security;
alter table public.push_settings enable row level security;
revoke all on public.push_sent, public.push_keys, public.push_tests, public.push_settings from anon, authenticated;
revoke all on public.push_subscriptions from anon;
grant select on public.push_subscriptions to authenticated;

-- 3. Asks the Edge Function to send. Never raises: a missing function or no
--    internet must not stop a round or lesson from saving.
create or replace function public.push_call(payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  url text;
begin
  select s.function_url into url from public.push_settings s where s.id = 1;
  if url is null then return; end if;
  perform net.http_post(url := url, body := payload, headers := '{"Content-Type": "application/json"}'::jsonb);
exception when others then
  raise warning 'push_call skipped: %', sqlerrm;
end;
$$;
revoke execute on function public.push_call(jsonb) from public, anon, authenticated;

create or replace function public.push_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'rounds' then
    -- Only when a round is finished for the first time.
    if new.status = 'complete' and not new.deleted and (tg_op = 'INSERT' or old.status is distinct from 'complete') then
      perform public.push_call(jsonb_build_object('type', 'round', 'id', new.id));
    end if;
  elsif tg_table_name = 'coach_notes' then
    perform public.push_call(jsonb_build_object('type', 'note', 'id', new.id));
  elsif tg_table_name = 'coach_links' then
    perform public.push_call(jsonb_build_object('type', 'link', 'coach_id', new.coach_id, 'student_id', new.student_id));
  end if;
  return null;
end;
$$;
revoke execute on function public.push_event() from public, anon, authenticated;

drop trigger if exists push_rounds on public.rounds;
create trigger push_rounds after insert or update of status, deleted on public.rounds
  for each row execute function public.push_event();
drop trigger if exists push_coach_notes on public.coach_notes;
create trigger push_coach_notes after insert on public.coach_notes
  for each row execute function public.push_event();
drop trigger if exists push_coach_links on public.coach_links;
create trigger push_coach_links after insert on public.coach_links
  for each row execute function public.push_event();

-- 4. Functions the app calls.

-- Saves this phone's push address for the signed-in person. If someone else
-- used notifications on this phone before, the address moves to the new person.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth);
  -- Keep at most 10 phones per person; the oldest go first.
  delete from public.push_subscriptions where endpoint in (
    select endpoint from public.push_subscriptions where user_id = me order by created_at desc offset 10
  );
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

-- Sends a test notification to all of the signed-in person's phones (at most one every 20 seconds).
create or replace function public.send_test_push()
returns int language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t uuid;
  phones int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select count(*) into phones from public.push_subscriptions where user_id = me;
  if phones = 0 then raise exception 'Notifications are not turned on for this account yet.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.push_tests where user_id = me and created_at > now() - interval '20 seconds') then
    raise exception 'Please wait a few seconds before sending another test.' using errcode = '53400';
  end if;
  insert into public.push_tests (user_id) values (me) returning id into t;
  perform public.push_call(jsonb_build_object('type', 'test', 'id', t));
  return phones;
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.remove_push_subscription(text) from public, anon;
revoke execute on function public.send_test_push() from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.send_test_push() to authenticated;

-- 5. This project's `notify` Edge Function.
insert into public.push_settings (id, function_url)
values (1, 'https://apbtqdqjlilaixybodiv.supabase.co/functions/v1/notify')
on conflict (id) do update set function_url = excluded.function_url;

notify pgrst, 'reload schema';

-- ===== migrations/006_coaching_programme.sql =====
-- PinOrbit — Phase 8: the coaching programme (lessons → practice → review → performance).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 004_coaching.sql and 005_notifications.sql first (setup_all.sql has all of them).
--
-- Everything hangs off the same student records as before (profiles + coach_links):
--   * coach_notes (lessons) gets more detail: status (planned / done / cancelled),
--     time, duration, skills, observations, swing analysis, corrections, next
--     objectives, before/after videos and the package it counts towards.
--     Existing lessons and comments are kept as they are.
--   * coaching_packages  — 5-session, 10-session or custom programmes, with expiry.
--   * player_assessments — initial and later skill assessments (scores 1–10).
--   * practice_drills    — drills a coach assigns, with checklist and targets.
--   * practice_logs      — the student's practice sessions (result, checklist,
--                          self-assessment, video) and the coach's review.
--   * Storage bucket `coaching-media` for lesson and practice videos (private).
--
-- Who sees what (Row Level Security):
--   * A student reads only their own records. They write only their own practice logs.
--   * A coach reads and writes only for students linked to them now. A student
--     keeps everything written for them even after they stop sharing.

-- 0. Packages first (lessons refer to them).
create table if not exists public.coaching_packages (
  id          uuid primary key,
  coach_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id  uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  sessions    int  not null check (sessions between 1 and 200),
  start_date  date not null default current_date,
  expires_on  date,
  focus       text not null default '' check (char_length(focus) <= 1000),   -- programme goals
  closed      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (expires_on is null or expires_on >= start_date)
);
create index if not exists coaching_packages_student on public.coaching_packages (student_id, start_date desc);
create index if not exists coaching_packages_coach on public.coaching_packages (coach_id, student_id);

-- 1. More detail on lessons (coach_notes with kind = 'lesson').
alter table public.coach_notes add column if not exists status text not null default 'done';
alter table public.coach_notes add column if not exists lesson_time text;
alter table public.coach_notes add column if not exists duration_min int;
alter table public.coach_notes add column if not exists skills jsonb not null default '[]'::jsonb;
alter table public.coach_notes add column if not exists observations text not null default '';
alter table public.coach_notes add column if not exists swing text not null default '';
alter table public.coach_notes add column if not exists corrections text not null default '';
alter table public.coach_notes add column if not exists objectives text not null default '';
alter table public.coach_notes add column if not exists video_before text not null default '';
alter table public.coach_notes add column if not exists video_after text not null default '';
alter table public.coach_notes add column if not exists package_id uuid references public.coaching_packages (id) on delete set null;
do $$ begin
  alter table public.coach_notes add constraint coach_notes_detail_check check (
    status in ('planned', 'done', 'cancelled')
    and (lesson_time is null or lesson_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    and (duration_min is null or duration_min between 5 and 600)
    and jsonb_typeof(skills) = 'array' and jsonb_array_length(skills) <= 20
    and char_length(observations) <= 3000 and char_length(swing) <= 3000
    and char_length(corrections) <= 3000 and char_length(objectives) <= 2000
    and char_length(video_before) <= 600 and char_length(video_after) <= 600
  );
exception when duplicate_object then null; end $$;
create index if not exists coach_notes_coach on public.coach_notes (coach_id, note_date desc);

-- The lesson's package must be this coach's package for this student.
create or replace function public.coach_notes_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.coach_id := coalesce(new.coach_id, auth.uid());
  new.coach_name := coalesce((select full_name from public.profiles where id = new.coach_id), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.student_id := old.student_id;
  end if;
  if new.package_id is not null and not exists (
    select 1 from public.coaching_packages p where p.id = new.package_id and p.coach_id = new.coach_id and p.student_id = new.student_id
  ) then
    new.package_id := null;
  end if;
  if new.kind = 'comment' then new.status := 'done'; end if;
  return new;
end;
$$;

-- 2. Packages: rules.
alter table public.coaching_packages enable row level security;
drop policy if exists "coaching_packages: read own" on public.coaching_packages;
create policy "coaching_packages: read own" on public.coaching_packages
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
drop policy if exists "coaching_packages: coach writes" on public.coaching_packages;
create policy "coaching_packages: coach writes" on public.coaching_packages
  for insert to authenticated with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "coaching_packages: coach edits" on public.coaching_packages;
create policy "coaching_packages: coach edits" on public.coaching_packages
  for update to authenticated using ((select auth.uid()) = coach_id)
  with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "coaching_packages: coach deletes" on public.coaching_packages;
create policy "coaching_packages: coach deletes" on public.coaching_packages
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- Shared "fill" trigger for coach-written tables: who wrote it, and nothing
-- moves to another coach or student after it is made.
create or replace function public.coach_row_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.coach_id := coalesce(new.coach_id, auth.uid());
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.student_id := old.student_id;
    new.coach_id := old.coach_id;
  end if;
  return new;
end;
$$;
drop trigger if exists coaching_packages_fill on public.coaching_packages;
create trigger coaching_packages_fill before insert or update on public.coaching_packages
  for each row execute function public.coach_row_fill();

-- 3. Assessments (initial and later), scores 1–10 per skill.
create table if not exists public.player_assessments (
  id              uuid primary key,
  coach_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id      uuid not null references auth.users (id) on delete cascade,
  kind            text not null default 'progress' check (kind in ('initial', 'progress')),
  assessed_on     date not null default current_date,
  scores          jsonb not null default '{}'::jsonb check (jsonb_typeof(scores) = 'object'),
  handicap        numeric(4,1) check (handicap between -10 and 54),
  strengths       text not null default '' check (char_length(strengths) <= 2000),
  improvements    text not null default '' check (char_length(improvements) <= 2000),
  recommendations text not null default '' check (char_length(recommendations) <= 2000),
  notes           text not null default '' check (char_length(notes) <= 3000),
  coach_name      text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists player_assessments_student on public.player_assessments (student_id, assessed_on desc);
create index if not exists player_assessments_coach on public.player_assessments (coach_id, student_id);
alter table public.player_assessments enable row level security;
drop policy if exists "player_assessments: read own" on public.player_assessments;
create policy "player_assessments: read own" on public.player_assessments
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
drop policy if exists "player_assessments: coach writes" on public.player_assessments;
create policy "player_assessments: coach writes" on public.player_assessments
  for insert to authenticated with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "player_assessments: coach edits" on public.player_assessments;
create policy "player_assessments: coach edits" on public.player_assessments
  for update to authenticated using ((select auth.uid()) = coach_id)
  with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "player_assessments: coach deletes" on public.player_assessments;
create policy "player_assessments: coach deletes" on public.player_assessments
  for delete to authenticated using ((select auth.uid()) = coach_id);

create or replace function public.named_row_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.coach_id := coalesce(new.coach_id, auth.uid());
  new.coach_name := coalesce((select full_name from public.profiles where id = new.coach_id), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.student_id := old.student_id;
    new.coach_id := old.coach_id;
  end if;
  return new;
end;
$$;
drop trigger if exists player_assessments_fill on public.player_assessments;
create trigger player_assessments_fill before insert or update on public.player_assessments
  for each row execute function public.named_row_fill();

-- 4. Drills a coach assigns (optionally after a lesson).
create table if not exists public.practice_drills (
  id           uuid primary key,
  coach_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id   uuid not null references auth.users (id) on delete cascade,
  lesson_id    uuid references public.coach_notes (id) on delete set null,
  title        text not null check (char_length(title) between 1 and 120),
  category     text not null default 'other' check (category in ('putting', 'short_game', 'full_swing', 'on_course', 'fitness', 'other')),
  instructions text not null default '' check (char_length(instructions) <= 2000),
  checklist    jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 12),
  demo         text not null default '' check (char_length(demo) <= 600),   -- demonstration video (link or upload)
  attempts     int check (attempts between 1 and 500),                      -- balls or tries per session; empty = no score
  goal         int check (goal between 0 and 500),                          -- target to make each session
  per_week     int not null default 3 check (per_week between 1 and 14),    -- 7 = every day
  due_date     date,
  done         boolean not null default false,
  coach_name   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (goal is null or attempts is null or goal <= attempts)
);
create index if not exists practice_drills_student on public.practice_drills (student_id, created_at desc);
create index if not exists practice_drills_coach on public.practice_drills (coach_id, student_id);
alter table public.practice_drills enable row level security;
drop policy if exists "practice_drills: read own" on public.practice_drills;
create policy "practice_drills: read own" on public.practice_drills
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
drop policy if exists "practice_drills: coach writes" on public.practice_drills;
create policy "practice_drills: coach writes" on public.practice_drills
  for insert to authenticated with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "practice_drills: coach edits" on public.practice_drills;
create policy "practice_drills: coach edits" on public.practice_drills
  for update to authenticated using ((select auth.uid()) = coach_id)
  with check ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "practice_drills: coach deletes" on public.practice_drills;
create policy "practice_drills: coach deletes" on public.practice_drills
  for delete to authenticated using ((select auth.uid()) = coach_id);

create or replace function public.practice_drills_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.coach_id := coalesce(new.coach_id, auth.uid());
  new.coach_name := coalesce((select full_name from public.profiles where id = new.coach_id), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.student_id := old.student_id;
    new.coach_id := old.coach_id;
  end if;
  if new.lesson_id is not null and not exists (
    select 1 from public.coach_notes n where n.id = new.lesson_id and n.coach_id = new.coach_id and n.student_id = new.student_id
  ) then
    new.lesson_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists practice_drills_fill on public.practice_drills;
create trigger practice_drills_fill before insert or update on public.practice_drills
  for each row execute function public.practice_drills_fill();

-- 5. Practice sessions the student logs, and the coach's review.
create table if not exists public.practice_logs (
  id          uuid primary key,
  drill_id    uuid not null references public.practice_drills (id) on delete cascade,
  student_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  coach_id    uuid not null,                                  -- copied from the drill by the server
  log_date    date not null default current_date,
  made        int check (made between 0 and 500),
  attempts    int check (attempts between 1 and 500),
  checklist   jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 12),
  rating      int check (rating between 1 and 5),             -- the student's self-assessment
  note        text not null default '' check (char_length(note) <= 500),
  video       text not null default '' check (char_length(video) <= 600),
  feedback    text not null default '' check (char_length(feedback) <= 1000),   -- the coach's review
  reviewed_at timestamptz,
  created_at  timestamptz not null default now(),
  check (made is null or attempts is null or made <= attempts)
);
create index if not exists practice_logs_drill on public.practice_logs (drill_id, log_date desc);
create index if not exists practice_logs_coach on public.practice_logs (coach_id, created_at desc);
create index if not exists practice_logs_student on public.practice_logs (student_id, created_at desc);
alter table public.practice_logs enable row level security;
drop policy if exists "practice_logs: student reads" on public.practice_logs;
create policy "practice_logs: student reads" on public.practice_logs
  for select to authenticated using ((select auth.uid()) = student_id);
-- The coach sees logs only while the student still shares with them.
drop policy if exists "practice_logs: coach reads" on public.practice_logs;
create policy "practice_logs: coach reads" on public.practice_logs
  for select to authenticated using ((select auth.uid()) = coach_id and public.is_coach_of(student_id));
drop policy if exists "practice_logs: student logs" on public.practice_logs;
create policy "practice_logs: student logs" on public.practice_logs
  for insert to authenticated with check (
    (select auth.uid()) = student_id
    and exists (select 1 from public.practice_drills d where d.id = drill_id and d.student_id = (select auth.uid()))
  );
drop policy if exists "practice_logs: student deletes" on public.practice_logs;
create policy "practice_logs: student deletes" on public.practice_logs
  for delete to authenticated using ((select auth.uid()) = student_id);

create or replace function public.practice_logs_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.student_id := coalesce(new.student_id, auth.uid());
  new.coach_id := (select d.coach_id from public.practice_drills d where d.id = new.drill_id);
  new.created_at := now();
  new.feedback := '';          -- only the coach reviews, through review_practice()
  new.reviewed_at := null;
  if new.log_date > current_date + 1 then new.log_date := current_date; end if;
  return new;
end;
$$;
drop trigger if exists practice_logs_fill on public.practice_logs;
create trigger practice_logs_fill before insert on public.practice_logs
  for each row execute function public.practice_logs_fill();

-- The coach reviews a practice session (feedback for the student).
create or replace function public.review_practice(p_log uuid, p_feedback text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  l record;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select coach_id, student_id into l from public.practice_logs where id = p_log;
  if l is null or l.coach_id <> me or not public.is_coach_of(l.student_id) then
    raise exception 'You can only review your own students’ practice.' using errcode = '42501';
  end if;
  update public.practice_logs set feedback = left(coalesce(p_feedback, ''), 1000), reviewed_at = now() where id = p_log;
  if coalesce(p_feedback, '') <> '' then
    perform public.push_call(jsonb_build_object('type', 'review', 'id', p_log));
  end if;
end;
$$;
revoke execute on function public.review_practice(uuid, text) from public, anon;
grant execute on function public.review_practice(uuid, text) to authenticated;

grant select, insert, update, delete on public.coaching_packages, public.player_assessments, public.practice_drills to authenticated;
grant select, insert, delete on public.practice_logs to authenticated;
revoke all on public.coaching_packages, public.player_assessments, public.practice_drills, public.practice_logs from anon;

-- 6. Videos: private storage, one folder per student (<student id>/<file>).
--    The student and their current coaches can see a student's folder; people
--    delete only files they uploaded. Up to 50 MB per file.
create or replace function public.media_allowed(path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  folder text := split_part(coalesce(path, ''), '/', 1);
begin
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return folder = (select auth.uid())::text or public.is_coach_of(folder::uuid);
end;
$$;
revoke execute on function public.media_allowed(text) from public, anon;
grant execute on function public.media_allowed(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coaching-media', 'coaching-media', false, 52428800, array['video/*', 'image/*'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "coaching-media: read" on storage.objects;
create policy "coaching-media: read" on storage.objects
  for select to authenticated using (bucket_id = 'coaching-media' and public.media_allowed(name));
drop policy if exists "coaching-media: upload" on storage.objects;
create policy "coaching-media: upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'coaching-media' and public.media_allowed(name));
drop policy if exists "coaching-media: delete own" on storage.objects;
create policy "coaching-media: delete own" on storage.objects
  for delete to authenticated using (bucket_id = 'coaching-media' and owner_id = (select auth.uid())::text);

-- 7. Notifications: the same sender as 005, now also for programme events.
create or replace function public.push_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'rounds' then
    -- Only when a round is finished for the first time.
    if new.status = 'complete' and not new.deleted and (tg_op = 'INSERT' or old.status is distinct from 'complete') then
      perform public.push_call(jsonb_build_object('type', 'round', 'id', new.id));
    end if;
  elsif tg_table_name = 'coach_notes' then
    -- A new lesson or comment, or a planned lesson that is now written up.
    if tg_op = 'INSERT' or (old.status = 'planned' and new.status = 'done') then
      perform public.push_call(jsonb_build_object('type', 'note', 'id', new.id, 'status', new.status));
    end if;
  elsif tg_table_name = 'coach_links' then
    perform public.push_call(jsonb_build_object('type', 'link', 'coach_id', new.coach_id, 'student_id', new.student_id));
  elsif tg_table_name = 'practice_drills' then
    perform public.push_call(jsonb_build_object('type', 'drill', 'id', new.id));
  elsif tg_table_name = 'practice_logs' then
    perform public.push_call(jsonb_build_object('type', 'practice', 'id', new.id));
  elsif tg_table_name = 'player_assessments' then
    perform public.push_call(jsonb_build_object('type', 'assessment', 'id', new.id));
  end if;
  return null;
end;
$$;
revoke execute on function public.push_event() from public, anon, authenticated;

drop trigger if exists push_coach_notes on public.coach_notes;
create trigger push_coach_notes after insert or update of status on public.coach_notes
  for each row execute function public.push_event();
drop trigger if exists push_practice_drills on public.practice_drills;
create trigger push_practice_drills after insert on public.practice_drills
  for each row execute function public.push_event();
drop trigger if exists push_practice_logs on public.practice_logs;
create trigger push_practice_logs after insert on public.practice_logs
  for each row execute function public.push_event();
drop trigger if exists push_player_assessments on public.player_assessments;
create trigger push_player_assessments after insert on public.player_assessments
  for each row execute function public.push_event();

-- ===== migrations/007_client_approval.sql =====
-- MIY Golf Performance — Phase 9: coach-approved students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Before: a student who typed a coach's code was linked at once and the coach saw their data.
-- Now: the link starts as "pending". The coach sees only a name until they approve it. A coach can
-- also suspend a student (access stops at once) and reactivate them later.
--
--   pending    — asked to join; the coach sees the name, nothing else.
--   approved   — full coaching link (what every link was before).
--   suspended  — the coach has paused the student: no access to profile, rounds, notes or media.
--
-- Everyone who is linked today stays linked: their links become "approved". The status can only be
-- changed by the functions below (there is no update policy), so a student cannot approve themselves.

-- 1. Status column. Existing rows are backfilled as approved, then new rows default to pending.
alter table public.coach_links add column if not exists status text not null default 'approved';
alter table public.coach_links add column if not exists decided_at timestamptz;
do $$ begin
  alter table public.coach_links add constraint coach_links_status_check
    check (status in ('pending', 'approved', 'suspended'));
exception when duplicate_object then null;
end $$;
alter table public.coach_links alter column status set default 'pending';

-- 2. "Is the coach of" now means an APPROVED link. Every rule that uses it (profiles, rounds,
--    lessons, packages, drills, assessments, videos) is therefore closed to pending and suspended links.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student and l.status = 'approved'
  );
$$;

-- 3. The student asks to join the coach who owns `coach_code`. Always starts as pending.
drop function if exists public.link_coach(text);
create function public.link_coach(coach_code text)
returns table (coach_id uuid, full_name text, status text) language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  coach uuid;
  st text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select cc.coach_id into coach from public.coach_codes cc where cc.code = upper(regexp_replace(coach_code, '\s', '', 'g'));
  if coach is null then raise exception 'No coach has that code. Check it with your coach.' using errcode = 'P0002'; end if;
  if coach = me then raise exception 'That is your own coach code.' using errcode = '22023'; end if;
  insert into public.coach_links (coach_id, student_id, status) values (coach, me, 'pending') on conflict do nothing;
  select l.status into st from public.coach_links l where l.coach_id = coach and l.student_id = me;
  return query select coach, coalesce((select p.full_name from public.profiles p where p.id = coach), ''), st;
end;
$$;

-- 4. The coaches the signed-in student has asked, with the state of each request.
drop function if exists public.my_coaches();
create function public.my_coaches()
returns table (coach_id uuid, full_name text, home_club text, linked_at timestamptz, status text)
language sql stable security definer set search_path = '' as $$
  select l.coach_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status
  from public.coach_links l left join public.profiles p on p.id = l.coach_id
  where l.student_id = (select auth.uid())
  order by l.created_at;
$$;

-- 5. The signed-in coach's students in every state. A pending student's profile is closed to the
--    coach, so this gives only what is needed to decide: name, home club and when they asked.
create or replace function public.coach_clients()
returns table (student_id uuid, full_name text, home_club text, requested_at timestamptz, status text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.student_id, coalesce(p.full_name, ''), coalesce(p.home_club, ''), l.created_at, l.status, l.decided_at
  from public.coach_links l left join public.profiles p on p.id = l.student_id
  where l.coach_id = (select auth.uid())
  order by (l.status = 'pending') desc, l.created_at desc;
$$;

-- 6. The coach approves, suspends or reactivates. Declining a request or removing a student is a
--    delete of the link (already allowed for both sides).
create or replace function public.set_client_status(p_student uuid, p_status text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cur text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_status not in ('approved', 'suspended') then
    raise exception 'Status must be approved or suspended.' using errcode = '22023';
  end if;
  select l.status into cur from public.coach_links l where l.coach_id = me and l.student_id = p_student for update;
  if cur is null then raise exception 'That student is not linked to you.' using errcode = 'P0002'; end if;
  if cur = 'pending' and p_status = 'suspended' then
    raise exception 'Approve the request first, or decline it.' using errcode = '22023';
  end if;
  update public.coach_links set status = p_status, decided_at = now() where coach_id = me and student_id = p_student;
  return p_status;
end;
$$;

revoke execute on function public.link_coach(text) from public, anon;
revoke execute on function public.my_coaches() from public, anon;
revoke execute on function public.coach_clients() from public, anon;
revoke execute on function public.set_client_status(uuid, text) from public, anon;
grant execute on function public.link_coach(text) to authenticated;
grant execute on function public.my_coaches() to authenticated;
grant execute on function public.coach_clients() to authenticated;
grant execute on function public.set_client_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';

notify pgrst, 'reload schema';

-- ===== grants =====
-- Signed-in users can reach the tables; the row rules above (RLS) still decide which rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.rounds, public.courses,
  public.coach_codes, public.coach_links, public.coach_notes,
  public.coaching_packages, public.player_assessments, public.practice_drills
  to authenticated;
grant select, insert, delete on public.practice_logs to authenticated;

-- ===== tell the API about the new tables =====
notify pgrst, 'reload schema';

-- ===== check =====
select table_name from information_schema.tables
where table_schema = 'public'
  and table_name in ('profiles','rounds','courses','coach_codes','coach_links','coach_notes',
                     'coaching_packages','player_assessments','practice_drills','practice_logs')
order by table_name;
