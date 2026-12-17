-- Phase 1: identity, roles, approval workflow, audit log, rate limiting.
-- Single-coach portal: exactly one coach, any number of privately approved clients.

create schema if not exists app_private;
grant usage on schema app_private to authenticated, service_role;

create type public.user_role as enum ('coach', 'client');
create type public.account_status as enum ('pending', 'active', 'rejected', 'suspended');
create type public.experience_level as enum ('beginner', 'intermediate', 'advanced', 'competitive');

create or replace function app_private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'client',
  status public.account_status not null default 'pending',
  full_name text not null check (char_length(full_name) between 1 and 120),
  email text not null check (char_length(email) <= 254),
  phone text check (phone is null or phone ~ '^\+?[0-9][0-9 \-]{6,18}$'),
  avatar_path text check (avatar_path is null or char_length(avatar_path) <= 300),
  experience_level public.experience_level,
  handicap numeric(3, 1) check (handicap is null or handicap between -10 and 54),
  goals text check (goals is null or char_length(goals) <= 2000),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The coach account is always active; only clients go through approval.
  constraint coach_always_active check (role <> 'coach' or status = 'active')
);
-- Exactly one coach can ever exist (private single-coach platform).
create unique index profiles_single_coach on public.profiles ((role)) where role = 'coach';
create index profiles_status_idx on public.profiles (status, created_at desc);
create index profiles_name_idx on public.profiles (lower(full_name));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function app_private.set_updated_at();

-- ----------------------------------------------------------- role helpers
-- SECURITY DEFINER so policies on other tables can call them without recursing into profiles' own RLS.
create or replace function app_private.is_coach() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'coach' and p.status = 'active')
$$;
create or replace function app_private.is_active_client() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'client' and p.status = 'active')
$$;
revoke all on function app_private.is_coach(), app_private.is_active_client() from public;
grant execute on function app_private.is_coach(), app_private.is_active_client() to authenticated, service_role;

-- ------------------------------------------------- new sign-ups => pending client
-- Whatever the sign-up request says, the new profile is a PENDING CLIENT.
-- Role metadata supplied by the browser is ignored on purpose.
create or replace function app_private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  v_phone text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone', '')), '');
begin
  if v_name is null then v_name := split_part(coalesce(new.email, 'Client'), '@', 1); end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9][0-9 \-]{6,18}$' then v_phone := null; end if;
  insert into public.profiles (id, role, status, full_name, email, phone)
  values (new.id, 'client', 'pending', left(v_name, 120), coalesce(new.email, ''), v_phone);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app_private.handle_new_user();

-- ------------------------------------------------------- privilege-escalation guard
-- Defence in depth on top of column privileges: role, status and approval
-- fields can only be changed by the database owner / service role (server-side
-- code), or inside the coach RPCs below (which run as the owner).
create or replace function app_private.profiles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then return new; end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.email is distinct from old.email
     or new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by
     or new.status_changed_at is distinct from old.status_changed_at then
    raise exception 'role, status and approval fields cannot be changed directly' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function app_private.profiles_guard();

-- Keep profile e-mail in step with the sign-in e-mail.
create or replace function app_private.sync_profile_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = coalesce(new.email, '') where id = new.id;
  end if;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function app_private.sync_profile_email();

-- ------------------------------------------------------------------ audit log
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text not null check (char_length(entity_type) <= 60),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_logs_created_idx on public.activity_logs (created_at desc);
create index activity_logs_entity_idx on public.activity_logs (entity_type, entity_id);

-- Written only by trusted database functions; never directly by a browser session.
create or replace function app_private.log_activity(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb))
$$;
revoke all on function app_private.log_activity(text, text, uuid, jsonb) from public;
grant execute on function app_private.log_activity(text, text, uuid, jsonb) to service_role;

-- ------------------------------------------------------------- approval workflow
-- approve (pending->active), reject (pending->rejected), suspend (active->suspended),
-- reactivate (suspended->active), and approve a previously rejected client (rejected->active).
create or replace function public.coach_set_client_status(p_client uuid, p_status public.account_status)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old public.account_status;
  v_role public.user_role;
