-- Phone notifications for Nusa Planner (js/push.js, push/index.ts). A phone works out its own reminders for the next 30 days and leaves
-- them here; once a minute the database looks for reminders that are due and wakes the function "planner-push", which sends them.
-- Needs the function planner-push (verify_jwt off) and the extensions pg_net and pg_cron. Safe to run again.
-- With supabase_capture.sql in place, a captured payment is also sent to the phones; run that file first.
create table if not exists public.planner_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  lang text not null default 'en' check (lang in ('en', 'ms')),
  cfg jsonb not null default '{}' check (octet_length(cfg::text) <= 1000),
  seen_at timestamptz not null default now());
create index if not exists planner_push_devices_user on public.planner_push_devices (user_id);
create table if not exists public.planner_push_queue (
  device_id uuid not null references public.planner_push_devices(id) on delete cascade,
  k text not null,
  at timestamptz not null,
  title text not null,
  body text not null default '',
  go text not null default '#/home',
  tries int not null default 0,
  primary key (device_id, k));
create index if not exists planner_push_queue_at on public.planner_push_queue (at);
-- the pair of keys that proves to Apple and Google that a message is ours; the function makes it once
create table if not exists public.planner_push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_jwk jsonb not null);
alter table public.planner_push_devices enable row level security;
alter table public.planner_push_queue enable row level security;
alter table public.planner_push_keys enable row level security;
revoke all on public.planner_push_devices, public.planner_push_queue, public.planner_push_keys from public, anon, authenticated;

-- a phone says where it can be reached. Only the push services of the browsers are allowed, so that the function cannot be sent anywhere else
create or replace function public.planner_push_on(p_endpoint text, p_p256dh text, p_auth text, p_lang text, p_cfg jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); d uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/' or length(p_endpoint) > 1000
    or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'Not a phone we can reach'; end if;
  -- someone else signed in on this phone before: their reminders must not come here any more
  delete from public.planner_push_devices where endpoint = p_endpoint and user_id <> me;
  insert into public.planner_push_devices (user_id, endpoint, p256dh, auth, lang, cfg) values (me, p_endpoint, p_p256dh, p_auth, case when p_lang = 'ms' then 'ms' else 'en' end, coalesce(p_cfg, '{}'))
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, cfg = excluded.cfg, seen_at = now() returning id into d;
  delete from public.planner_push_devices where id in (select id from public.planner_push_devices where user_id = me order by seen_at desc, id offset 10);
  return d;
