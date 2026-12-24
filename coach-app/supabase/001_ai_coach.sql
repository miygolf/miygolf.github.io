-- IQBAL YUSOFF – PERSONAL GOLF COACH: AI swing coach.
-- Run in the SAME Supabase project as NGShot (it uses NGShot's accounts, coach code and approval):
-- SQL Editor → New query → paste everything → Run. Safe to run again. Nothing of NGShot's is changed.

do $$ begin
  if to_regprocedure('public.is_coach_of(uuid)') is null or to_regprocedure('public.coach_clients()') is null then
    raise exception 'Run this in the NGShot project, after its own setup (migrations 001 to 007).';
  end if;
end $$;

-- 1. The golfer's own golf profile.
create table if not exists public.swing_profiles (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  level      text not null default 'beginner' check (level in ('beginner', 'intermediate', 'advanced', 'pro')),
  mobility   text not null default 'normal' check (mobility in ('normal', 'limited')),
  miss       text check (miss in ('fat', 'thin', 'slice', 'hook', 'push', 'pull', 'short')),
  goal       text not null default '' check (char_length(goal) <= 300),
  share      boolean not null default false,           -- the player switched on saving and sharing with the coach
  updated_at timestamptz not null default now()
);

-- 2. One row per analysed swing. The pictures are in the private "swing-media" bucket.
create table if not exists public.swing_analyses (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  swung_at     timestamptz not null default now(),
  view         text not null check (view in ('face', 'line')),
  club         text not null check (club in ('driver', 'wood', 'hybrid', 'iron', 'wedge', 'putter')),
  score        int check (score between 0 and 100),    -- empty = not enough evidence for a score
  confidence   numeric(3,2) not null default 0 check (confidence between 0 and 1),
  report       jsonb not null check (pg_column_size(report) < 60000),
  anchors      jsonb not null check (pg_column_size(anchors) < 2000),
  drawings     jsonb not null default '[]'::jsonb check (pg_column_size(drawings) < 60000),
  note         text not null default '' check (char_length(note) <= 1000),
  media_path   text not null,
  shared       boolean not null default false,
  review_asked_at timestamptz,
  reviewed_at  timestamptz,                            -- set by the server when the coach publishes
  created_at   timestamptz not null default now()
);
create index if not exists swing_analyses_user on public.swing_analyses (user_id, swung_at desc);

-- 3. The coach's review. The player sees it only once it is published.
create table if not exists public.swing_reviews (
  analysis_id   uuid not null references public.swing_analyses (id) on delete cascade,
  coach_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id    uuid not null references auth.users (id) on delete cascade,
  published     boolean not null default false,
  verdict       text not null default 'agree' check (verdict in ('agree', 'adjusted')),
  focus         text not null default '' check (char_length(focus) <= 40),      -- fault id the coach puts first
  hidden_faults text[] not null default '{}' check (cardinality(hidden_faults) <= 30),
  advice        jsonb not null default '{}'::jsonb check (pg_column_size(advice) < 20000),  -- fault id → coach's own words
  comment       text not null default '' check (char_length(comment) <= 4000),
  drawings      jsonb not null default '[]'::jsonb check (pg_column_size(drawings) < 60000),
  coach_name    text not null default '',              -- filled in by the server
  updated_at    timestamptz not null default now(),
  primary key (analysis_id, coach_id)
);
create index if not exists swing_reviews_student on public.swing_reviews (student_id);

-- 4. Training programmes and the drills inside them (or given on their own).
create table if not exists public.swing_programmes (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id uuid not null references auth.users (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  goal       text not null default '' check (char_length(goal) <= 1000),
  weeks      int not null default 4 check (weeks between 1 and 52),
  starts_on  date not null default current_date,
  status     text not null default 'active' check (status in ('active', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists swing_programmes_student on public.swing_programmes (student_id, status);

create table if not exists public.swing_assignments (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  student_id   uuid not null references auth.users (id) on delete cascade,
  programme_id uuid references public.swing_programmes (id) on delete cascade,
  analysis_id  uuid references public.swing_analyses (id) on delete set null,
  drill        text not null check (char_length(drill) between 1 and 40),
  note         text not null default '' check (char_length(note) <= 1000),
  reps         text not null default '' check (char_length(reps) <= 120),
  per_week     int not null default 3 check (per_week between 1 and 14),
  status       text not null default 'active' check (status in ('active', 'done')),
  created_at   timestamptz not null default now()
);
create index if not exists swing_assignments_student on public.swing_assignments (student_id, status);

-- 5. Practice log, written by the player.
create table if not exists public.swing_practice (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  drill         text not null check (char_length(drill) between 1 and 40),
  assignment_id uuid references public.swing_assignments (id) on delete set null,
  done_on       date not null default current_date,
  feel          int check (feel between 1 and 5),
  note          text not null default '' check (char_length(note) <= 500),
  created_at    timestamptz not null default now()
);
create index if not exists swing_practice_user on public.swing_practice (user_id, done_on desc);

-- 6. The optional second look by an AI vision model (Edge Function swing-insight). Only the server writes here.
create table if not exists public.swing_insights (
  analysis_id uuid primary key references public.swing_analyses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  status      text not null check (status in ('working', 'done', 'failed')),
  model       text not null default '',
  output      jsonb,
  tries       int not null default 1,
  asked_at    timestamptz not null default now()
);
create table if not exists public.swing_insight_uses (
  id      bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  used_at timestamptz not null default now()
);
create index if not exists swing_insight_uses_user on public.swing_insight_uses (user_id, used_at desc);

-- 7. Who may do what.
alter table public.swing_profiles     enable row level security;
alter table public.swing_analyses     enable row level security;
alter table public.swing_reviews      enable row level security;
alter table public.swing_programmes   enable row level security;
alter table public.swing_assignments  enable row level security;
alter table public.swing_practice     enable row level security;
alter table public.swing_insights     enable row level security;
alter table public.swing_insight_uses enable row level security;   -- no policies: the app never touches it

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename like 'swing\_%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "own profile" on public.swing_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "coach reads profile" on public.swing_profiles for select to authenticated using (public.is_coach_of(user_id));

create policy "own swings" on public.swing_analyses for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and media_path = user_id::text || '/' || id::text || '.swing');
create policy "coach reads shared swings" on public.swing_analyses for select to authenticated
  using (shared and public.is_coach_of(user_id));

create policy "player reads published review" on public.swing_reviews for select to authenticated
  using (student_id = (select auth.uid()) and published);
create policy "coach reads own reviews" on public.swing_reviews for select to authenticated
  using (coach_id = (select auth.uid()) and public.is_coach_of(student_id));
create policy "coach writes review" on public.swing_reviews for insert to authenticated
  with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id)
    and exists (select 1 from public.swing_analyses a where a.id = analysis_id and a.user_id = student_id and a.shared));
create policy "coach edits review" on public.swing_reviews for update to authenticated
  using (coach_id = (select auth.uid()) and public.is_coach_of(student_id))
  with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id)
    and exists (select 1 from public.swing_analyses a where a.id = analysis_id and a.user_id = student_id));
