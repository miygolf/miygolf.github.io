-- MIY Golf Rewards: tap-to-join membership, points and rewards.
-- Paste this whole file into Supabase > SQL Editor > Run. Safe to run again.
-- Nobody can read the tables directly; the app only talks through the functions below.

create extension if not exists pgcrypto with schema extensions;

create table if not exists loy_settings (key text primary key, value text);
create table if not exists loy_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  pin_hash text not null,
  points int not null default 0,
  lifetime int not null default 0,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists loy_tx (
  id bigserial primary key,
  member_id uuid not null references loy_members(id) on delete cascade,
  delta int not null,
  kind text not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists loy_tx_member on loy_tx(member_id, id desc);
create table if not exists loy_rewards (
  id serial primary key,
  title text not null,
  cost int not null check (cost > 0),
  active boolean not null default true
);

alter table loy_settings enable row level security;
alter table loy_members enable row level security;
alter table loy_tx enable row level security;
alter table loy_rewards enable row level security;
revoke all on loy_settings, loy_members, loy_tx, loy_rewards from anon, authenticated;
revoke all on sequence loy_tx_id_seq, loy_rewards_id_seq from anon, authenticated;

insert into loy_settings(key, value) values ('name', 'MIY Golf Rewards'), ('rate', '1'), ('welcome', '50')
  on conflict (key) do nothing;
insert into loy_rewards(title, cost)
  select * from (values ('Free range ball basket', 150), ('RM 20 off your next lesson', 300), ('Free 30-minute lesson', 800)) v(t, c)
  where not exists (select 1 from loy_rewards);

-- ---------- helpers (not callable by the app) ----------
create or replace function loy_norm_phone(p text) returns text language sql immutable as $$
  select case
    when d ~ '^0' then '6' || d
    when d ~ '^60' then d
    when d ~ '^1' then '60' || d
    else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) s
$$;

create or replace function loy_owner_err(p_pin text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare h text; f int; lu timestamptz;
begin
  select value into h from loy_settings where key = 'owner_pin_hash';
  if h is null then return 'NOT_SETUP'; end if;
  select max(value::timestamptz) into lu from loy_settings where key = 'owner_locked_until';
  if lu is not null and lu > now() then return 'LOCKED'; end if;
  if crypt(coalesce(p_pin, ''), h) = h then
    delete from loy_settings where key = 'owner_fails';
    return null;
  end if;
  select coalesce(max(value::int), 0) + 1 into f from loy_settings where key = 'owner_fails';
  if f >= 5 then
    delete from loy_settings where key = 'owner_fails';
    insert into loy_settings values ('owner_locked_until', (now() + interval '15 minutes')::text)
      on conflict (key) do update set value = excluded.value;
  else
    insert into loy_settings values ('owner_fails', f::text)
      on conflict (key) do update set value = excluded.value;
  end if;
  return 'BAD_PIN';
end $$;

create or replace function loy_member_json(p_id uuid) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'name', m.name, 'phone', m.phone, 'points', m.points, 'lifetime', m.lifetime, 'since', m.created_at,
    'tx', coalesce((select jsonb_agg(jsonb_build_object('delta', t.delta, 'kind', t.kind, 'note', t.note, 'at', t.created_at) order by t.id desc)
                    from (select * from loy_tx where member_id = m.id order by id desc limit 30) t), '[]'::jsonb))
  from loy_members m where m.id = p_id
$$;

-- ---------- public: what the join page needs ----------
create or replace function loy_config() returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'setup', exists (select 1 from loy_settings where key = 'owner_pin_hash'),
    'name', (select value from loy_settings where key = 'name'),
    'rate', (select value::numeric from loy_settings where key = 'rate'),
    'welcome', (select value::int from loy_settings where key = 'welcome'),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'cost', cost) order by cost) from loy_rewards where active), '[]'::jsonb))
$$;

