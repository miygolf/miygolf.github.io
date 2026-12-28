-- Automatic capture for Nusa Planner: an inbox for payment notifications, filled by an iPhone Shortcut or an Android app.
-- Run once in the planner's Supabase project, then run supabase_pro.sql (always in this order: running this one again takes the Pro lock off until supabase_pro.sql is run again).
create table if not exists public.planner_capture_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hash bytea not null unique,
  made_at timestamptz not null default now());
create table if not exists public.planner_captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null default '',
  body text not null,
  at timestamptz not null default now());
create index if not exists planner_captures_user on public.planner_captures (user_id, at desc);
alter table public.planner_capture_keys enable row level security;
alter table public.planner_captures enable row level security;
revoke all on public.planner_capture_keys, public.planner_captures from anon, authenticated;
grant select on public.planner_captures to authenticated;
drop policy if exists "own captures" on public.planner_captures;
create policy "own captures" on public.planner_captures for select to authenticated using (user_id = (select auth.uid()));

-- a new private key for the signed-in person; the old one stops working. Only its fingerprint is kept.
create or replace function public.planner_new_capture_key() returns text
language plpgsql security definer set search_path = '' as $$
declare k text := 'nc_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.planner_capture_keys (user_id, hash) values (auth.uid(), sha256(convert_to(k, 'UTF8')))
  on conflict (user_id) do update set hash = excluded.hash, made_at = now();
  return k;
end $$;

-- what the Shortcut calls. It can only add to the inbox, and only keeps messages that name an amount of money.
create or replace function public.planner_capture(p_key text, p_text text, p_app text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid; t text := left(btrim(coalesce(p_text, '')), 600);
begin
  select user_id into u from public.planner_capture_keys where hash = sha256(convert_to(coalesce(p_key, ''), 'UTF8'));
  if u is null then raise exception 'Unknown key'; end if;
  if t !~* '(rm|myr) ?[0-9]' or t ~* '\m(otp|tac)\M' then return 'skipped'; end if;
  delete from public.planner_captures where user_id = u and at < now() - interval '60 days';
  if exists (select 1 from public.planner_captures where user_id = u and body = t and at > now() - interval '30 seconds') then return 'twice'; end if;
  if (select count(*) from public.planner_captures where user_id = u) >= 2000 then return 'full'; end if;
  insert into public.planner_captures (user_id, app, body) values (u, left(coalesce(p_app, ''), 60), t);
  return 'ok';
end $$;
revoke all on function public.planner_new_capture_key(), public.planner_capture(text, text, text) from public, anon, authenticated;
grant execute on function public.planner_new_capture_key() to authenticated;
grant execute on function public.planner_capture(text, text, text) to anon, authenticated;
