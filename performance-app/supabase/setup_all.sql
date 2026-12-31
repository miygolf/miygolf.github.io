-- MIY Golf Performance: full database setup in ONE paste.
-- Supabase -> SQL Editor -> New query -> paste all of this -> Run.
-- Safe to run again: every step checks first. It is the files in migrations/, in order,
-- plus table grants (needed when "expose new tables" is off) and a schema reload.
-- The last result lists the tables: you should see 16 rows.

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
-- (007 changes this function's columns, so a re-run starts from a clean slate)
drop function if exists public.link_coach(text);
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
-- (007 changes this function's columns, so a re-run starts from a clean slate)
drop function if exists public.my_coaches();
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

-- ===== migrations/008_lesson_bookings.sql =====
-- MIY Golf Performance — Phase 10: lesson bookings.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 004–007 first (coach links, lessons, approval).
--
-- What this adds:
--   * coach_availability — the coach's weekly windows (day, start, end, location).
--   * booking_settings   — lesson length, minimum notice, how far ahead students may book, time zone.
--   * bookings           — a student's request for one slot: requested → confirmed / declined / cancelled.
--
-- Rules the DATABASE enforces (the app only calls these functions):
--   * Only an APPROVED student can see slots or ask for one, and only the slots the coach opened.
--   * A slot cannot be held twice: two overlapping requests/confirmed lessons for one coach are refused
--     (an exclusion constraint, plus a per-coach lock so the loser always gets a friendly answer).
--   * Confirming a booking creates the planned lesson in the existing lessons list; cancelling cancels it.
--   * The coach's own planned lessons also block slots, so nothing is double-booked.
--   * Nobody edits bookings directly: students and coaches read their own rows and change them only
--     through request_booking / respond_booking / cancel_booking.

create extension if not exists btree_gist with schema extensions;

-- 1. Settings, one row per coach.
create table if not exists public.booking_settings (
  coach_id     uuid primary key references auth.users (id) on delete cascade,
  lesson_min   int  not null default 60 check (lesson_min between 15 and 240 and lesson_min % 5 = 0),
  notice_hours int  not null default 12 check (notice_hours between 0 and 336),
  max_days     int  not null default 30 check (max_days between 1 and 120),
  timezone     text not null default 'Asia/Kuala_Lumpur' check (timezone in ('Asia/Kuala_Lumpur', 'Asia/Singapore', 'Asia/Jakarta', 'Asia/Bangkok', 'UTC')),
  updated_at   timestamptz not null default now()
);
alter table public.booking_settings enable row level security;
drop policy if exists "booking_settings: coach reads" on public.booking_settings;
create policy "booking_settings: coach reads" on public.booking_settings
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "booking_settings: coach writes" on public.booking_settings;
create policy "booking_settings: coach writes" on public.booking_settings
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "booking_settings: coach edits" on public.booking_settings;
create policy "booking_settings: coach edits" on public.booking_settings
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);

-- 2. Weekly windows. weekday: 0 = Sunday … 6 = Saturday. Windows of one coach on one day cannot overlap.
create table if not exists public.coach_availability (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  weekday    int  not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  location   text not null default '' check (char_length(location) <= 80),
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  exclude using gist (coach_id with =, weekday with =, (tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time)) with &&)
);
create index if not exists coach_availability_coach on public.coach_availability (coach_id, weekday);
alter table public.coach_availability enable row level security;
drop policy if exists "coach_availability: coach reads" on public.coach_availability;
create policy "coach_availability: coach reads" on public.coach_availability
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach writes" on public.coach_availability;
create policy "coach_availability: coach writes" on public.coach_availability
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach edits" on public.coach_availability;
create policy "coach_availability: coach edits" on public.coach_availability
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_availability: coach deletes" on public.coach_availability;
create policy "coach_availability: coach deletes" on public.coach_availability
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- 3. Bookings. Read-only for the two people involved; changed only by the functions below.
create table if not exists public.bookings (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references auth.users (id) on delete cascade,
  student_id   uuid not null references auth.users (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  location     text not null default '' check (char_length(location) <= 80),
  status       text not null default 'requested' check (status in ('requested', 'confirmed', 'declined', 'cancelled')),
  student_note text not null default '' check (char_length(student_note) <= 500),
  coach_note   text not null default '' check (char_length(coach_note) <= 500),     -- reason for declining / cancelling
  cancelled_by text check (cancelled_by in ('student', 'coach')),
  late_cancel  boolean not null default false,                                     -- student cancelled inside 24 hours
  lesson_id    uuid references public.coach_notes (id) on delete set null,         -- the planned lesson made on confirm
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (ends_at > starts_at),
  check (coach_id <> student_id),
  exclude using gist (coach_id with =, tstzrange(starts_at, ends_at) with &&) where (status in ('requested', 'confirmed'))
);
create index if not exists bookings_student on public.bookings (student_id, starts_at desc);
create index if not exists bookings_coach on public.bookings (coach_id, starts_at desc);
alter table public.bookings enable row level security;
drop policy if exists "bookings: read own" on public.bookings;
create policy "bookings: read own" on public.bookings
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
revoke insert, update, delete on public.bookings from anon, authenticated;

-- 4. Open slots for one coach between two dates (inclusive, at most 31 days).
--    Internal: callers go through open_slots() which checks who is asking.
create or replace function public.app_slots(p_coach uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, location text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  tz text; len int; notice int; maxd int;
begin
  select coalesce(b.timezone, 'Asia/Kuala_Lumpur'), coalesce(b.lesson_min, 60), coalesce(b.notice_hours, 12), coalesce(b.max_days, 30)
    into tz, len, notice, maxd
  from (select 1) x left join public.booking_settings b on b.coach_id = p_coach;

  return query
  with days as (
    select g::date as d from generate_series(p_from, least(p_to, p_from + 30), interval '1 day') g
  ), cand as (
    select (dd.d + a.start_time + make_interval(mins => k * len)) at time zone tz as s,
           (dd.d + a.start_time + make_interval(mins => (k + 1) * len)) at time zone tz as e,
           a.location as loc
    from days dd
    join public.coach_availability a on a.coach_id = p_coach and a.weekday = extract(dow from dd.d)::int
    cross join generate_series(0, 95) k
    where (k + 1) * len <= extract(epoch from (a.end_time - a.start_time)) / 60
  )
  select c.s, c.e, c.loc
  from cand c
  where c.s >= now() + make_interval(hours => notice)
    and c.s <= now() + make_interval(days => maxd)
    and not exists (
      select 1 from public.bookings bk
      where bk.coach_id = p_coach and bk.status in ('requested', 'confirmed') and tstzrange(bk.starts_at, bk.ends_at) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.coach_notes n
      where n.coach_id = p_coach and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
        and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(c.s, c.e)
    )
  order by c.s;
end;
$$;
revoke execute on function public.app_slots(uuid, date, date) from public, anon, authenticated;

-- The signed-in coach, or an APPROVED student of that coach, may list the open slots.
create or replace function public.open_slots(p_coach uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, location text)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if me <> p_coach and not exists (
    select 1 from public.coach_links l where l.coach_id = p_coach and l.student_id = me and l.status = 'approved'
  ) then
    raise exception 'Your coach has not approved you yet.' using errcode = '42501';
  end if;
  if p_to < p_from then raise exception 'Bad date range.' using errcode = '22023'; end if;
  return query select * from public.app_slots(p_coach, p_from, p_to);
end;
$$;

-- 5. A student asks for one open slot.
create or replace function public.request_booking(p_coach uuid, p_starts_at timestamptz, p_location text, p_note text default '')
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_end timestamptz;
  v_id uuid;
  tz text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = p_coach and l.student_id = me and l.status = 'approved') then
    raise exception 'Your coach has not approved you yet.' using errcode = '42501';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'The note is too long (500 letters at most).' using errcode = '22023'; end if;

  -- One request at a time per coach, so the loser of a race gets a clean answer, not a deadlock.
  perform pg_advisory_xact_lock(hashtextextended('bookings:' || p_coach::text, 0));

  select coalesce((select b.timezone from public.booking_settings b where b.coach_id = p_coach), 'Asia/Kuala_Lumpur') into tz;
  select s.ends_at into v_end
  from public.app_slots(p_coach, (p_starts_at at time zone tz)::date, (p_starts_at at time zone tz)::date) s
  where s.starts_at = p_starts_at and s.location = coalesce(p_location, '');
  if v_end is null then
    raise exception 'slot_unavailable: that time is not available any more. Pick another.' using errcode = 'P0001';
  end if;

  if (select count(*) from public.bookings b where b.student_id = me and b.coach_id = p_coach and b.status = 'requested') >= 3 then
    raise exception 'You already have 3 requests waiting. Wait for your coach to answer, or cancel one.' using errcode = 'P0001';
  end if;

  begin
    insert into public.bookings (coach_id, student_id, starts_at, ends_at, location, student_note)
    values (p_coach, me, p_starts_at, v_end, coalesce(p_location, ''), coalesce(p_note, ''))
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable: that time was just taken. Pick another.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

-- 6. The coach confirms or declines a request. Confirming plans the lesson in the lessons list.
create or replace function public.respond_booking(p_id uuid, p_action text, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  tz text;
  v_lesson uuid;
  v_local timestamp;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_action not in ('confirm', 'decline') then raise exception 'Action must be confirm or decline.' using errcode = '22023'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('bookings:' || me::text, 0));
  select * into b from public.bookings where id = p_id and coach_id = me for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status <> 'requested' then raise exception 'This request was already answered (%).', b.status using errcode = 'P0001'; end if;

  if p_action = 'decline' then
    update public.bookings set status = 'declined', coach_note = coalesce(p_reason, ''), decided_at = now() where id = b.id;
    return 'declined';
  end if;

  if b.starts_at < now() then raise exception 'That time has already passed. Decline it instead.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = me and l.student_id = b.student_id and l.status = 'approved') then
    raise exception 'This student is paused or removed. Reactivate them first.' using errcode = 'P0001';
  end if;
  select coalesce((select s.timezone from public.booking_settings s where s.coach_id = me), 'Asia/Kuala_Lumpur') into tz;
  v_local := b.starts_at at time zone tz;
  if exists (
    select 1 from public.coach_notes n
    where n.coach_id = me and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
      and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: you already have a lesson planned at that time.' using errcode = 'P0001';
  end if;

  v_lesson := gen_random_uuid();
  insert into public.coach_notes (id, coach_id, student_id, kind, note_date, title, lesson_time, duration_min, status)
  values (v_lesson, me, b.student_id, 'lesson', v_local::date, left(case when b.location = '' then 'Lesson' else 'Lesson · ' || b.location end, 120),
          to_char(v_local, 'HH24:MI'), (extract(epoch from (b.ends_at - b.starts_at)) / 60)::int, 'planned');
  update public.bookings set status = 'confirmed', coach_note = coalesce(p_reason, ''), decided_at = now(), lesson_id = v_lesson where id = b.id;
  return 'confirmed';
end;
$$;

-- 7. Either side cancels. A student cancelling a confirmed lesson inside 24 hours is marked late.
create or replace function public.cancel_booking(p_id uuid, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  who text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;
  select * into b from public.bookings where id = p_id and me in (coach_id, student_id) for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status not in ('requested', 'confirmed') then raise exception 'This booking is already %.', b.status using errcode = 'P0001'; end if;
  who := case when me = b.coach_id then 'coach' else 'student' end;
  update public.bookings
     set status = 'cancelled', cancelled_by = who, coach_note = case when who = 'coach' then coalesce(p_reason, '') else coach_note end,
         late_cancel = (who = 'student' and b.status = 'confirmed' and b.starts_at - now() < interval '24 hours'),
         decided_at = coalesce(decided_at, now())
   where id = b.id;
  if b.lesson_id is not null then
    update public.coach_notes set status = 'cancelled' where id = b.lesson_id and status = 'planned';
  end if;
  return 'cancelled';
end;
$$;

revoke execute on function public.open_slots(uuid, date, date) from public, anon;
revoke execute on function public.request_booking(uuid, timestamptz, text, text) from public, anon;
revoke execute on function public.respond_booking(uuid, text, text) from public, anon;
revoke execute on function public.cancel_booking(uuid, text) from public, anon;
grant execute on function public.open_slots(uuid, date, date) to authenticated;
grant execute on function public.request_booking(uuid, timestamptz, text, text) to authenticated;
grant execute on function public.respond_booking(uuid, text, text) to authenticated;
grant execute on function public.cancel_booking(uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/009_credits_payments.sql =====
-- MIY Golf Performance — Phase 11: lesson credits on bookings, and payments.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 006 (packages), 007 (approval) and 008 (bookings) first.
--
--   * Confirming a booking now counts the lesson against the student's oldest running package that still
--     has a lesson left (done and already-planned lessons each use one). No package → a pay-per-lesson booking.
--     The package card then shows the lesson as "booked" and the credits left drop as lessons are done.
--   * payments — the coach's record of money received (Malaysian ringgit): amount, method, date, optional
--     package. The student can read their own. Nobody deletes or rewrites a payment: a mistake is VOIDED
--     (with the time it was voided), so the history stays honest.

-- 1. Payments.
create table if not exists public.payments (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  package_id uuid references public.coaching_packages (id) on delete set null,
  amount     numeric(10,2) not null check (amount > 0 and amount < 100000),
  method     text not null default 'bank_transfer' check (method in ('cash', 'bank_transfer', 'ewallet', 'card', 'other')),
  paid_on    date not null default current_date,
  note       text not null default '' check (char_length(note) <= 200),
  voided_at  timestamptz,
  created_at timestamptz not null default now(),
  check (coach_id <> student_id)
);
create index if not exists payments_student on public.payments (student_id, paid_on desc);
create index if not exists payments_coach on public.payments (coach_id, paid_on desc);
alter table public.payments enable row level security;

drop policy if exists "payments: read own" on public.payments;
create policy "payments: read own" on public.payments
  for select to authenticated using ((select auth.uid()) in (coach_id, student_id));
-- Only the coach records a payment, only for a student they currently coach, and a package must belong to that pair.
drop policy if exists "payments: coach records" on public.payments;
create policy "payments: coach records" on public.payments
  for insert to authenticated with check (
    (select auth.uid()) = coach_id and public.is_coach_of(student_id)
    and (package_id is null or exists (select 1 from public.coaching_packages p where p.id = payments.package_id and p.coach_id = payments.coach_id and p.student_id = payments.student_id))
  );
drop policy if exists "payments: coach voids" on public.payments;
create policy "payments: coach voids" on public.payments
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
revoke delete on public.payments from anon, authenticated;

-- The only change allowed after saving: add a note and void it (once).
create or replace function public.payments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.coach_id <> old.coach_id or new.student_id <> old.student_id or new.package_id is distinct from old.package_id
     or new.amount <> old.amount or new.method <> old.method or new.paid_on <> old.paid_on or new.created_at <> old.created_at then
    raise exception 'A recorded payment cannot be changed. Void it and record a new one.' using errcode = 'P0001';
  end if;
  if old.voided_at is not null and new.voided_at is distinct from old.voided_at then
    raise exception 'This payment is already voided.' using errcode = 'P0001';
  end if;
  if new.voided_at is not null and old.voided_at is null then new.voided_at := now(); end if;
  return new;
end;
$$;
revoke execute on function public.payments_guard() from public, anon, authenticated;
drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before update on public.payments for each row execute function public.payments_guard();

-- 2. respond_booking again, now attaching the package. (Same name and arguments as in 008, so it replaces it.)
create or replace function public.respond_booking(p_id uuid, p_action text, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  tz text;
  v_lesson uuid;
  v_local timestamp;
  v_pkg uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_action not in ('confirm', 'decline') then raise exception 'Action must be confirm or decline.' using errcode = '22023'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('bookings:' || me::text, 0));
  select * into b from public.bookings where id = p_id and coach_id = me for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status <> 'requested' then raise exception 'This request was already answered (%).', b.status using errcode = 'P0001'; end if;

  if p_action = 'decline' then
    update public.bookings set status = 'declined', coach_note = coalesce(p_reason, ''), decided_at = now() where id = b.id;
    return 'declined';
  end if;

  if b.starts_at < now() then raise exception 'That time has already passed. Decline it instead.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = me and l.student_id = b.student_id and l.status = 'approved') then
    raise exception 'This student is paused or removed. Reactivate them first.' using errcode = 'P0001';
  end if;
  select coalesce((select s.timezone from public.booking_settings s where s.coach_id = me), 'Asia/Kuala_Lumpur') into tz;
  v_local := b.starts_at at time zone tz;
  if exists (
    select 1 from public.coach_notes n
    where n.coach_id = me and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
      and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: you already have a lesson planned at that time.' using errcode = 'P0001';
  end if;

  -- The lesson counts towards the oldest package that is still running and has a lesson left
  -- (done and already-planned lessons both use a credit). No package: it is a pay-per-lesson booking.
  select p.id into v_pkg
  from public.coaching_packages p
  where p.coach_id = me and p.student_id = b.student_id and not p.closed
    and (p.expires_on is null or p.expires_on >= v_local::date)
    and p.start_date <= v_local::date
    and p.sessions > (select count(*) from public.coach_notes n where n.package_id = p.id and n.kind = 'lesson' and n.status in ('done', 'planned'))
  order by p.start_date, p.created_at
  limit 1;

  v_lesson := gen_random_uuid();
  insert into public.coach_notes (id, coach_id, student_id, kind, note_date, title, lesson_time, duration_min, status, package_id)
  values (v_lesson, me, b.student_id, 'lesson', v_local::date, left(case when b.location = '' then 'Lesson' else 'Lesson · ' || b.location end, 120),
          to_char(v_local, 'HH24:MI'), (extract(epoch from (b.ends_at - b.starts_at)) / 60)::int, 'planned', v_pkg);
  update public.bookings set status = 'confirmed', coach_note = coalesce(p_reason, ''), decided_at = now(), lesson_id = v_lesson where id = b.id;
  return 'confirmed';
end;
$$;


notify pgrst, 'reload schema';

notify pgrst, 'reload schema';

-- ===== migrations/010_calendar_busy.sql =====
-- MIY Golf Performance — Phase 12: read the coach's Google Calendar so students cannot book over it.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- Needs 008 and 009 first (bookings). Also needs the `sync-calendar` Edge Function (see README) to fill it.
--
-- What this adds:
--   * coach_calendar — the coach's private Google Calendar link ("secret address in iCal format"),
--     plus when it was last read and whether that worked. Only the coach can see or change their own row.
--   * calendar_busy  — ONLY the start and end of each busy time, copied from that calendar by the Edge Function.
--     No event titles, places or guests are ever stored. Nobody can read this table directly.
--   * open slots and booking requests skip busy times; confirming a request over a busy time is refused.
--
-- The calendar link is a secret: whoever has it can read the calendar. It is stored here in plain text,
-- visible only to the coach (row level security) and to the Edge Function. Only calendar.google.com links are accepted.

create table if not exists public.coach_calendar (
  coach_id        uuid primary key references auth.users (id) on delete cascade,
  ical_url        text not null check (
    char_length(ical_url) <= 400
    and ical_url ~ '^https://calendar\.google\.com/calendar/ical/[^/?#[:space:]]+/(private-[A-Za-z0-9]+|public)/basic\.ics$'
  ),
  last_attempt_at timestamptz,
  last_synced_at  timestamptz,
  last_error      text check (char_length(last_error) <= 200),
  busy_count      int not null default 0,
  created_at      timestamptz not null default now()
);
alter table public.coach_calendar enable row level security;
drop policy if exists "coach_calendar: coach reads" on public.coach_calendar;
create policy "coach_calendar: coach reads" on public.coach_calendar
  for select to authenticated using ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach writes" on public.coach_calendar;
create policy "coach_calendar: coach writes" on public.coach_calendar
  for insert to authenticated with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach edits" on public.coach_calendar;
create policy "coach_calendar: coach edits" on public.coach_calendar
  for update to authenticated using ((select auth.uid()) = coach_id) with check ((select auth.uid()) = coach_id);
drop policy if exists "coach_calendar: coach deletes" on public.coach_calendar;
create policy "coach_calendar: coach deletes" on public.coach_calendar
  for delete to authenticated using ((select auth.uid()) = coach_id);

-- Busy times: written only by calendar_apply(), read only by the slot functions below.
create table if not exists public.calendar_busy (
  coach_id  uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at   timestamptz not null,
  check (ends_at > starts_at)
);
create index if not exists calendar_busy_coach on public.calendar_busy (coach_id, starts_at);
alter table public.calendar_busy enable row level security;
revoke all on public.calendar_busy from public, anon, authenticated;

-- Changing or removing the link throws away the old busy times, so nothing stale keeps blocking slots.
create or replace function public.coach_calendar_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.calendar_busy where coach_id = old.coach_id;
  if tg_op = 'DELETE' then return old; end if;
  new.last_attempt_at := null; new.last_synced_at := null; new.last_error := null; new.busy_count := 0;
  return new;
end;
$$;
revoke execute on function public.coach_calendar_reset() from public, anon, authenticated;
drop trigger if exists coach_calendar_reset_del on public.coach_calendar;
create trigger coach_calendar_reset_del before delete on public.coach_calendar for each row execute function public.coach_calendar_reset();
drop trigger if exists coach_calendar_reset_upd on public.coach_calendar;
create trigger coach_calendar_reset_upd before update of ical_url on public.coach_calendar
  for each row when (old.ical_url is distinct from new.ical_url) execute function public.coach_calendar_reset();

-- Used ONLY by the sync-calendar Edge Function (it connects as the database owner). Nobody signed in can run these.
-- calendar_claim: says whether a read is due and, if so, hands over the link and marks the attempt (so a crowd of
-- students opening the page cannot make the function hammer Google).
create or replace function public.calendar_claim(p_coach uuid, p_min_age interval)
returns table (st text, url text, zone text)
language plpgsql volatile security definer set search_path = '' as $$
declare c public.coach_calendar;
begin
  select * into c from public.coach_calendar where coach_id = p_coach for update;
  if c.coach_id is null then return query select 'none'::text, null::text, null::text; return; end if;
  if c.last_attempt_at is not null and c.last_attempt_at > now() - p_min_age then
    return query select 'fresh'::text, null::text, null::text; return;
  end if;
  update public.coach_calendar set last_attempt_at = now() where coach_id = p_coach;
  return query select 'claimed'::text, c.ical_url, coalesce((select b.timezone from public.booking_settings b where b.coach_id = p_coach), 'Asia/Kuala_Lumpur');
end;
$$;
revoke execute on function public.calendar_claim(uuid, interval) from public, anon, authenticated;

-- calendar_apply: swaps in the new busy times in one step, or records why the read failed (old times stay).
-- p_rows is a list like [{"s": "2026-12-20T02:00:00Z", "e": "2026-12-20T03:00:00Z"}].
create or replace function public.calendar_apply(p_coach uuid, p_url text, p_rows jsonb, p_error text)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if not exists (select 1 from public.coach_calendar where coach_id = p_coach and ical_url = p_url) then
    return 0; -- the link was changed or removed while we were reading it
  end if;
  if p_error is not null then
    update public.coach_calendar set last_error = left(p_error, 200) where coach_id = p_coach;
    return 0;
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Bad busy list.' using errcode = '22023';
  end if;
  delete from public.calendar_busy where coach_id = p_coach;
  insert into public.calendar_busy (coach_id, starts_at, ends_at)
    select p_coach, (r ->> 's')::timestamptz, (r ->> 'e')::timestamptz
    from jsonb_array_elements(p_rows) r
    where (r ->> 'e')::timestamptz > (r ->> 's')::timestamptz;
  get diagnostics n = row_count;
  update public.coach_calendar set last_synced_at = now(), last_error = null, busy_count = n where coach_id = p_coach;
  return n;
end;
$$;
revoke execute on function public.calendar_apply(uuid, text, jsonb, text) from public, anon, authenticated;

-- Open slots now skip busy times (this replaces the function from 008; request_booking uses it too).
create or replace function public.app_slots(p_coach uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, location text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  tz text; len int; notice int; maxd int;
begin
  select coalesce(b.timezone, 'Asia/Kuala_Lumpur'), coalesce(b.lesson_min, 60), coalesce(b.notice_hours, 12), coalesce(b.max_days, 30)
    into tz, len, notice, maxd
  from (select 1) x left join public.booking_settings b on b.coach_id = p_coach;

  return query
  with days as (
    select g::date as d from generate_series(p_from, least(p_to, p_from + 30), interval '1 day') g
  ), cand as (
    select (dd.d + a.start_time + make_interval(mins => k * len)) at time zone tz as s,
           (dd.d + a.start_time + make_interval(mins => (k + 1) * len)) at time zone tz as e,
           a.location as loc
    from days dd
    join public.coach_availability a on a.coach_id = p_coach and a.weekday = extract(dow from dd.d)::int
    cross join generate_series(0, 95) k
    where (k + 1) * len <= extract(epoch from (a.end_time - a.start_time)) / 60
  )
  select c.s, c.e, c.loc
  from cand c
  where c.s >= now() + make_interval(hours => notice)
    and c.s <= now() + make_interval(days => maxd)
    and not exists (
      select 1 from public.bookings bk
      where bk.coach_id = p_coach and bk.status in ('requested', 'confirmed') and tstzrange(bk.starts_at, bk.ends_at) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.calendar_busy cb
      where cb.coach_id = p_coach and tstzrange(cb.starts_at, cb.ends_at) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.coach_notes n
      where n.coach_id = p_coach and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
        and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(c.s, c.e)
    )
  order by c.s;
end;
$$;
revoke execute on function public.app_slots(uuid, date, date) from public, anon, authenticated;

-- Confirming is refused if the time now clashes with the calendar (this replaces the function from 009).
create or replace function public.respond_booking(p_id uuid, p_action text, p_reason text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b public.bookings;
  tz text;
  v_lesson uuid;
  v_local timestamp;
  v_pkg uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_action not in ('confirm', 'decline') then raise exception 'Action must be confirm or decline.' using errcode = '22023'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'The reason is too long (500 letters at most).' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('bookings:' || me::text, 0));
  select * into b from public.bookings where id = p_id and coach_id = me for update;
  if b.id is null then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.status <> 'requested' then raise exception 'This request was already answered (%).', b.status using errcode = 'P0001'; end if;

  if p_action = 'decline' then
    update public.bookings set status = 'declined', coach_note = coalesce(p_reason, ''), decided_at = now() where id = b.id;
    return 'declined';
  end if;

  if b.starts_at < now() then raise exception 'That time has already passed. Decline it instead.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.coach_links l where l.coach_id = me and l.student_id = b.student_id and l.status = 'approved') then
    raise exception 'This student is paused or removed. Reactivate them first.' using errcode = 'P0001';
  end if;
  select coalesce((select s.timezone from public.booking_settings s where s.coach_id = me), 'Asia/Kuala_Lumpur') into tz;
  v_local := b.starts_at at time zone tz;
  if exists (
    select 1 from public.coach_notes n
    where n.coach_id = me and n.kind = 'lesson' and n.status = 'planned' and n.lesson_time is not null
      and tstzrange((n.note_date + n.lesson_time::time) at time zone tz, (n.note_date + n.lesson_time::time + make_interval(mins => coalesce(n.duration_min, 60))) at time zone tz) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: you already have a lesson planned at that time.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.calendar_busy cb
    where cb.coach_id = me and tstzrange(cb.starts_at, cb.ends_at) && tstzrange(b.starts_at, b.ends_at)
  ) then
    raise exception 'slot_unavailable: that time now clashes with something in your Google Calendar. Decline this request, or move the event first.' using errcode = 'P0001';
  end if;

  -- The lesson counts towards the oldest package that is still running and has a lesson left
  -- (done and already-planned lessons both use a credit). No package: it is a pay-per-lesson booking.
  select p.id into v_pkg
  from public.coaching_packages p
  where p.coach_id = me and p.student_id = b.student_id and not p.closed
    and (p.expires_on is null or p.expires_on >= v_local::date)
    and p.start_date <= v_local::date
    and p.sessions > (select count(*) from public.coach_notes n where n.package_id = p.id and n.kind = 'lesson' and n.status in ('done', 'planned'))
  order by p.start_date, p.created_at
  limit 1;

  v_lesson := gen_random_uuid();
  insert into public.coach_notes (id, coach_id, student_id, kind, note_date, title, lesson_time, duration_min, status, package_id)
  values (v_lesson, me, b.student_id, 'lesson', v_local::date, left(case when b.location = '' then 'Lesson' else 'Lesson · ' || b.location end, 120),
          to_char(v_local, 'HH24:MI'), (extract(epoch from (b.ends_at - b.starts_at)) / 60)::int, 'planned', v_pkg);
  update public.bookings set status = 'confirmed', coach_note = coalesce(p_reason, ''), decided_at = now(), lesson_id = v_lesson where id = b.id;
  return 'confirmed';
end;
$$;

notify pgrst, 'reload schema';

-- ===== migrations/011_pro.sql =====
-- NGShot — Phase 13: NGShot Pro.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Pro is one year at a time, opened with a code (payment is by hand). Who has Pro:
--   owner    — listed in ng_owners: always Pro, makes the codes.
--   paid     — used a code that was sold.
--   gift     — used a free code (a tester, for example).
--   student  — an approved student of an owner: free for as long as the link is approved.
--
-- Coaching is part of Pro. A coach needs their own Pro (owner, paid or gift): a student's free Pro does
-- not open the coach's tools, or anyone could approve their friends. The students of a coach with Pro use
-- Coaching with that coach for free. The coach's side is locked here in the database, not only in the app.
-- When a coach's Pro ends nothing is deleted: it opens again when they renew.
--
-- NOTHING IS LOCKED until the first owner is named, so running this file changes nothing by itself.
-- To switch Pro on (the account id is not kept in this file):
--   insert into public.ng_owners values ('<account id>');
-- To switch it off again:  delete from public.ng_owners;

-- 1. Tables. Nobody reads or writes them directly; only the functions below do.
create table if not exists public.ng_owners (user_id uuid primary key references auth.users (id) on delete cascade);
create table if not exists public.ng_pro (
  user_id uuid primary key references auth.users (id) on delete cascade,
  kind    text not null check (kind in ('paid', 'gift')),
  until   timestamptz not null
);
create table if not exists public.ng_codes (
  code       text primary key,
  kind       text not null check (kind in ('paid', 'gift')),
  days       int not null default 365 check (days between 1 and 1000),
  note       text not null default '',
  made_at    timestamptz not null default now(),
  used_by    uuid references auth.users (id) on delete set null,
  used_at    timestamptz,
  stopped_at timestamptz
);
create table if not exists public.ng_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists ng_code_tries_user on public.ng_code_tries (user_id, at);
alter table public.ng_owners enable row level security;
alter table public.ng_pro enable row level security;
alter table public.ng_codes enable row level security;
alter table public.ng_code_tries enable row level security;
revoke all on public.ng_owners, public.ng_pro, public.ng_codes, public.ng_code_tries from public, anon, authenticated;

-- 2. Who has what.
create or replace function public.ng_is_owner(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ng_owners where user_id = u);
$$;
-- May use the coach's tools: everyone while Pro is off, then only those with their own Pro.
create or replace function public.ng_can_coach(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.ng_owners)
      or exists (select 1 from public.ng_owners where user_id = u)
      or exists (select 1 from public.ng_pro where user_id = u and until > now());
$$;
create or replace function public.ng_is_student(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l join public.ng_owners o on o.user_id = l.coach_id
    where l.student_id = u and l.status = 'approved'
  );
$$;

-- What the app asks for the signed-in person.
create or replace function public.ng_pro_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.ng_pro;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.ng_owners) then return jsonb_build_object('off', true); end if;
  select * into p from public.ng_pro where user_id = me;
  return jsonb_build_object(
    'off', false,
    'owner', public.ng_is_owner(me),
    'student', public.ng_is_student(me),
    'kind', p.kind,
    'until', p.until
  );
end;
$$;

-- 3. Codes. A code works once; a second code adds its days to the end. Ten wrong codes an hour at most.
create or replace function public.ng_redeem(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.ng_codes;
  k text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ng_redeem:' || me::text, 0));
  delete from public.ng_code_tries where user_id = me and at < now() - interval '1 hour';
  if (select count(*) from public.ng_code_tries where user_id = me) >= 10 then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  select * into c from public.ng_codes where replace(code, '-', '') = k for update;
  if c.code is null or c.stopped_at is not null then
    insert into public.ng_code_tries (user_id) values (me);
    return jsonb_build_object('ok', false, 'why', 'wrong');
  end if;
  if c.used_at is not null then
    return jsonb_build_object('ok', false, 'why', case when c.used_by = me then 'yours' else 'used' end);
  end if;
  update public.ng_codes set used_by = me, used_at = now() where code = c.code;
  insert into public.ng_pro as p (user_id, kind, until) values (me, c.kind, now() + c.days * interval '1 day')
  on conflict (user_id) do update set
    kind = case when p.kind = 'paid' and p.until > now() then 'paid' else excluded.kind end,
    until = greatest(p.until, now()) + c.days * interval '1 day';
  return jsonb_build_object('ok', true) || public.ng_pro_status();
end;
$$;

-- The owner's page.
create or replace function public.ng_make_code(p_kind text, p_note text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  k text := '';
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop
    k := k || case when i in (4, 8) then '-' else '' end || substr(a, get_byte(b, i) % 32 + 1, 1);
  end loop;
  insert into public.ng_codes (code, kind, note) values (k, p_kind, left(btrim(coalesce(p_note, '')), 80));
  return k;
end;
$$;
create or replace function public.ng_list_codes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'note', c.note, 'made', c.made_at,
      'used', c.used_at, 'stopped', c.stopped_at, 'email', u.email, 'until', p.until) order by c.made_at desc)
    from (select * from public.ng_codes order by made_at desc limit 500) c
    left join auth.users u on u.id = c.used_by
    left join public.ng_pro p on p.user_id = c.used_by
  ), '[]'::jsonb);
end;
$$;
-- An unused code stops working. For a used one its days are taken off again (a refund).
create or replace function public.ng_stop_code(p_code text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare c public.ng_codes;
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  update public.ng_codes set stopped_at = now() where code = p_code and stopped_at is null returning * into c;
  if c.code is null then return false; end if;
  if c.used_by is not null then
    update public.ng_pro set until = until - c.days * interval '1 day' where user_id = c.used_by;
  end if;
  return true;
end;
$$;

-- 4. The lock on the coach's side. Every rule that lets a coach read or write a student's things
--    (profiles, rounds, lessons, packages, drills, assessments, videos, payments) asks this function.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student and l.status = 'approved'
  ) and public.ng_can_coach((select auth.uid()));
$$;

-- No new coach code, request, approval, booking or confirmed lesson without the coach's Pro.
-- Declining, pausing, cancelling and ending a link always work.
create or replace function public.ng_coach_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.ng_can_coach(new.coach_id) then return new; end if;
  if tg_table_name = 'coach_links' and tg_op = 'UPDATE' and to_jsonb(new) ->> 'status' <> 'approved' then return new; end if;
  if tg_table_name = 'bookings' and tg_op = 'UPDATE' and to_jsonb(new) ->> 'status' <> 'confirmed' then return new; end if;
  if auth.uid() = new.coach_id then
    raise exception 'Coaching needs NGShot Pro.' using errcode = 'P0001';
  end if;
  raise exception 'This coach does not have NGShot Pro at the moment. Ask your coach.' using errcode = 'P0001';
end;
$$;
drop trigger if exists ng_coach_lock on public.coach_codes;
create trigger ng_coach_lock before insert or update on public.coach_codes for each row execute function public.ng_coach_lock();
drop trigger if exists ng_coach_lock on public.coach_links;
create trigger ng_coach_lock before insert or update on public.coach_links for each row execute function public.ng_coach_lock();
drop trigger if exists ng_coach_lock on public.bookings;
create trigger ng_coach_lock before insert or update on public.bookings for each row execute function public.ng_coach_lock();

revoke execute on function public.ng_is_owner(uuid), public.ng_can_coach(uuid), public.ng_is_student(uuid), public.ng_pro_status(), public.ng_redeem(text),
  public.ng_make_code(text, text), public.ng_list_codes(), public.ng_stop_code(text), public.ng_coach_lock() from public, anon, authenticated;
grant execute on function public.ng_pro_status(), public.ng_redeem(text), public.ng_make_code(text, text), public.ng_list_codes(), public.ng_stop_code(text) to authenticated;

-- ===== migrations/012_pro_receipts.sql =====
-- NGShot — Phase 14: a receipt for every NGShot Pro payment.
-- Run once in Supabase after 011_pro.sql: SQL Editor → New query → paste → Run. Safe to run again.
--
-- A paid code gets a receipt number, the amount and the name to print when it is made. The buyer sees the
-- receipt once they have used the code, the owner at any time. A free code has none.

alter table public.ng_codes
  add column if not exists no int unique,
  add column if not exists amount numeric(10, 2) check (amount >= 0),
  add column if not exists payer text;
create sequence if not exists public.ng_receipt_no;
revoke all on sequence public.ng_receipt_no from public, anon, authenticated;
-- Paid codes from before there were receipts (RM 49 each). Their name was typed as "only you see this", so it is not printed.
update public.ng_codes c set amount = 49, no = x.no
  from (select code, nextval('public.ng_receipt_no') no
        from (select code from public.ng_codes where kind = 'paid' and no is null and stopped_at is null order by made_at) o) x
  where c.code = x.code;

drop function if exists public.ng_make_code(text, text);
create or replace function public.ng_make_code(p_kind text, p_note text default '', p_amount numeric default 49)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  k text := '';
  who text := left(btrim(coalesce(p_note, '')), 80);
  paid boolean := coalesce(p_kind, '') = 'paid';
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop
    k := k || case when i in (4, 8) then '-' else '' end || substr(a, get_byte(b, i) % 32 + 1, 1);
  end loop;
  insert into public.ng_codes (code, kind, note, no, amount, payer) values (k, p_kind, who,
    case when paid then nextval('public.ng_receipt_no') end,
    case when paid then coalesce(p_amount, 49) end,
    case when paid then nullif(who, '') end);
  return k;
end;
$$;

create or replace function public.ng_list_codes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'note', c.note, 'made', c.made_at,
      'used', c.used_at, 'stopped', c.stopped_at, 'email', u.email, 'until', p.until,
      'no', c.no, 'amount', c.amount, 'payer', c.payer, 'days', c.days) order by c.made_at desc)
    from (select * from public.ng_codes order by made_at desc limit 500) c
    left join auth.users u on u.id = c.used_by
    left join public.ng_pro p on p.user_id = c.used_by
  ), '[]'::jsonb);
