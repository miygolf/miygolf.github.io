-- NGShot — Phase 13: NGShot Pro.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Pro is one year at a time, opened with a code (payment is by hand). Who has Pro:
--   owner    — listed in ng_owners: always Pro, makes the codes.
--   paid     — used a code that was sold.
--   gift     — used a free code (a tester, for example).
--   student  — an approved student of an owner: free for as long as the link is approved.
--
-- Coaching is part of Pro. A coach needs their own Pro (owner, paid or gift): a student's free Pro does
-- not open the coach's tools, or anyone could approve their friends. The students of a coach with Pro use
-- Coaching with that coach for free. The coach's side is locked here in the database, not only in the app.
-- When a coach's Pro ends nothing is deleted: it opens again when they renew.
--
-- NOTHING IS LOCKED until the first owner is named, so running this file changes nothing by itself.
-- To switch Pro on (the account id is not kept in this file):
--   insert into public.ng_owners values ('<account id>');
-- To switch it off again:  delete from public.ng_owners;

-- 1. Tables. Nobody reads or writes them directly; only the functions below do.
create table if not exists public.ng_owners (user_id uuid primary key references auth.users (id) on delete cascade);
create table if not exists public.ng_pro (
  user_id uuid primary key references auth.users (id) on delete cascade,
  kind    text not null check (kind in ('paid', 'gift')),
  until   timestamptz not null
);
create table if not exists public.ng_codes (
  code       text primary key,
  kind       text not null check (kind in ('paid', 'gift')),
  days       int not null default 365 check (days between 1 and 1000),
  note       text not null default '',
  made_at    timestamptz not null default now(),
  used_by    uuid references auth.users (id) on delete set null,
  used_at    timestamptz,
  stopped_at timestamptz
);
create table if not exists public.ng_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists ng_code_tries_user on public.ng_code_tries (user_id, at);
alter table public.ng_owners enable row level security;
alter table public.ng_pro enable row level security;
alter table public.ng_codes enable row level security;
alter table public.ng_code_tries enable row level security;
revoke all on public.ng_owners, public.ng_pro, public.ng_codes, public.ng_code_tries from public, anon, authenticated;

-- 2. Who has what.
create or replace function public.ng_is_owner(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ng_owners where user_id = u);
$$;
-- May use the coach's tools: everyone while Pro is off, then only those with their own Pro.
create or replace function public.ng_can_coach(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.ng_owners)
      or exists (select 1 from public.ng_owners where user_id = u)
      or exists (select 1 from public.ng_pro where user_id = u and until > now());
$$;
create or replace function public.ng_is_student(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l join public.ng_owners o on o.user_id = l.coach_id
    where l.student_id = u and l.status = 'approved'
  );
$$;

-- What the app asks for the signed-in person.
create or replace function public.ng_pro_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  p public.ng_pro;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.ng_owners) then return jsonb_build_object('off', true); end if;
  select * into p from public.ng_pro where user_id = me;
  return jsonb_build_object(
    'off', false,
    'owner', public.ng_is_owner(me),
    'student', public.ng_is_student(me),
    'kind', p.kind,
    'until', p.until
  );
end;
$$;

