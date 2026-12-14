-- =============================================================================
-- DEMO PROJECT ONLY. Wipes every person and record, ready for demo/data.sql.
-- Run by scripts/demo-reset.sh, after guard.sql and any new migrations.
--
-- Safety: it refuses any database not marked as the demo by guard.sql, which
-- marks only a brand-new, empty project: the live academy can never be wiped.
-- =============================================================================

do $$
begin
  if to_regclass('demo_admin.instance') is null then
    raise exception 'REFUSED: this database is not marked as the NUSA demo (supabase/demo/guard.sql). Nothing was changed.';
  end if;
  -- First reset: keep the settings, permissions, payment methods and terms the
  -- migrations made, so each reset starts from those of a new academy.
  if to_regclass('demo_admin.baseline_role_permissions') is null then
    create table demo_admin.baseline_role_permissions as select role_id, permission_key from public.role_permissions;
    create table demo_admin.baseline_system_settings as select key, value, description, is_public from public.system_settings;
    create table demo_admin.baseline_payment_methods as select to_jsonb(p) as r from public.payment_methods p;
  end if;
  if to_regclass('demo_admin.baseline_terms') is null then
    create table demo_admin.baseline_terms as select to_jsonb(t) as r from public.terms_versions t;
  end if;
  -- Defaults that newer migrations added since then join the baseline.
  insert into demo_admin.baseline_system_settings
    select key, value, description, is_public from public.system_settings s
    where not exists (select 1 from demo_admin.baseline_system_settings b where b.key = s.key);
  insert into demo_admin.baseline_role_permissions
    select role_id, permission_key from public.role_permissions
    where permission_key not in (select permission_key from demo_admin.baseline_role_permissions);
  insert into demo_admin.baseline_payment_methods
    select to_jsonb(p) from public.payment_methods p
    where not exists (select 1 from demo_admin.baseline_payment_methods b where b.r ->> 'key' = p.key);
end;
$$;

-- Every table except the fixed lists of roles and permissions.
do $$
declare
  v_tables text;
begin
  select string_agg(format('%I.%I', schemaname, tablename), ', ')
    into v_tables
  from pg_tables
  where (schemaname = 'public' and tablename not in ('roles', 'permissions'))
     or schemaname = 'app_private';
  execute 'truncate table ' || v_tables || ' restart identity cascade';
end;
$$;

-- Sign-in accounts (their sessions and identities go with them).
delete from auth.users;

-- Back to the settings, permissions, payment methods and terms of a new academy.
insert into public.system_settings (key, value, description, is_public)
  select key, value, description, is_public from demo_admin.baseline_system_settings;
insert into public.role_permissions (role_id, permission_key)
  select role_id, permission_key from demo_admin.baseline_role_permissions;
insert into public.payment_methods
  select (jsonb_populate_record(null::public.payment_methods, r)).* from demo_admin.baseline_payment_methods;
insert into public.terms_versions
  select (jsonb_populate_record(null::public.terms_versions, r)).* from demo_admin.baseline_terms;