end;
$$;

-- The receipts of the person signed in: only codes they used themselves, newest first.
create or replace function public.ng_receipts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'no', c.no, 'amount', c.amount, 'payer', c.payer,
    'email', u.email, 'made', c.made_at, 'stopped', c.stopped_at, 'days', c.days) order by c.used_at desc), '[]'::jsonb)
  from public.ng_codes c join auth.users u on u.id = c.used_by
  where c.used_by = auth.uid() and c.no is not null;
$$;

revoke execute on function public.ng_make_code(text, text, numeric), public.ng_receipts() from public, anon, authenticated;
grant execute on function public.ng_make_code(text, text, numeric), public.ng_receipts() to authenticated;

-- ===== migrations/013_shared_maps.sql =====
-- NGShot — Phase 21: a coach shares a course map with their students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- The coach's app sends a copy of the map only: holes, pars, stroke indexes, lines, greens, bunkers and water.
-- No rounds, no scores, no tees. An approved student of that coach can read it; nobody else can.
-- The student's app puts it into the student's own courses, so it stays there when sharing or the link ends.

create table if not exists public.shared_maps (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references auth.users (id) on delete cascade,
  course_id  uuid not null,                  -- the course as saved by the coach
  hash       text not null check (char_length(hash) <= 40),
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  unique (coach_id, course_id),
  check (octet_length(data::text) < 2000000)
);
alter table public.shared_maps enable row level security;

