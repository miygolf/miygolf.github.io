-- MIY Golf Performance: full database setup in ONE paste.
-- Supabase -> SQL Editor -> New query -> paste all of this -> Run.
-- Safe to run again: every step checks first. It is the 4 files in migrations/, in order,
-- plus table grants (needed when "expose new tables" is off) and a schema reload.
-- The last result lists the tables: you should see 6 rows.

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

-- ===== grants =====
-- Signed-in users can reach the tables; the row rules above (RLS) still decide which rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.rounds, public.courses,
  public.coach_codes, public.coach_links, public.coach_notes
  to authenticated;

-- ===== tell the API about the new tables =====
notify pgrst, 'reload schema';

-- ===== check =====
select table_name from information_schema.tables
where table_schema = 'public'
  and table_name in ('profiles','rounds','courses','coach_codes','coach_links','coach_notes')
order by table_name;
