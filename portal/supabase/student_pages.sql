-- Student pages (miygolf.github.io/student/#<id>): a private link where a student sees their own sessions, next lessons and notes.
-- The coach's portal writes one row per student; a student opens it without an account, so the long random id is the key.
-- Run after planner/supabase_pro.sql and planner/supabase_mfa.sql (planner_is_owner, planner_mfa_ok). Safe to run again.
--
-- Only the academy's own account (planner_owners) may publish. Anyone can make an account on this project, and without that rule
-- a stranger could put up a page under MIY Golf's name that asks for money.
--
-- To take it out again:  drop function public.portal_page(text); drop table public.portal_pages; drop function public.portal_pages_mine(), public.portal_pages_touch();

create table if not exists public.portal_pages (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),            -- 132 random bits
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  h text not null default '' check (length(h) <= 64),                 -- fingerprint: the portal sends only the pages that changed
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 60000),
  updated_at timestamptz not null default now()
);
create index if not exists portal_pages_owner on public.portal_pages (owner);

create or replace function public.portal_pages_touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); return new; end $$;
revoke all on function public.portal_pages_touch() from public, anon, authenticated;
drop trigger if exists portal_pages_touch on public.portal_pages;
create trigger portal_pages_touch before insert or update on public.portal_pages for each row execute function public.portal_pages_touch();

-- planner_is_owner itself is not open to signed-in users; this only ever answers about the caller
create or replace function public.portal_pages_mine() returns boolean language sql stable security definer set search_path = '' as
$$ select auth.uid() is not null and public.planner_is_owner(auth.uid()) $$;
revoke all on function public.portal_pages_mine() from public, anon;
grant execute on function public.portal_pages_mine() to authenticated;

alter table public.portal_pages enable row level security;
revoke all on public.portal_pages from anon, authenticated;
grant select, insert, update, delete on public.portal_pages to authenticated;
drop policy if exists portal_pages_own on public.portal_pages;
create policy portal_pages_own on public.portal_pages for all to authenticated
  using (owner = (select auth.uid()) and (select public.planner_mfa_ok()))
  with check (owner = (select auth.uid()) and (select public.portal_pages_mine()));

-- what a student's phone asks for: one page, only with its full id. There is no way to list pages.
create or replace function public.portal_page(p_id text) returns jsonb language sql stable security definer set search_path = '' as
$$ select body || jsonb_build_object('at', updated_at) from public.portal_pages where id = p_id $$;
revoke all on function public.portal_page(text) from public;
grant execute on function public.portal_page(text) to anon, authenticated;
notify pgrst, 'reload schema';