-- ---------- member ----------
create or replace function loy_join(p_name text, p_phone text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare ph text := loy_norm_phone(p_phone); nm text := btrim(coalesce(p_name, '')); w int; mid uuid;
begin
  if length(nm) < 2 then return jsonb_build_object('error', 'BAD_NAME'); end if;
  if ph !~ '^\d{9,13}$' then return jsonb_build_object('error', 'BAD_PHONE'); end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' then return jsonb_build_object('error', 'BAD_PIN_FORMAT'); end if;
  if exists (select 1 from loy_members where phone = ph) then return jsonb_build_object('error', 'PHONE_EXISTS'); end if;
  select coalesce(max(value::int), 0) into w from loy_settings where key = 'welcome';
  insert into loy_members(name, phone, pin_hash, points, lifetime)
    values (left(nm, 60), ph, crypt(p_pin, gen_salt('bf')), w, w) returning id into mid;
  if w > 0 then insert into loy_tx(member_id, delta, kind, note) values (mid, w, 'join', 'Welcome bonus'); end if;
  return jsonb_build_object('ok', true, 'member', loy_member_json(mid));
end $$;

create or replace function loy_login(p_phone text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m loy_members;
begin
  select * into m from loy_members where phone = loy_norm_phone(p_phone);
  if not found then return jsonb_build_object('error', 'BAD_LOGIN'); end if;
  if m.locked_until is not null and m.locked_until > now() then return jsonb_build_object('error', 'LOCKED'); end if;
  if crypt(coalesce(p_pin, ''), m.pin_hash) <> m.pin_hash then
    if m.fails + 1 >= 5 then
      update loy_members set fails = 0, locked_until = now() + interval '15 minutes' where id = m.id;
    else
      update loy_members set fails = fails + 1 where id = m.id;
    end if;
    return jsonb_build_object('error', 'BAD_LOGIN');
  end if;
  update loy_members set fails = 0, locked_until = null where id = m.id and (fails > 0 or locked_until is not null);
  return jsonb_build_object('ok', true, 'member', loy_member_json(m.id));
end $$;

-- ---------- owner / staff ----------
create or replace function loy_setup(p_pin text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (select 1 from loy_settings where key = 'owner_pin_hash') then return jsonb_build_object('error', 'ALREADY_SETUP'); end if;
  if coalesce(p_pin, '') !~ '^\d{4,8}$' then return jsonb_build_object('error', 'BAD_PIN_FORMAT'); end if;
  insert into loy_settings values ('owner_pin_hash', crypt(p_pin, gen_salt('bf')));
  if btrim(coalesce(p_name, '')) <> '' then
    insert into loy_settings values ('name', left(btrim(p_name), 40)) on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function loy_owner_login(p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  return jsonb_build_object('ok', true, 'config', loy_config(),
    'members', (select count(*) from loy_members),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'cost', cost, 'active', active) order by cost) from loy_rewards), '[]'::jsonb));
end $$;