end $$;
create or replace function public.planner_push_off(p_endpoint text) returns boolean language sql security definer set search_path = '' as
$$ delete from public.planner_push_devices where endpoint = p_endpoint and user_id = auth.uid(); select true $$;
-- my devices with what each wants, so that a change made on one phone also corrects the reminders of the others
create or replace function public.planner_push_mine() returns jsonb language sql stable security definer set search_path = '' as
$$ select coalesce(jsonb_agg(jsonb_build_object('id', id, 'lang', lang, 'cfg', cfg)), '[]') from public.planner_push_devices where user_id = auth.uid() $$;
-- [{id, items: [{k, at, title, body, go}]}]: replaces everything that is still to come for these devices
create or replace function public.planner_push_plan(p_plans jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare p jsonb; d uuid; n int := 0; c int;
begin
  if jsonb_typeof(p_plans) <> 'array' or octet_length(p_plans::text) > 3000000 then raise exception 'Too much'; end if;
  for p in select * from jsonb_array_elements(p_plans) loop
    select id into d from public.planner_push_devices where id = (p->>'id')::uuid and user_id = auth.uid() for update;
    if d is null then continue; end if;
    delete from public.planner_push_queue where device_id = d and at > now();
    insert into public.planner_push_queue (device_id, k, at, title, body, go)
      select d, left(x->>'k', 200), (x->>'at')::timestamptz, left(x->>'title', 120), left(coalesce(x->>'body', ''), 300), case when x->>'go' ~ '^#/[a-z/]{0,60}$' then x->>'go' else '#/home' end
      from jsonb_array_elements(p->'items') with ordinality t(x, i)
      where i <= 1000 and x->>'k' <> '' and x->>'title' <> '' and (x->>'at')::timestamptz > now() and (x->>'at')::timestamptz < now() + interval '40 days'
      on conflict do nothing;
    get diagnostics c = row_count; n := n + c;
  end loop;
  return n;
end $$;

-- once a minute: wakes the function only when something is due. The function never trusts who called it; it sends what is due and nothing else
create or replace function public.planner_push_tick() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.planner_push_queue where at <= now()) then
    perform net.http_post(url := 'https://apbtqdqjlilaixybodiv.supabase.co/functions/v1/planner-push', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
  end if;
end $$;
create or replace function public.planner_push_test(p_endpoint text, p_title text, p_body text) returns boolean language plpgsql security definer set search_path = '' as $$
declare d uuid;
begin
  select id into d from public.planner_push_devices where endpoint = p_endpoint and user_id = auth.uid();
  if d is null then return false; end if;
  insert into public.planner_push_queue (device_id, k, at, title, body, go) values (d, 'test', now(), left(p_title, 120), left(p_body, 300), '#/settings') on conflict (device_id, k) do update set at = now(), tries = 0;
  perform public.planner_push_tick();
  return true;
end $$;

-- for the function only. Taking a reminder removes it, so nothing is sent twice; one that is more than 20 minutes late is old news
create or replace function public.planner_push_take() returns jsonb language sql security definer set search_path = '' as $$
  with due as (select device_id, k from public.planner_push_queue where at <= now() order by at limit 500 for update skip locked),
  got as (delete from public.planner_push_queue q using due where q.device_id = due.device_id and q.k = due.k returning q.*)
  select coalesce(jsonb_agg(jsonb_build_object('d', g.device_id, 'k', g.k, 'at', g.at, 'title', g.title, 'body', g.body, 'go', g.go, 'tries', g.tries, 'endpoint', v.endpoint, 'p256dh', v.p256dh, 'auth', v.auth)), '[]')
  from got g join public.planner_push_devices v on v.id = g.device_id where g.at > now() - interval '20 minutes' $$;
-- p_gone: phones that no longer exist. p_again: reminders the push service could not take just now, tried twice more
create or replace function public.planner_push_done(p_gone uuid[], p_again jsonb) returns void language sql security definer set search_path = '' as $$
  delete from public.planner_push_devices where id = any(p_gone);
  insert into public.planner_push_queue (device_id, k, at, title, body, go, tries)
    select (x->>'d')::uuid, x->>'k', (x->>'at')::timestamptz, x->>'title', x->>'body', x->>'go', (x->>'tries')::int + 1 from jsonb_array_elements(coalesce(p_again, '[]')) x
    where (x->>'tries')::int < 2 and exists (select 1 from public.planner_push_devices where id = (x->>'d')::uuid) on conflict do nothing $$;
create or replace function public.planner_push_key(p_public text default null, p_private jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null then insert into public.planner_push_keys (public_key, private_jwk) values (p_public, p_private) on conflict (id) do nothing; end if;
  return (select jsonb_build_object('public', public_key, 'private', private_jwk) from public.planner_push_keys);
end $$;

revoke all on function public.planner_push_on(text, text, text, text, jsonb), public.planner_push_off(text), public.planner_push_mine(), public.planner_push_plan(jsonb), public.planner_push_test(text, text, text),
  public.planner_push_tick(), public.planner_push_take(), public.planner_push_done(uuid[], jsonb), public.planner_push_key(text, jsonb) from public, anon, authenticated;
grant execute on function public.planner_push_on(text, text, text, text, jsonb), public.planner_push_off(text), public.planner_push_mine(), public.planner_push_plan(jsonb), public.planner_push_test(text, text, text) to authenticated;
grant execute on function public.planner_push_take(), public.planner_push_done(uuid[], jsonb), public.planner_push_key(text, jsonb) to service_role;

-- a payment that automatic capture brought in (supabase_capture.sql) is told to the person's phones at once.
-- Whatever goes wrong here, the payment itself is still kept
create or replace function public.planner_push_captured() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into public.planner_push_queue (device_id, k, at, title, body, go)
      select id, 'c|' || new.id, now(), case when lang = 'ms' then 'Bayaran masuk planner' else 'Payment captured' end, left(new.body, 160), '#/home'
      from public.planner_push_devices where user_id = new.user_id on conflict do nothing;
    if found then perform public.planner_push_tick(); end if;
  exception when others then raise warning 'planner_push_captured: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.planner_push_captured() from public, anon, authenticated;
do $$ begin
  if to_regclass('public.planner_captures') is not null then
    drop trigger if exists planner_push_captured on public.planner_captures;
    create trigger planner_push_captured after insert on public.planner_captures for each row execute function public.planner_push_captured();
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('planner-push', '* * * * *', 'select public.planner_push_tick()');
    -- the timer writes a line of history each minute: keep two days of its own
    perform cron.schedule('planner-push-tidy', '17 19 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '2 days' and jobid in (select jobid from cron.job where jobname like 'planner-push%')$c$);
  end if;
end $$;
