-- =============================================================================
-- Guided tours: the short "what is this page" walk-through that students,
-- parents and coaches see the first time they open their home page.
--   * One row per person and tour once they finish or skip it, so it is not
--     shown again on any phone or computer they sign in from.
--   * Each person reads and adds only their own rows; nothing else.
-- =============================================================================

create table public.guided_tours_seen (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  tour       text not null check (tour in ('student', 'parent', 'coach')),
  seen_at    timestamptz not null default now(),
  primary key (profile_id, tour)
);
alter table public.guided_tours_seen enable row level security;
revoke all on public.guided_tours_seen from public, anon, authenticated;
grant select, insert on public.guided_tours_seen to authenticated;
comment on table public.guided_tours_seen is
  'Guided tours each person has finished or skipped (student, parent, coach home pages).';

create policy guided_tours_seen_select on public.guided_tours_seen for select to authenticated
  using (profile_id = (select auth.uid()));
create policy guided_tours_seen_insert on public.guided_tours_seen for insert to authenticated
  with check (profile_id = (select auth.uid()));
