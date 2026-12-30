-- Nusa Planner Pro: one year at a time, opened with a code. Automatic capture needs it.
-- Run after supabase_capture.sql. Safe to run again. Changes no table of the other apps.
-- Then name the owner once (their account id is not kept in this file):  insert into public.planner_owners values ('<account id>');
create table if not exists public.planner_owners (user_id uuid primary key references auth.users(id) on delete cascade);
create table if not exists public.planner_pro (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null check (kind in ('paid', 'student')),
  until timestamptz not null);
create table if not exists public.planner_codes (
  code text primary key,
  kind text not null check (kind in ('paid', 'student')),
  days int not null default 365 check (days between 1 and 1000),
  note text not null default '',
  made_at timestamptz not null default now(),
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  stopped_at timestamptz);
-- the receipt of a paid code: its number, what was paid, and the name to print. A student code has none.
alter table public.planner_codes add column if not exists no int unique, add column if not exists amount numeric(10, 2) check (amount >= 0), add column if not exists payer text;
create sequence if not exists public.planner_receipt_no;
revoke all on sequence public.planner_receipt_no from public, anon, authenticated;
-- paid codes from before there were receipts (RM 79 each). Their name was typed as "only you see it", so it is not printed.
update public.planner_codes c set amount = 79, no = x.no
  from (select code, nextval('public.planner_receipt_no') no from (select code from public.planner_codes where kind = 'paid' and no is null and stopped_at is null order by made_at) o) x where c.code = x.code;
create table if not exists public.planner_code_tries (user_id uuid not null references auth.users(id) on delete cascade, at timestamptz not null default now());
create index if not exists planner_code_tries_user on public.planner_code_tries (user_id, at);
alter table public.planner_owners enable row level security;
alter table public.planner_pro enable row level security;
alter table public.planner_codes enable row level security;
alter table public.planner_code_tries enable row level security;
-- nobody reads or writes these directly; only the functions below do
revoke all on public.planner_owners, public.planner_pro, public.planner_codes, public.planner_code_tries from public, anon, authenticated;

create or replace function public.planner_is_owner(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.planner_owners where user_id = u) $$;
create or replace function public.planner_is_pro(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select public.planner_is_owner(u) or exists (select 1 from public.planner_pro where user_id = u and until > now()) $$;

create or replace function public.planner_pro_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pro', public.planner_is_pro(auth.uid()), 'owner', public.planner_is_owner(auth.uid()),
    'kind', (select kind from public.planner_pro where user_id = auth.uid()), 'until', (select until from public.planner_pro where user_id = auth.uid())) $$;

-- type a code: each code works once; a second code adds its days to the end. Ten wrong codes an hour at most.
create or replace function public.planner_redeem(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); c public.planner_codes; k text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
begin
  if u is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text, 0));
  delete from public.planner_code_tries where user_id = u and at < now() - interval '1 hour';
  if (select count(*) from public.planner_code_tries where user_id = u) >= 10 then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  select * into c from public.planner_codes where replace(code, '-', '') = k for update;
  if c.code is null then
    insert into public.planner_code_tries (user_id) values (u);
    return jsonb_build_object('ok', false, 'why', 'wrong');
  end if;
  if c.stopped_at is not null then return jsonb_build_object('ok', false, 'why', 'stopped'); end if;
  if c.used_at is not null then return jsonb_build_object('ok', false, 'why', case when c.used_by = u then 'yours' else 'used' end); end if;
  update public.planner_codes set used_by = u, used_at = now() where code = c.code;
  insert into public.planner_pro as p (user_id, kind, until) values (u, c.kind, now() + c.days * interval '1 day')
  on conflict (user_id) do update set kind = excluded.kind, until = greatest(p.until, now()) + c.days * interval '1 day';
  return jsonb_build_object('ok', true) || public.planner_pro_status();
end $$;

-- the owner's page
drop function if exists public.planner_make_code(text, text);
create or replace function public.planner_make_code(p_kind text, p_note text default '', p_amount numeric default 79) returns text language plpgsql security definer set search_path = '' as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; k text := '';
begin
  if not public.planner_is_owner(auth.uid()) then raise exception 'Only for the owner'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop k := k || case when i in (4, 8) then '-' else '' end || substr(a, get_byte(b, i) % 32 + 1, 1); end loop;
  insert into public.planner_codes (code, kind, note, no, amount, payer) values (k, p_kind, left(btrim(coalesce(p_note, '')), 80),
    case when p_kind = 'paid' then nextval('public.planner_receipt_no') end, case when p_kind = 'paid' then coalesce(p_amount, 79) end, case when p_kind = 'paid' then nullif(left(btrim(coalesce(p_note, '')), 80), '') end);
  return k;
