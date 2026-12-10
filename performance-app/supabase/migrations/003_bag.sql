-- MIY Golf Performance — Phase 3: the player's bag (clubs and their distances).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- The bag is part of the player's own profile row, so the existing
-- "own profile only" security rules already protect it.

alter table public.profiles add column if not exists bag jsonb;

alter table public.profiles drop constraint if exists profiles_bag_size;
alter table public.profiles add constraint profiles_bag_size
  check (bag is null or (jsonb_typeof(bag) = 'array' and jsonb_array_length(bag) <= 60));
