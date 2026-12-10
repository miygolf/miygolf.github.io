-- MIY Golf Performance — Phase 7: phone notifications (Web Push).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- What happens:
--   * Each phone that turns on notifications saves its push address here
--     (save_push_subscription). Only its owner can see or remove it.
--   * When a coach adds a lesson or comment, a student finishes a round, or a
--     student connects to a coach, a trigger asks the `notify` Edge Function
--     to send the notification. The function reads the row again itself, so a
--     made-up call cannot invent a message, and push_sent makes sure each event
--     is sent only once.
--   * Saving a round never waits for, or fails because of, a notification.
--
-- The last statement holds this project's Edge Function address. If you copy
-- this file to another Supabase project, change the address there.

create extension if not exists pg_net;   -- lets the database make the HTTPS call to the function

-- 1. Push addresses, one row per phone (browser). Written only through the functions below.
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and char_length(endpoint) < 1000),
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) < 200),
  auth       text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_subscriptions: read own" on public.push_subscriptions;
create policy "push_subscriptions: read own" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

-- 2. Server-only tables: no policies, so the app's keys cannot read them.
create table if not exists public.push_sent (           -- each event is sent once
  key        text primary key,
  created_at timestamptz not null default now()
);
create table if not exists public.push_keys (           -- the VAPID key pair, made by the function on first use
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_jwk jsonb not null,
  created_at  timestamptz not null default now()
);
create table if not exists public.push_tests (          -- "Send a test notification" requests
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.push_settings (
  id           int primary key default 1 check (id = 1),
  function_url text not null check (function_url ~ '^https://')
);
alter table public.push_sent enable row level security;
alter table public.push_keys enable row level security;
alter table public.push_tests enable row level security;
alter table public.push_settings enable row level security;
revoke all on public.push_sent, public.push_keys, public.push_tests, public.push_settings from anon, authenticated;
revoke all on public.push_subscriptions from anon;
grant select on public.push_subscriptions to authenticated;

-- 3. Asks the Edge Function to send. Never raises: a missing function or no
--    internet must not stop a round or lesson from saving.
create or replace function public.push_call(payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  url text;
begin
  select s.function_url into url from public.push_settings s where s.id = 1;
  if url is null then return; end if;
  perform net.http_post(url := url, body := payload, headers := '{"Content-Type": "application/json"}'::jsonb);
exception when others then
  raise warning 'push_call skipped: %', sqlerrm;
end;
$$;
revoke execute on function public.push_call(jsonb) from public, anon, authenticated;

create or replace function public.push_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'rounds' then
    -- Only when a round is finished for the first time.
    if new.status = 'complete' and not new.deleted and (tg_op = 'INSERT' or old.status is distinct from 'complete') then
      perform public.push_call(jsonb_build_object('type', 'round', 'id', new.id));
    end if;
  elsif tg_table_name = 'coach_notes' then
    perform public.push_call(jsonb_build_object('type', 'note', 'id', new.id));
  elsif tg_table_name = 'coach_links' then
    perform public.push_call(jsonb_build_object('type', 'link', 'coach_id', new.coach_id, 'student_id', new.student_id));
  end if;
  return null;
end;
$$;
revoke execute on function public.push_event() from public, anon, authenticated;

drop trigger if exists push_rounds on public.rounds;
create trigger push_rounds after insert or update of status, deleted on public.rounds
  for each row execute function public.push_event();
drop trigger if exists push_coach_notes on public.coach_notes;
create trigger push_coach_notes after insert on public.coach_notes
  for each row execute function public.push_event();
drop trigger if exists push_coach_links on public.coach_links;
create trigger push_coach_links after insert on public.coach_links
  for each row execute function public.push_event();

-- 4. Functions the app calls.

-- Saves this phone's push address for the signed-in person. If someone else
-- used notifications on this phone before, the address moves to the new person.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth);
  -- Keep at most 10 phones per person; the oldest go first.
  delete from public.push_subscriptions where endpoint in (
    select endpoint from public.push_subscriptions where user_id = me order by created_at desc offset 10
  );
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

-- Sends a test notification to all of the signed-in person's phones (at most one every 20 seconds).
create or replace function public.send_test_push()
returns int language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t uuid;
  phones int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select count(*) into phones from public.push_subscriptions where user_id = me;
  if phones = 0 then raise exception 'Notifications are not turned on for this account yet.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.push_tests where user_id = me and created_at > now() - interval '20 seconds') then
    raise exception 'Please wait a few seconds before sending another test.' using errcode = '53400';
  end if;
  insert into public.push_tests (user_id) values (me) returning id into t;
  perform public.push_call(jsonb_build_object('type', 'test', 'id', t));
  return phones;
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.remove_push_subscription(text) from public, anon;
revoke execute on function public.send_test_push() from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.send_test_push() to authenticated;

-- 5. This project's `notify` Edge Function.
insert into public.push_settings (id, function_url)
values (1, 'https://apbtqdqjlilaixybodiv.supabase.co/functions/v1/notify')
on conflict (id) do update set function_url = excluded.function_url;

notify pgrst, 'reload schema';