-- True when `coach` coaches the signed-in person right now, and has Pro.
create or replace function public.is_my_coach(coach uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = coach and l.student_id = (select auth.uid()) and l.status = 'approved'
  ) and public.ng_can_coach(coach);
$$;

drop policy if exists "shared_maps: read own and coach's" on public.shared_maps;
create policy "shared_maps: read own and coach's" on public.shared_maps
  for select to authenticated using ((select auth.uid()) = coach_id or public.is_my_coach(coach_id));
drop policy if exists "shared_maps: stop own" on public.shared_maps;
create policy "shared_maps: stop own" on public.shared_maps
  for delete to authenticated using ((select auth.uid()) = coach_id);
-- No insert or update rule: maps are written only by share_map().

-- The coach shares a map, or sends its newest version. Gives back how many students can read it now.
create or replace function public.share_map(p_course uuid, p_hash text, p_data jsonb)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not public.ng_can_coach(me) then raise exception 'Coaching needs NGShot Pro.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.shared_maps where coach_id = me and course_id = p_course)
     and (select count(*) from public.shared_maps where coach_id = me) >= 100 then
    raise exception 'You can share 100 course maps. Stop sharing one first.' using errcode = 'P0001';
  end if;
  insert into public.shared_maps as s (coach_id, course_id, hash, data) values (me, p_course, p_hash, p_data)
  on conflict (coach_id, course_id) do update set hash = excluded.hash, data = excluded.data, updated_at = clock_timestamp()
    where s.hash is distinct from excluded.hash;
  return (select count(*) from public.coach_links where coach_id = me and status = 'approved');
