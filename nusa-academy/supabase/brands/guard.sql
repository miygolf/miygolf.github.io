-- =============================================================================
-- First step of scripts/academy-db.sh, which sets up and updates the database
-- of another academy (brand) that runs this code, e.g. Riise Golf Academy.
-- Marks a brand-new, empty Supabase project as that academy the first time,
-- and refuses any database that is not it: Nusa Golf's live database (or any
-- other) can never be changed by it, even if its address is used by mistake.
-- Needs: select set_config('academy.brand', '<brand>', false);
-- =============================================================================
do $$
declare
  b text := current_setting('academy.brand');
  marked text;
begin
  if to_regclass('academy_admin.instance') is not null then
    select brand into marked from academy_admin.instance limit 1;
    if marked is distinct from b then
      raise exception 'REFUSED: this database belongs to "%", not "%". Nothing was changed.', marked, b;
    end if;
    return;
  end if;
  if to_regclass('public.profiles') is not null or exists (select 1 from auth.users) then
    raise exception 'REFUSED: this database already has the academy tables or sign-in accounts, so it is not a new % project. Nothing was changed.', b;
  end if;
  create schema academy_admin;
  revoke all on schema academy_admin from public, anon, authenticated;
  create table academy_admin.instance (brand text not null, marked_at timestamptz not null default now());
  insert into academy_admin.instance (brand) values (b);
  -- Which migrations this academy has had (scripts/academy-db.sh adds new ones).
  create table academy_admin.migrations (name text primary key, applied_at timestamptz not null default now());
end;
$$;