begin
  if not app_private.is_coach() then
    raise exception 'only the coach can change client status' using errcode = '42501';
  end if;
  select status, role into v_old, v_role from public.profiles where id = p_client for update;
  if not found then raise exception 'client not found' using errcode = 'P0002'; end if;
  if v_role <> 'client' then raise exception 'not allowed: target is not a client' using errcode = '42501'; end if;
  if v_old = p_status then return; end if; -- idempotent
  if not ((v_old = 'pending' and p_status in ('active', 'rejected'))
       or (v_old = 'active' and p_status = 'suspended')
       or (v_old = 'suspended' and p_status = 'active')
       or (v_old = 'rejected' and p_status = 'active')) then
    raise exception 'not allowed: % -> %', v_old, p_status using errcode = '22023';
  end if;

  update public.profiles
     set status = p_status,
         status_changed_at = now(),
         approved_at = case when p_status = 'active' and approved_at is null then now() else approved_at end,
         approved_by = case when p_status = 'active' and approved_by is null then auth.uid() else approved_by end
   where id = p_client;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'client.status_changed', 'profile', p_client, jsonb_build_object('from', v_old, 'to', p_status));
end $$;
revoke all on function public.coach_set_client_status(uuid, public.account_status) from public, anon;
grant execute on function public.coach_set_client_status(uuid, public.account_status) to authenticated;

-- Make an existing account THE coach. Not callable through the API: run it once
-- from the Supabase SQL editor (see README). Refuses if a coach already exists.
create or replace function app_private.promote_to_coach(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if exists (select 1 from public.profiles where role = 'coach') then
    raise exception 'a coach account already exists';
  end if;
  select id into v_id from public.profiles where lower(email) = lower(btrim(p_email));
  if v_id is null then raise exception 'no account with that email: sign up first, then run this'; end if;
  update public.profiles set role = 'coach', status = 'active', approved_at = now(), status_changed_at = now() where id = v_id;
  insert into public.activity_logs (actor_id, action, entity_type, entity_id) values (v_id, 'coach.bootstrapped', 'profile', v_id);
  return v_id;
end $$;
revoke all on function app_private.promote_to_coach(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- rate limits
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
create index rate_limits_window_idx on public.rate_limits (window_start);

create or replace function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  if p_limit < 1 or p_window_seconds < 1 or char_length(p_key) > 200 then
    raise exception 'invalid rate limit arguments';
  end if;
  insert into public.rate_limits (key, window_start, hits) values (p_key, v_start, 1)
    on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
    returning hits into v_hits;
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end $$;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

-- --------------------------------------------------------- privileges and RLS
alter table public.profiles enable row level security;
alter table public.activity_logs enable row level security;
alter table public.rate_limits enable row level security;

-- Supabase grants broad table privileges by default; start from nothing.
revoke all on public.profiles, public.activity_logs, public.rate_limits from anon, authenticated;
grant select on public.profiles to authenticated;
-- Only these columns can ever be edited from a browser session (by the owner of the row, or the coach).
grant update (full_name, phone, avatar_path, experience_level, handicap, goals) on public.profiles to authenticated;
grant select on public.activity_logs to authenticated;
grant all on public.profiles, public.activity_logs, public.rate_limits to service_role;

-- A person always sees their own row (so a pending client can see their status); the coach sees all.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or app_private.is_coach());
-- Only active clients edit their own profile; the coach can edit any.
create policy profiles_update on public.profiles for update to authenticated
  using ((id = auth.uid() and status = 'active') or app_private.is_coach())
  with check ((id = auth.uid() and status = 'active') or app_private.is_coach());
-- No insert/delete policies: rows are created by the sign-up trigger and removed by cascade from auth.users.

create policy activity_logs_select on public.activity_logs for select to authenticated
  using (app_private.is_coach());
-- rate_limits: RLS on, no policies => unreachable from the API; only the service role uses it.
