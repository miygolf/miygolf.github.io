-- Lesson requests from the student pages: a student asks for one of the free times, and nothing is booked until the coach accepts in the portal.
-- Run after student_pages.sql. Safe to run again.
--
-- A request can only be for a time that the coach's own free-times page offers at that moment, and one page can have three waiting at most.
-- It holds no name or phone number: only which page it came from, the day and the time.
--
-- To take it out again:  drop function public.portal_ask(text, text, text, text); drop table public.portal_asks; drop function public.portal_asks_touch();

create table if not exists public.portal_asks (
  id uuid primary key default gen_random_uuid(),
  page text not null references public.portal_pages (id) on delete cascade,
  owner uuid not null references auth.users (id) on delete cascade,
  d date not null,
  t text not null check (t ~ '^\d\d:\d\d$'),
  st text not null default 'new' check (st in ('new', 'yes', 'no', 'off')),   -- waiting, accepted, not possible, taken back by the student
  at timestamptz not null default now(),
  done_at timestamptz
);
create unique index if not exists portal_asks_once on public.portal_asks (page, d, t) where st = 'new';
create index if not exists portal_asks_page on public.portal_asks (page, at);
create index if not exists portal_asks_owner on public.portal_asks (owner, at) where st = 'new';

create or replace function public.portal_asks_touch() returns trigger language plpgsql set search_path = '' as
$$ begin if new.st is distinct from old.st then new.done_at := now(); end if; return new; end $$;
revoke all on function public.portal_asks_touch() from public, anon, authenticated;
drop trigger if exists portal_asks_touch on public.portal_asks;
create trigger portal_asks_touch before update on public.portal_asks for each row execute function public.portal_asks_touch();

-- the coach reads the requests and answers them; nothing else about a request can be changed
alter table public.portal_asks enable row level security;
revoke all on public.portal_asks from anon, authenticated;
grant select on public.portal_asks to authenticated;
grant update (st) on public.portal_asks to authenticated;
drop policy if exists portal_asks_see on public.portal_asks;
create policy portal_asks_see on public.portal_asks for select to authenticated
  using (owner = (select auth.uid()) and (select public.planner_mfa_ok()));
drop policy if exists portal_asks_answer on public.portal_asks;
create policy portal_asks_answer on public.portal_asks for update to authenticated
  using (owner = (select auth.uid()) and (select public.planner_mfa_ok()))
  with check (owner = (select auth.uid()));

-- what a student's phone may do, only with the full id of the page: see the own requests (list), ask (add), take one back (drop)
create or replace function public.portal_ask(p_id text, p_do text default 'list', p_d text default null, p_t text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pg record; fr jsonb; why text := ''; nw timestamp := now() at time zone 'Asia/Kuala_Lumpur';
begin
  if p_do = 'add' then select owner, body into pg from public.portal_pages where id = p_id for update;   -- one at a time for each page, so the limits hold
  else select owner, body into pg from public.portal_pages where id = p_id; end if;
  if not found then return null; end if;
  if p_do = 'add' then
    select body -> 'free' into fr from public.portal_pages where id = pg.body ->> 'f' and owner = pg.owner;
    if fr is null or jsonb_typeof(fr) <> 'array' or coalesce(p_d, '') !~ '^\d{4}-\d\d-\d\d$' or coalesce(p_t, '') !~ '^\d\d:\d\d$'
       or not fr @> jsonb_build_array(jsonb_build_array(p_d, jsonb_build_array(p_t))) then why := 'gone';
    elsif (p_d || ' ' || p_t)::timestamp <= nw then why := 'gone';
    elsif exists (select 1 from public.portal_asks a where a.page = p_id and a.st = 'new' and a.d = p_d::date and a.t = p_t) then null;   -- tapped twice
    elsif (select count(*) from public.portal_asks a where a.page = p_id and a.st = 'new' and a.d + a.t::time > nw) >= 3
       or (select count(*) from public.portal_asks a where a.page = p_id and a.at > now() - interval '1 day') >= 12 then why := 'many';
    else
      delete from public.portal_asks a where a.page = p_id and a.d < nw::date - 30;
      insert into public.portal_asks (page, owner, d, t) values (p_id, pg.owner, p_d::date, p_t);
    end if;
  elsif p_do = 'drop' then
    update public.portal_asks a set st = 'off' where a.page = p_id and a.st = 'new' and a.d::text = p_d and a.t = p_t;
  end if;
  return jsonb_build_object('why', why, 'asks', coalesce((select jsonb_agg(jsonb_build_object('d', a.d::text, 't', a.t, 's', a.st) order by a.d, a.t)
    from public.portal_asks a where a.page = p_id and a.d + a.t::time > nw and (a.st = 'new' or (a.st = 'no' and a.done_at > now() - interval '3 days'
      and not exists (select 1 from public.portal_asks b where b.page = a.page and b.d = a.d and b.t = a.t and b.at > a.at)))), '[]'::jsonb));
end $$;
revoke all on function public.portal_ask(text, text, text, text) from public;
grant execute on function public.portal_ask(text, text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