end;
$$;

-- One small question at every sync: what do I share, and what do my coaches share with me? The maps themselves are
-- read only when they are new. `as` is the id a student's copy gets, the same on each of the student's devices.
create or replace function public.map_news()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mine', coalesce((select jsonb_agg(jsonb_build_object('course', s.course_id, 'hash', s.hash)) from public.shared_maps s where s.coach_id = auth.uid()), '[]'::jsonb),
    'students', (select count(*) from public.coach_links l where l.coach_id = auth.uid() and l.status = 'approved'),
    'coach', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'at', s.updated_at, 'osm', s.data -> 'osm', 'by', coalesce(p.full_name, ''),
        'as', md5(s.id::text || auth.uid()::text)::uuid) order by s.updated_at)
      from public.shared_maps s left join public.profiles p on p.id = s.coach_id
      where s.coach_id <> auth.uid() and public.is_my_coach(s.coach_id)
    ), '[]'::jsonb)
  );
$$;

revoke all on public.shared_maps from public, anon, authenticated;
grant select, delete on public.shared_maps to authenticated;
revoke execute on function public.is_my_coach(uuid), public.share_map(uuid, text, jsonb), public.map_news() from public, anon, authenticated;
grant execute on function public.is_my_coach(uuid), public.share_map(uuid, text, jsonb), public.map_news() to authenticated;

-- ===== grants =====
-- Signed-in users can reach the tables; the row rules above (RLS) still decide which rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.rounds, public.courses,
  public.coach_codes, public.coach_links, public.coach_notes,
  public.coaching_packages, public.player_assessments, public.practice_drills
  to authenticated;
grant select, insert, delete on public.practice_logs to authenticated;
grant select, insert, update, delete on public.booking_settings, public.coach_availability to authenticated;
grant select on public.bookings to authenticated;
grant select, insert, update, delete on public.coach_calendar to authenticated;
grant select, insert, update on public.payments to authenticated;

-- ===== tell the API about the new tables =====
notify pgrst, 'reload schema';

-- ===== check =====
select table_name from information_schema.tables
where table_schema = 'public'
  and table_name in ('profiles','rounds','courses','coach_codes','coach_links','coach_notes',
                     'coaching_packages','player_assessments','practice_drills','practice_logs',
                     'booking_settings','coach_availability','bookings','payments','coach_calendar','shared_maps')
order by table_name;
