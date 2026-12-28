-- Couple Sharing for Nusa Planner: two accounts, one Pro. Each keeps a private planner (outsource_records, untouched here);
-- only what they choose to share sits in planner_shared, which the two of them can open and nobody else.
-- Run after supabase_pro.sql, and again whenever that file is run again (it sets planner_is_pro and planner_pro_status back). Safe to run again.
create table if not exists public.planner_couples (
  id uuid primary key default gen_random_uuid(),
  a uuid not null unique references auth.users(id) on delete cascade,
  b uuid not null unique references auth.users(id) on delete cascade,
  a_name text not null,
  b_name text not null,
  made_at timestamptz not null default now(),
  check (a <> b));
create table if not exists public.planner_couple_invites (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  name text not null,
  until timestamptz not null);
create table if not exists public.planner_shared (
  couple_id uuid not null references public.planner_couples(id) on delete cascade,
  col text not null check (col in ('events', 'tasks', 'shop', 'trips', 'titems', 'goals', 'glogs', 'bills', 'savs', 'fbuds', 'fam')),
  id text not null check (length(id) <= 100),
  data jsonb check (octet_length(data::text) <= 100000),
  deleted boolean not null default false,
  u bigint not null default 0,
  srv_at timestamptz not null default clock_timestamp(),
  by_user uuid,
  primary key (couple_id, col, id));
create index if not exists planner_shared_srv on public.planner_shared (couple_id, srv_at);
alter table public.planner_couples enable row level security;
alter table public.planner_couple_invites enable row level security;
alter table public.planner_shared enable row level security;
revoke all on public.planner_couples, public.planner_couple_invites, public.planner_shared from public, anon, authenticated;

