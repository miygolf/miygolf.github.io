-- NGShot — Phase 21: a coach shares a course map with their students.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- The coach's app sends a copy of the map only: holes, pars, stroke indexes, lines, greens, bunkers and water.
-- No rounds, no scores, no tees. An approved student of that coach can read it; nobody else can.
-- The student's app puts it into the student's own courses, so it stays there when sharing or the link ends.

create table if not exists public.shared_maps (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references auth.users (id) on delete cascade,
  course_id  uuid not null,                  -- the course as saved by the coach
  hash       text not null check (char_length(hash) <= 40),
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  unique (coach_id, course_id),
  check (octet_length(data::text) < 2000000)
);
alter table public.shared_maps enable row level security;

-- True when `coach` coaches the signed-in person right now, and has Pro.
create or replace function public.is_my_coach(coach uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.coach_links l
    where l.coach_id = coach and l.student_id = (select auth.uid()) and l.status = 'approved'
  ) and public.ng_can_coach(coach);
$$;

drop policy if exists "shared_maps: read own and coach's" on public.shared_maps;
create policy "shared_maps: read own and coach's" on public.shared_maps
  for select to authenticated using ((select auth.uid()) = coach_id or public.is_my_coach(coach_id));
drop policy if exists "shared_maps: stop own" on public.shared_maps;
create policy "shared_maps: stop own" on public.shared_maps
  for delete to authenticated using ((select auth.uid()) = coach_id);
-- No insert or update rule: maps are written only by share_map().

-- The coach shares a map, or sends its newest version. Gives back how many students can read it now.
create or replace function public.share_map(p_course uuid, p_hash text, p_data jsonb)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not public.ng_can_coach(me) then raise exception 'Coaching needs NGShot Pro.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.shared_maps where coach_id = me and course_id = p_course)
     and (select count(*) from public.shared_maps where coach_id = me) >= 100 then
    raise exception 'You can share 100 course maps. Stop sharing one first.' using errcode = 'P0001';
  end if;
  insert into public.shared_maps as s (coach_id, course_id, hash, data) values (me, p_course, p_hash, p_data)
  on conflict (coach_id, course_id) do update set hash = excluded.hash, data = excluded.data, updated_at = clock_timestamp()
    where s.hash is distinct from excluded.hash;
  return (select count(*) from public.coach_links where coach_id = me and status = 'approved');
end;
$$;

-- One small question at every sync: what do I share, and what do my coaches share with me? The maps themselves are
-- read only when they are new. `as` is the id a student's copy gets, the same on each of the student's devices.
create or replace function public.map_news()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mine', coalesce((select jsonb_agg(jsonb_build_object('course', s.course_id, 'hash', s.hash)) from public.shared_maps s where s.coach_id = auth.uid()), '[]'::jsonb),
    'students', (select count(*) from public.coach_links l where l.coach_id = auth.uid() and l.status = 'approved'),
    'coach', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'at', s.updated_at, 'osm', s.data -> 'osm', 'by', coalesce(p.full_name, ''),
        'as', md5(s.id::text || auth.uid()::text)::uuid) order by s.updated_at)
      from public.shared_maps s left join public.profiles p on p.id = s.coach_id
      where s.coach_id <> auth.uid() and public.is_my_coach(s.coach_id)
    ), '[]'::jsonb)
  );
$$;

revoke all on public.shared_maps from public, anon, authenticated;
grant select, delete on public.shared_maps to authenticated;
revoke execute on function public.is_my_coach(uuid), public.share_map(uuid, text, jsonb), public.map_news() from public, anon, authenticated;
grant execute on function public.is_my_coach(uuid), public.share_map(uuid, text, jsonb), public.map_news() to authenticated;

notify pgrst, 'reload schema';