create policy "coach deletes review" on public.swing_reviews for delete to authenticated using (coach_id = (select auth.uid()));

create policy "read programmes" on public.swing_programmes for select to authenticated
  using (student_id = (select auth.uid()) or (coach_id = (select auth.uid()) and public.is_coach_of(student_id)));
create policy "coach adds programmes" on public.swing_programmes for insert to authenticated
  with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id));
create policy "coach edits programmes" on public.swing_programmes for update to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id));
create policy "coach deletes programmes" on public.swing_programmes for delete to authenticated using (coach_id = (select auth.uid()));

create policy "read assignments" on public.swing_assignments for select to authenticated
  using (student_id = (select auth.uid()) or (coach_id = (select auth.uid()) and public.is_coach_of(student_id)));
create policy "coach adds assignments" on public.swing_assignments for insert to authenticated
  with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id)
    and (programme_id is null or exists (select 1 from public.swing_programmes p where p.id = programme_id and p.coach_id = (select auth.uid()) and p.student_id = swing_assignments.student_id)));
create policy "coach edits assignments" on public.swing_assignments for update to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and public.is_coach_of(student_id)
    and (programme_id is null or exists (select 1 from public.swing_programmes p where p.id = programme_id and p.coach_id = (select auth.uid()) and p.student_id = swing_assignments.student_id)));
create policy "coach deletes assignments" on public.swing_assignments for delete to authenticated using (coach_id = (select auth.uid()));

create policy "own practice" on public.swing_practice for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "coach reads practice" on public.swing_practice for select to authenticated using (public.is_coach_of(user_id));

create policy "own insights" on public.swing_insights for select to authenticated using (user_id = (select auth.uid()));
create policy "coach reads insights" on public.swing_insights for select to authenticated
  using (public.is_coach_of(user_id) and exists (select 1 from public.swing_analyses a where a.id = analysis_id and a.shared));

revoke all on public.swing_profiles, public.swing_analyses, public.swing_reviews, public.swing_programmes, public.swing_assignments,
  public.swing_practice, public.swing_insights, public.swing_insight_uses from anon, authenticated;
grant select, insert, update, delete on public.swing_profiles, public.swing_analyses, public.swing_reviews, public.swing_programmes,
  public.swing_assignments, public.swing_practice to authenticated;
