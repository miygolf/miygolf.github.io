-- Phone notifications for the coach portal: the coach's phone hears it as soon as a student asks for a lesson, also with the portal closed.
-- Run after student_asks.sql. Needs the function "portal-push" (planner/push/index.ts, verify_jwt off) and the extensions pg_net and pg_cron. Safe to run again.
-- The phones of Nusa Planner are a list of their own (planner_push_devices); neither app gets the messages of the other.
--
-- To take it out again:  select cron.unschedule('portal-push'); drop trigger portal_push_asked on public.portal_asks;
--   drop table public.portal_push_queue, public.portal_push_devices, public.portal_push_keys;   and the functions portal_push_*
create table if not exists public.portal_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  seen_at timestamptz not null default now());
create index if not exists portal_push_devices_user on public.portal_push_devices (user_id);
create table if not exists public.portal_push_queue (
  device_id uuid not null references public.portal_push_devices (id) on delete cascade,
  k text not null,
  at timestamptz not null,
  title text not null,
  body text not null default '',
  go text not null default 'asks',
  tries int not null default 0,
  primary key (device_id, k));
-- the pair of keys that proves to Apple and Google that a message is ours; the function makes it once
create table if not exists public.portal_push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_jwk jsonb not null);
alter table public.portal_push_devices enable row level security;
alter table public.portal_push_queue enable row level security;
alter table public.portal_push_keys enable row level security;
revoke all on public.portal_push_devices, public.portal_push_queue, public.portal_push_keys from public, anon, authenticated;

-- a phone says where it can be reached. Only the push services of the browsers are allowed, so that the function cannot be sent anywhere else
create or replace function public.portal_push_on(p_endpoint text, p_p256dh text, p_auth text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.planner_mfa_ok() then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_endpoint is null or p_p256dh is null or p_auth is null
    or p_endpoint !~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/' or length(p_endpoint) > 1000
    or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'Not a phone we can reach'; end if;
  -- someone else signed in on this phone before: their messages must not come here any more
  delete from public.portal_push_devices where endpoint = p_endpoint and user_id <> me;
  insert into public.portal_push_devices (user_id, endpoint, p256dh, auth) values (me, p_endpoint, p_p256dh, p_auth)
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, seen_at = now();
  delete from public.portal_push_devices where id in (select id from public.portal_push_devices where user_id = me order by seen_at desc, id offset 10);
  return true;
end $$;
create or replace function public.portal_push_off(p_endpoint text) returns boolean language sql security definer set search_path = '' as
$$ delete from public.portal_push_devices where endpoint = p_endpoint and user_id = auth.uid(); select true $$;

-- wakes the function only when something waits. The function never trusts who called it; it sends what waits and nothing else
create or replace function public.portal_push_tick() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.portal_push_queue where at <= now()) then
    perform net.http_post(url := 'https://apbtqdqjlilaixybodiv.supabase.co/functions/v1/portal-push', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
  end if;
end $$;
-- false: this phone is not on the list (any more), so it signs up once more
create or replace function public.portal_push_test(p_endpoint text) returns boolean language plpgsql security definer set search_path = '' as $$
declare dev uuid;
begin
  select id into dev from public.portal_push_devices where endpoint = p_endpoint and user_id = auth.uid();
  if dev is null then return false; end if;
  insert into public.portal_push_queue (device_id, k, at, title, body) values (dev, 'test', now(), 'MIY Portal', 'Lesson requests reach this phone, also when the portal is closed.')
    on conflict (device_id, k) do update set at = now(), tries = 0;
  perform public.portal_push_tick();
  return true;
end $$;

-- a new request goes to every phone of the coach at once. Whatever goes wrong here, the request itself is still kept
create or replace function public.portal_push_asked() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into public.portal_push_queue (device_id, k, at, title, body)
      select v.id, 'a|' || new.id, now(), left(coalesce(nullif(p.body ->> 'n', ''), 'A student'), 60) || ' asks for a lesson',
        to_char(new.d, 'Dy FMDD Mon') || ', ' || replace(to_char(new.d + new.t::time, 'FMHH12:MIam'), ':00', '')
      from public.portal_push_devices v join public.portal_pages p on p.id = new.page where v.user_id = new.owner on conflict do nothing;
    if found then perform public.portal_push_tick(); end if;
  exception when others then raise warning 'portal_push_asked: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists portal_push_asked on public.portal_asks;
create trigger portal_push_asked after insert on public.portal_asks for each row when (new.st = 'new') execute function public.portal_push_asked();

-- for the function only. Taking a message removes it, so nothing is sent twice; a request that was answered or cancelled meanwhile is not sent
create or replace function public.portal_push_take() returns jsonb language sql security definer set search_path = '' as $$
  with due as (select device_id, k from public.portal_push_queue where at <= now() order by at limit 200 for update skip locked),
  got as (delete from public.portal_push_queue q using due where q.device_id = due.device_id and q.k = due.k returning q.*)
  select coalesce(jsonb_agg(jsonb_build_object('d', g.device_id, 'k', g.k, 'at', g.at, 'title', g.title, 'body', g.body, 'go', g.go, 'tries', g.tries, 'endpoint', v.endpoint, 'p256dh', v.p256dh, 'auth', v.auth)), '[]')
  from got g join public.portal_push_devices v on v.id = g.device_id
  where g.at > now() - interval '6 hours' and (g.k = 'test' or exists (select 1 from public.portal_asks a where 'a|' || a.id = g.k and a.st = 'new')) $$;
-- p_gone: phones that no longer exist. p_again: messages the push service could not take just now, tried twice more
create or replace function public.portal_push_done(p_gone uuid[], p_again jsonb) returns void language sql security definer set search_path = '' as $$
  delete from public.portal_push_devices where id = any(p_gone);
  insert into public.portal_push_queue (device_id, k, at, title, body, go, tries)
    select (x->>'d')::uuid, x->>'k', (x->>'at')::timestamptz, x->>'title', x->>'body', x->>'go', (x->>'tries')::int + 1 from jsonb_array_elements(coalesce(p_again, '[]')) x
    where (x->>'tries')::int < 2 and exists (select 1 from public.portal_push_devices where id = (x->>'d')::uuid) on conflict do nothing $$;
create or replace function public.portal_push_key(p_public text default null, p_private jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null then insert into public.portal_push_keys (public_key, private_jwk) values (p_public, p_private) on conflict (id) do nothing; end if;
  return (select jsonb_build_object('public', public_key, 'private', private_jwk) from public.portal_push_keys);
end $$;

revoke all on function public.portal_push_on(text, text, text), public.portal_push_off(text), public.portal_push_test(text), public.portal_push_tick(), public.portal_push_asked(),
  public.portal_push_take(), public.portal_push_done(uuid[], jsonb), public.portal_push_key(text, jsonb) from public, anon, authenticated;
grant execute on function public.portal_push_on(text, text, text), public.portal_push_off(text), public.portal_push_test(text) to authenticated;
grant execute on function public.portal_push_take(), public.portal_push_done(uuid[], jsonb), public.portal_push_key(text, jsonb) to service_role;

-- once a minute: only for messages that could not be sent at once
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('portal-push', '* * * * *', 'select public.portal_push_tick()');
    perform cron.schedule('portal-push-tidy', '23 19 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '2 days' and jobid in (select jobid from cron.job where jobname like 'portal-push%')$c$);
  end if;
end $$;
notify pgrst, 'reload schema';