end $$;
create or replace function public.planner_list_codes() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.planner_is_owner(auth.uid()) then raise exception 'Only for the owner'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'note', c.note, 'made', c.made_at, 'used', c.used_at, 'stopped', c.stopped_at, 'email', u.email, 'until', p.until,
      'no', c.no, 'amount', c.amount, 'payer', c.payer, 'days', c.days) order by c.made_at desc)
    from (select * from public.planner_codes order by made_at desc limit 500) c left join auth.users u on u.id = c.used_by left join public.planner_pro p on p.user_id = c.used_by), '[]'::jsonb);
end $$;
-- the receipts of the person signed in: only codes they used themselves, newest first
create or replace function public.planner_receipts() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', c.no, 'amount', c.amount, 'payer', c.payer, 'email', u.email, 'made', c.made_at, 'used', c.used_at, 'stopped', c.stopped_at, 'days', c.days) order by c.used_at desc), '[]'::jsonb)
    from public.planner_codes c join auth.users u on u.id = c.used_by where c.used_by = auth.uid() and c.no is not null $$;
-- an unused code stops working; for a used one its days are taken off again (a refund)
create or replace function public.planner_stop_code(p_code text) returns boolean language plpgsql security definer set search_path = '' as $$
declare c public.planner_codes;
begin
  if not public.planner_is_owner(auth.uid()) then raise exception 'Only for the owner'; end if;
  update public.planner_codes set stopped_at = now() where code = p_code and stopped_at is null returning * into c;
  if c.code is null then return false; end if;
  if c.used_by is not null then update public.planner_pro set until = until - c.days * interval '1 day' where user_id = c.used_by; end if;
  return true;
end $$;

-- the lock itself: no new link and nothing taken in without Pro. What is already in the inbox can still be read.
create or replace function public.planner_new_capture_key() returns text
language plpgsql security definer set search_path = '' as $$
declare k text := 'nc_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.planner_is_pro(auth.uid()) then raise exception 'Pro needed'; end if;
  insert into public.planner_capture_keys (user_id, hash) values (auth.uid(), sha256(convert_to(k, 'UTF8')))
  on conflict (user_id) do update set hash = excluded.hash, made_at = now();
  return k;
end $$;
create or replace function public.planner_capture(p_key text, p_text text, p_app text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid; t text := left(btrim(coalesce(p_text, '')), 600);
begin
  select user_id into u from public.planner_capture_keys where hash = sha256(convert_to(coalesce(p_key, ''), 'UTF8'));
  if u is null then raise exception 'Unknown key'; end if;
  if not public.planner_is_pro(u) then return 'Nusa Planner Pro has ended. Open Planner, Settings, to renew it.'; end if;
  if t !~* '(rm|myr) ?[0-9]' or t ~* '\m(otp|tac)\M' then return 'skipped'; end if;
  delete from public.planner_captures where user_id = u and at < now() - interval '60 days';
  if exists (select 1 from public.planner_captures where user_id = u and body = t and at > now() - interval '30 seconds') then return 'twice'; end if;
  if (select count(*) from public.planner_captures where user_id = u) >= 2000 then return 'full'; end if;
  insert into public.planner_captures (user_id, app, body) values (u, left(coalesce(p_app, ''), 60), t);
  return 'ok';
end $$;

revoke all on function public.planner_is_owner(uuid), public.planner_is_pro(uuid), public.planner_pro_status(), public.planner_redeem(text), public.planner_make_code(text, text, numeric),
  public.planner_list_codes(), public.planner_receipts(), public.planner_stop_code(text), public.planner_new_capture_key(), public.planner_capture(text, text, text) from public, anon, authenticated;
grant execute on function public.planner_pro_status(), public.planner_redeem(text), public.planner_make_code(text, text, numeric), public.planner_list_codes(), public.planner_receipts(), public.planner_stop_code(text), public.planner_new_capture_key() to authenticated;
grant execute on function public.planner_capture(text, text, text) to anon, authenticated;