grant select on public.swing_insights to authenticated;
grant all on public.swing_insights, public.swing_insight_uses to service_role;

-- 8. Server-side rules the app cannot get around.
create or replace function public.swing_analyses_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.reviewed_at := null; new.created_at := now();
    if (select count(*) from public.swing_analyses a where a.user_id = new.user_id and a.created_at > now() - interval '1 day') >= 30 then
      raise exception 'Daily limit reached: 30 swings. Try again tomorrow.' using errcode = 'P0001';
    end if;
  elsif pg_trigger_depth() = 1 then            -- a person, not the review trigger below
    new.reviewed_at := old.reviewed_at; new.created_at := old.created_at; new.user_id := old.user_id; new.media_path := old.media_path;
  end if;
  return new;
end $$;
drop trigger if exists swing_analyses_guard on public.swing_analyses;
create trigger swing_analyses_guard before insert or update on public.swing_analyses for each row execute function public.swing_analyses_guard();

create or replace function public.swing_reviews_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.coach_name := coalesce((select p.full_name from public.profiles p where p.id = new.coach_id), '');
  if tg_op = 'UPDATE' then new.student_id := old.student_id; new.analysis_id := old.analysis_id; new.coach_id := old.coach_id; end if;
  return new;
end $$;
drop trigger if exists swing_reviews_fill on public.swing_reviews;
create trigger swing_reviews_fill before insert or update on public.swing_reviews for each row execute function public.swing_reviews_fill();

create or replace function public.swing_reviews_mark()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.swing_analyses set reviewed_at = case when new.published then now() else null end where id = new.analysis_id;
  return null;
end $$;
drop trigger if exists swing_reviews_mark on public.swing_reviews;
create trigger swing_reviews_mark after insert or update of published on public.swing_reviews for each row execute function public.swing_reviews_mark();
revoke execute on function public.swing_analyses_guard(), public.swing_reviews_fill(), public.swing_reviews_mark() from public, anon, authenticated;

-- A second look: at most 5 a day per player. Called by the Edge Function as the player.
create or replace function public.swing_insight_claim(p_analysis uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); cur record;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.swing_analyses a where a.id = p_analysis and a.user_id = me) then
    raise exception 'That swing is not yours.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('swing_insight' || me::text));
  select * into cur from public.swing_insights i where i.analysis_id = p_analysis;
  if cur.status = 'done' then return 'done'; end if;
  if cur.status = 'working' and cur.asked_at > now() - interval '3 minutes' then return 'working'; end if;
  if (select count(*) from public.swing_insight_uses u where u.user_id = me and u.used_at > now() - interval '1 day') >= 5 then return 'limit'; end if;
  insert into public.swing_insight_uses (user_id) values (me);
  insert into public.swing_insights (analysis_id, user_id, status) values (p_analysis, me, 'working')
    on conflict (analysis_id) do update set status = 'working', asked_at = now(), tries = public.swing_insights.tries + 1;
  return 'go';
end $$;
revoke execute on function public.swing_insight_claim(uuid) from public, anon;
grant execute on function public.swing_insight_claim(uuid) to authenticated;

-- 9. Private storage. One folder per player: <player id>/<swing id>.swing, at most 12 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('swing-media', 'swing-media', false, 12582912, array['application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.swing_media_readable(path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select split_part(coalesce(path, ''), '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.swing_analyses a where a.media_path = path and a.shared and public.is_coach_of(a.user_id));
$$;
-- Own folder only, at most 40 files a day and 250 MB in all.
create or replace function public.swing_media_writable(path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select path ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}\.swing$')
    and (select count(*) filter (where o.created_at > now() - interval '1 day') < 40 and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 250000000
         from storage.objects o where o.bucket_id = 'swing-media' and o.name like (select auth.uid())::text || '/%');
$$;
revoke execute on function public.swing_media_readable(text), public.swing_media_writable(text) from public, anon;
grant execute on function public.swing_media_readable(text), public.swing_media_writable(text) to authenticated;

drop policy if exists "swing-media: read" on storage.objects;
create policy "swing-media: read" on storage.objects for select to authenticated using (bucket_id = 'swing-media' and public.swing_media_readable(name));
drop policy if exists "swing-media: upload" on storage.objects;
create policy "swing-media: upload" on storage.objects for insert to authenticated with check (bucket_id = 'swing-media' and public.swing_media_writable(name));
drop policy if exists "swing-media: delete own" on storage.objects;
create policy "swing-media: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'swing-media' and split_part(name, '/', 1) = (select auth.uid())::text);

notify pgrst, 'reload schema';

-- Check: you should see 8 rows.
select table_name from information_schema.tables where table_schema = 'public' and table_name like 'swing\_%' order by 1;
