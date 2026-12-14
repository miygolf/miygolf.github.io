-- =============================================================================
-- Guided tours for the Super Admin and Manager home pages too.
-- Same table and rules as 20261214000100_guided_tours.sql: only the list of
-- tours grows.
-- =============================================================================

alter table public.guided_tours_seen drop constraint guided_tours_seen_tour_check;
alter table public.guided_tours_seen
  add constraint guided_tours_seen_tour_check
  check (tour in ('student', 'parent', 'coach', 'manager', 'admin'));
comment on table public.guided_tours_seen is
  'Guided tours each person has finished or skipped (student, parent, coach, manager and admin home pages).';