-- who has Pro: an own year, or the year of the one they share with
create or replace function public.planner_own_pro(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select public.planner_is_owner(u) or exists (select 1 from public.planner_pro where user_id = u and until > now()) $$;
create or replace function public.planner_spouse(u uuid) returns uuid language sql stable security definer set search_path = '' as
$$ select case when a = u then b else a end from public.planner_couples where u in (a, b) limit 1 $$;
create or replace function public.planner_is_pro(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select public.planner_own_pro(u) or coalesce(public.planner_own_pro(public.planner_spouse(u)), false) $$;
create or replace function public.planner_pro_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); s uuid := public.planner_spouse(auth.uid()); via boolean;
begin
  via := not public.planner_own_pro(me) and coalesce(public.planner_own_pro(s), false);
  return jsonb_build_object('pro', public.planner_is_pro(me), 'owner', public.planner_is_owner(me))
    || case when via then jsonb_build_object('kind', 'couple', 'until', case when public.planner_is_owner(s) then null else (select until from public.planner_pro where user_id = s) end)
       else jsonb_build_object('kind', (select kind from public.planner_pro where user_id = me), 'until', (select until from public.planner_pro where user_id = me)) end;
end $$;

-- the couple of the person signed in, for the rules below
create or replace function public.planner_my_couple() returns uuid language sql stable security definer set search_path = '' as
$$ select id from public.planner_couples where auth.uid() in (a, b) limit 1 $$;
create or replace function public.planner_couple_on() returns boolean language sql stable security definer set search_path = '' as
$$ select public.planner_my_couple() is not null and public.planner_is_pro(auth.uid()) $$;

-- reading always works for the two of them; writing needs Pro. Nothing is ever really deleted by a phone, only marked.
drop policy if exists "couple reads" on public.planner_shared;
drop policy if exists "couple adds" on public.planner_shared;
drop policy if exists "couple changes" on public.planner_shared;
create policy "couple reads" on public.planner_shared for select to authenticated using (couple_id = (select public.planner_my_couple()));
create policy "couple adds" on public.planner_shared for insert to authenticated with check (couple_id = (select public.planner_my_couple()) and (select public.planner_couple_on()));
create policy "couple changes" on public.planner_shared for update to authenticated using (couple_id = (select public.planner_my_couple())) with check (couple_id = (select public.planner_my_couple()) and (select public.planner_couple_on()));
grant select, insert, update on public.planner_shared to authenticated;

-- the newest edit wins; a payment (fam) can only be changed by the one who made it
create or replace function public.planner_shared_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.u < old.u or (old.col = 'fam' and old.by_user is distinct from auth.uid()) then return null; end if;
    new.couple_id := old.couple_id; new.col := old.col; new.id := old.id; new.by_user := old.by_user;
  else new.by_user := auth.uid(); end if;
  new.srv_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists planner_shared_guard on public.planner_shared;
create trigger planner_shared_guard before insert or update on public.planner_shared for each row execute function public.planner_shared_guard();

create or replace function public.planner_couple_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.planner_couples;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into c from public.planner_couples where me in (a, b);
  return jsonb_build_object('on', public.planner_is_pro(me),
    'couple', case when c.id is null then null else jsonb_build_object('id', c.id, 'since', c.made_at, 'name', case when c.a = me then c.a_name else c.b_name end,
      'spouse', jsonb_build_object('id', case when c.a = me then c.b else c.a end, 'name', case when c.a = me then c.b_name else c.a_name end)) end,
    'invite', (select jsonb_build_object('code', code, 'until', until) from public.planner_couple_invites where user_id = me and until > now() and c.id is null));
end $$;

-- one open invite at a time, for seven days. Asking again gives the same code while it is good.
create or replace function public.planner_couple_invite(p_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; k text := ''; n text := left(btrim(coalesce(p_name, '')), 40);
begin
  if me is null then raise exception 'Sign in first'; end if;
  if n = '' then raise exception 'Name needed'; end if;
  if public.planner_spouse(me) is not null then raise exception 'Already sharing'; end if;
  if not public.planner_own_pro(me) then raise exception 'Pro needed'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop k := k || case when i in (4, 8) then '-' else '' end || substr(s, get_byte(b, i) % 32 + 1, 1); end loop;
  insert into public.planner_couple_invites as i (user_id, code, name, until) values (me, k, n, now() + interval '7 days')
  on conflict (user_id) do update set name = excluded.name, code = case when i.until > now() then i.code else excluded.code end, until = excluded.until;
  return public.planner_couple_status();
end $$;
create or replace function public.planner_couple_cancel() returns boolean language plpgsql security definer set search_path = '' as $$
begin delete from public.planner_couple_invites where user_id = auth.uid(); return found; end $$;

-- type the code of an invite. Wrong codes count with those of planner_redeem: ten an hour at most.
create or replace function public.planner_couple_join(p_code text, p_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); i public.planner_couple_invites; k text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'); n text := left(btrim(coalesce(p_name, '')), 40);
begin
  if me is null then raise exception 'Sign in first'; end if;
  if n = '' then raise exception 'Name needed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('planner_couple', 0));
  delete from public.planner_code_tries where user_id = me and at < now() - interval '1 hour';
  if (select count(*) from public.planner_code_tries where user_id = me) >= 10 then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  if public.planner_spouse(me) is not null then return jsonb_build_object('ok', false, 'why', 'mine'); end if;
  select * into i from public.planner_couple_invites where replace(code, '-', '') = k and until > now();
  if i.user_id is null then
    insert into public.planner_code_tries (user_id) values (me);
    return jsonb_build_object('ok', false, 'why', 'wrong');
  end if;
  if i.user_id = me then return jsonb_build_object('ok', false, 'why', 'self'); end if;
  if public.planner_spouse(i.user_id) is not null then return jsonb_build_object('ok', false, 'why', 'wrong'); end if;
  if not public.planner_own_pro(i.user_id) then return jsonb_build_object('ok', false, 'why', 'pro'); end if;
  insert into public.planner_couples (a, b, a_name, b_name) values (i.user_id, me, i.name, n);
  delete from public.planner_couple_invites where user_id in (me, i.user_id);
  return jsonb_build_object('ok', true) || public.planner_couple_status();
end $$;

-- the end of sharing, also when one of the two deletes their account: both keep a copy of everything shared, in their own planner.
-- The payments of the other one (fam) are not copied; what they put into a shared savings goal is added to its start, so its total stays the same.
create or replace function public.planner_couple_end() returns trigger language plpgsql security definer set search_path = '' as $$
declare m uuid;
begin
  foreach m in array array[old.a, old.b] loop
    if not exists (select 1 from auth.users where id = m) then continue; end if;
    insert into public.outsource_records as r (user_id, col, id, data, deleted, u)
    select m, 'pln_' || s.col, s.id,
      case when s.col = 'savs' then (s.data - 'own') || jsonb_build_object('start', case when s.data->>'start' ~ '^-?[0-9]+(\.[0-9]+)?$' then (s.data->>'start')::numeric else 0 end
        + coalesce((select sum((f.data->>'amt')::numeric) from public.planner_shared f where f.couple_id = old.id and f.col = 'fam' and not f.deleted and f.by_user <> m and f.data->>'kind' = 'save' and f.data->>'sav' = s.id and f.data->>'amt' ~ '^-?[0-9]+(\.[0-9]+)?$'), 0))
      else s.data - 'own' - 'pay' - 'mine' || coalesce(s.data->'mine'->(m::text), '{}') end, false, s.u
    from public.planner_shared s where s.couple_id = old.id and not s.deleted and s.data is not null and s.col <> 'fam'
    on conflict (user_id, col, id) do update set data = excluded.data, deleted = false, u = greatest(excluded.u, r.u + 1);
  end loop;
  return old;
end $$;
drop trigger if exists planner_couple_end on public.planner_couples;
create trigger planner_couple_end before delete on public.planner_couples for each row execute function public.planner_couple_end();
create or replace function public.planner_couple_leave() returns boolean language plpgsql security definer set search_path = '' as $$
begin delete from public.planner_couples where auth.uid() in (a, b); return found; end $$;

revoke all on function public.planner_own_pro(uuid), public.planner_spouse(uuid), public.planner_is_pro(uuid), public.planner_pro_status(), public.planner_my_couple(), public.planner_couple_on(),
  public.planner_couple_status(), public.planner_couple_invite(text), public.planner_couple_cancel(), public.planner_couple_join(text, text), public.planner_couple_leave(), public.planner_couple_end(), public.planner_shared_guard() from public, anon, authenticated;
grant execute on function public.planner_pro_status(), public.planner_my_couple(), public.planner_couple_on(), public.planner_couple_status(), public.planner_couple_invite(text), public.planner_couple_cancel(), public.planner_couple_join(text, text), public.planner_couple_leave() to authenticated;
