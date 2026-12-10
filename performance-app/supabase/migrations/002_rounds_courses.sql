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
