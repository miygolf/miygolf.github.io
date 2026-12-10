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