create or replace function loy_find(p_pin text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin); mid uuid;
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  select id into mid from loy_members where phone = loy_norm_phone(p_phone);
  if mid is null then return jsonb_build_object('error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'member', loy_member_json(mid));
end $$;

create or replace function loy_add(p_pin text, p_phone text, p_amount numeric default null, p_points int default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin); m loy_members; pts int; rate numeric;
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  select * into m from loy_members where phone = loy_norm_phone(p_phone) for update;
  if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
  select coalesce(max(value::numeric), 1) into rate from loy_settings where key = 'rate';
  pts := coalesce(p_points, floor(coalesce(p_amount, 0) * rate)::int);
  if pts = 0 or abs(pts) > 100000 then return jsonb_build_object('error', 'BAD_POINTS'); end if;
  if m.points + pts < 0 then return jsonb_build_object('error', 'NOT_ENOUGH'); end if;
  update loy_members set points = points + pts, lifetime = lifetime + greatest(pts, 0) where id = m.id;
  insert into loy_tx(member_id, delta, kind, note)
    values (m.id, pts, case when pts > 0 then 'earn' else 'adjust' end,
            coalesce(nullif(btrim(p_note), ''), case when p_amount is not null and p_points is null then 'RM ' || p_amount::text else null end));
  return jsonb_build_object('ok', true, 'added', pts, 'member', loy_member_json(m.id));
end $$;

create or replace function loy_redeem(p_pin text, p_phone text, p_reward_id int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin); m loy_members; r loy_rewards;
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  select * into m from loy_members where phone = loy_norm_phone(p_phone) for update;
  if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
  select * into r from loy_rewards where id = p_reward_id and active;
  if not found then return jsonb_build_object('error', 'NO_REWARD'); end if;
  if m.points < r.cost then return jsonb_build_object('error', 'NOT_ENOUGH'); end if;
  update loy_members set points = points - r.cost where id = m.id;
  insert into loy_tx(member_id, delta, kind, note) values (m.id, -r.cost, 'redeem', r.title);
  return jsonb_build_object('ok', true, 'reward', r.title, 'member', loy_member_json(m.id));
end $$;

create or replace function loy_members_list(p_pin text, p_q text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  return jsonb_build_object('ok', true, 'members', coalesce((
    select jsonb_agg(jsonb_build_object('name', name, 'phone', phone, 'points', points, 'lifetime', lifetime, 'since', created_at) order by lifetime desc, created_at)
    from (select * from loy_members
          where p_q is null or p_q = '' or name ilike '%' || p_q || '%' or phone like '%' || regexp_replace(p_q, '\D', '', 'g') || '%'
          order by lifetime desc, created_at limit 300) x), '[]'::jsonb));
end $$;

create or replace function loy_reward_save(p_pin text, p_id int, p_title text, p_cost int, p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if btrim(coalesce(p_title, '')) = '' or coalesce(p_cost, 0) <= 0 then return jsonb_build_object('error', 'BAD_REWARD'); end if;
  if p_id is null then
    insert into loy_rewards(title, cost, active) values (left(btrim(p_title), 60), p_cost, coalesce(p_active, true));
  else
    update loy_rewards set title = left(btrim(p_title), 60), cost = p_cost, active = coalesce(p_active, true) where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'rewards', (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'cost', cost, 'active', active) order by cost) from loy_rewards));
end $$;

create or replace function loy_settings_save(p_pin text, p_name text, p_rate numeric, p_welcome int, p_new_pin text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := loy_owner_err(p_pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if coalesce(p_rate, 0) <= 0 or coalesce(p_welcome, -1) < 0 or btrim(coalesce(p_name, '')) = '' then return jsonb_build_object('error', 'BAD_SETTINGS'); end if;
  if p_new_pin is not null and p_new_pin !~ '^\d{4,8}$' then return jsonb_build_object('error', 'BAD_PIN_FORMAT'); end if;
  insert into loy_settings values ('name', left(btrim(p_name), 40)) on conflict (key) do update set value = excluded.value;
  insert into loy_settings values ('rate', p_rate::text) on conflict (key) do update set value = excluded.value;
  insert into loy_settings values ('welcome', p_welcome::text) on conflict (key) do update set value = excluded.value;
  if p_new_pin is not null then
    update loy_settings set value = crypt(p_new_pin, gen_salt('bf')) where key = 'owner_pin_hash';
  end if;
  return jsonb_build_object('ok', true, 'config', loy_config());
end $$;

-- the app (anon key) may only call the public-facing functions
revoke execute on function loy_norm_phone(text), loy_owner_err(text), loy_member_json(uuid) from public, anon, authenticated;
grant execute on function loy_config(), loy_join(text, text, text), loy_login(text, text), loy_setup(text, text),
  loy_owner_login(text), loy_find(text, text), loy_add(text, text, numeric, int, text), loy_redeem(text, text, int),
  loy_members_list(text, text), loy_reward_save(text, int, text, int, boolean),
  loy_settings_save(text, text, numeric, int, text) to anon, authenticated;
notify pgrst, 'reload schema';