-- 3. Codes. A code works once; a second code adds its days to the end. Ten wrong codes an hour at most.
create or replace function public.ng_redeem(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.ng_codes;
  k text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ng_redeem:' || me::text, 0));
  delete from public.ng_code_tries where user_id = me and at < now() - interval '1 hour';
  if (select count(*) from public.ng_code_tries where user_id = me) >= 10 then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  select * into c from public.ng_codes where replace(code, '-', '') = k for update;
  if c.code is null or c.stopped_at is not null then
    insert into public.ng_code_tries (user_id) values (me);
    return jsonb_build_object('ok', false, 'why', 'wrong');
  end if;
  if c.used_at is not null then
    return jsonb_build_object('ok', false, 'why', case when c.used_by = me then 'yours' else 'used' end);
  end if;
  update public.ng_codes set used_by = me, used_at = now() where code = c.code;
  insert into public.ng_pro as p (user_id, kind, until) values (me, c.kind, now() + c.days * interval '1 day')
  on conflict (user_id) do update set
    kind = case when p.kind = 'paid' and p.until > now() then 'paid' else excluded.kind end,
    until = greatest(p.until, now()) + c.days * interval '1 day';
  return jsonb_build_object('ok', true) || public.ng_pro_status();
end;
$$;

-- The owner's page.
create or replace function public.ng_make_code(p_kind text, p_note text default '')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  k text := '';
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop
    k := k || case when i in (4, 8) then '-' else '' end || substr(a, get_byte(b, i) % 32 + 1, 1);
  end loop;
  insert into public.ng_codes (code, kind, note) values (k, p_kind, left(btrim(coalesce(p_note, '')), 80));
  return k;
end;
$$;
create or replace function public.ng_list_codes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'note', c.note, 'made', c.made_at,
      'used', c.used_at, 'stopped', c.stopped_at, 'email', u.email, 'until', p.until) order by c.made_at desc)
    from (select * from public.ng_codes order by made_at desc limit 500) c
    left join auth.users u on u.id = c.used_by
    left join public.ng_pro p on p.user_id = c.used_by
  ), '[]'::jsonb);
end;
$$;
-- An unused code stops working. For a used one its days are taken off again (a refund).
create or replace function public.ng_stop_code(p_code text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare c public.ng_codes;
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  update public.ng_codes set stopped_at = now() where code = p_code and stopped_at is null returning * into c;
  if c.code is null then return false; end if;
  if c.used_by is not null then
    update public.ng_pro set until = until - c.days * interval '1 day' where user_id = c.used_by;
  end if;
  return true;
end;
$$;

-- 4. The lock on the coach's side. Every rule that lets a coach read or write a student's things
--    (profiles, rounds, lessons, packages, drills, assessments, videos, payments) asks this function.
create or replace function public.is_coach_of(student uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = (select auth.uid()) and l.student_id = student and l.status = 'approved'
  ) and public.ng_can_coach((select auth.uid()));
$$;

-- No new coach code, request, approval, booking or confirmed lesson without the coach's Pro.
-- Declining, pausing, cancelling and ending a link always work.
create or replace function public.ng_coach_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.ng_can_coach(new.coach_id) then return new; end if;
  if tg_table_name = 'coach_links' and tg_op = 'UPDATE' and to_jsonb(new) ->> 'status' <> 'approved' then return new; end if;
  if tg_table_name = 'bookings' and tg_op = 'UPDATE' and to_jsonb(new) ->> 'status' <> 'confirmed' then return new; end if;
  if auth.uid() = new.coach_id then
    raise exception 'Coaching needs NGShot Pro.' using errcode = 'P0001';
  end if;
  raise exception 'This coach does not have NGShot Pro at the moment. Ask your coach.' using errcode = 'P0001';
end;
$$;
drop trigger if exists ng_coach_lock on public.coach_codes;
create trigger ng_coach_lock before insert or update on public.coach_codes for each row execute function public.ng_coach_lock();
drop trigger if exists ng_coach_lock on public.coach_links;
create trigger ng_coach_lock before insert or update on public.coach_links for each row execute function public.ng_coach_lock();
drop trigger if exists ng_coach_lock on public.bookings;
create trigger ng_coach_lock before insert or update on public.bookings for each row execute function public.ng_coach_lock();

revoke execute on function public.ng_is_owner(uuid), public.ng_can_coach(uuid), public.ng_is_student(uuid), public.ng_pro_status(), public.ng_redeem(text),
  public.ng_make_code(text, text), public.ng_list_codes(), public.ng_stop_code(text), public.ng_coach_lock() from public, anon, authenticated;
grant execute on function public.ng_pro_status(), public.ng_redeem(text), public.ng_make_code(text, text), public.ng_list_codes(), public.ng_stop_code(text) to authenticated;

notify pgrst, 'reload schema';
