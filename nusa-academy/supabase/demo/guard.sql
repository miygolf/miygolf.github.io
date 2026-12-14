-- =============================================================================
-- DEMO PROJECT ONLY. First step of every demo reset (scripts/demo-reset.sh).
-- Marks a brand-new, empty Supabase project as the demo the first time, and
-- refuses any database that is not that demo: the live academy can never be
-- changed by the demo scripts, even if its address is used by mistake.
-- =============================================================================
do $$
begin
  if to_regclass('demo_admin.instance') is not null then
    return; -- the demo, marked on its first run
  end if;
  if to_regclass('public.profiles') is not null or exists (select 1 from auth.users) then
    raise exception 'REFUSED: this database already has the academy tables or sign-in accounts, so it is not a new demo project. Nothing was changed.';
  end if;
  create schema demo_admin;
  revoke all on schema demo_admin from public, anon, authenticated;
  create table demo_admin.instance (marked_at timestamptz not null default now());
  insert into demo_admin.instance default values;
  -- Which migrations the demo has had (scripts/demo-reset.sh adds new ones).
  create table demo_admin.migrations (name text primary key, applied_at timestamptz not null default now());
end;
$$;
