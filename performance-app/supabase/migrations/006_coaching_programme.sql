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

notify pgrst, 'reload schema';

-- Check: you should see 4 rows.
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('coaching_packages', 'player_assessments', 'practice_drills', 'practice_logs')
order by table_name;
