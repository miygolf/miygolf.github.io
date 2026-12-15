-- =============================================================================
-- Owner role: every permission and the Super Admin portal, but no power over a
-- Super Admin; and no one (the Super Admin included) changes an Owner in the app.
-- Rolled back at the end.
-- People from suite 10: …01 Ada (Super Admin), …02 Mia (Manager), …03 Coach Aiman,
-- …05 Sam (student). New here: …a1 Olivia, the Owner.
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

create or replace function tests.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return sqlerrm not like 'TEST FAILED%';
end $$;
grant execute on function tests.refused(text) to authenticated;

begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-0000000000a1', 'owner@nusa.test', '{"account_type":"staff_invite","full_name":"Olivia Owner"}');
-- Mia may manage users here, to show that the limits below are about roles.
insert into public.role_permissions (role_id, permission_key)
  select id, 'users.manage' from public.roles where key = 'manager' on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
  select id, 'users.view' from public.roles where key = 'manager' on conflict do nothing;

set local role authenticated;

-- A manager can never make an Owner.
select tests.login('a0000000-0000-0000-0000-000000000002');  -- Mia
do $$ begin
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'a manager cannot grant the Owner role');
end $$;

-- The Super Admin makes Olivia the Owner.
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'owner');

select tests.login('a0000000-0000-0000-0000-0000000000a1');  -- Olivia
do $$ begin
  perform tests.assert(app_private.is_owner() and app_private.is_admin() and not app_private.is_super_admin(), 'Olivia is Owner, not Super Admin');
  perform tests.assert(jsonb_array_length(public.get_my_access() -> 'permissions') = (select count(*) from public.permissions),
                       'the Owner holds every permission');
  perform tests.assert(public.get_my_access() -> 'roles' ? 'owner', 'get_my_access lists the owner role');

  -- What an Owner may do.
  perform public.grant_role('a0000000-0000-0000-0000-000000000003', 'manager');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-000000000003', 'manager'), 'the Owner can grant Manager');
  perform public.revoke_role('a0000000-0000-0000-0000-000000000003', 'manager');
  perform tests.assert(not app_private.user_has_role('a0000000-0000-0000-0000-000000000003', 'manager'), 'the Owner can remove Manager');
  perform public.set_profile_status('a0000000-0000-0000-0000-000000000002', 'suspended');
  perform public.set_profile_status('a0000000-0000-0000-0000-000000000002', 'active');
  perform public.set_role_permission('manager', 'reports.generate', false);
  perform public.set_role_permission('manager', 'reports.generate', true);
  insert into public.system_settings (key, value) values ('test.owner_setting', '1');

  -- What an Owner may not do.
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'super_admin')$q$),
                       'the Owner cannot make themself Super Admin');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-000000000005', 'super_admin')$q$),
                       'the Owner cannot make anyone Super Admin');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-000000000005', 'owner')$q$),
                       'the Owner cannot make another Owner');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-000000000001', 'super_admin')$q$),
                       'the Owner cannot remove the Super Admin role');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-000000000001', 'coach')$q$),
                       'the Owner cannot change a Super Admin''s roles');
  perform tests.assert(tests.refused($q$select public.set_profile_status('a0000000-0000-0000-0000-000000000001', 'suspended')$q$),
                       'the Owner cannot suspend the Super Admin');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'the Owner role is changed only by a Super Admin');
  perform tests.assert(tests.refused($q$select public.set_role_permission('owner', 'reports.generate', false)$q$),
                       'the Owner''s permissions cannot be narrowed');
  perform tests.assert(tests.refused($q$select public.set_role_permission('super_admin', 'reports.generate', false)$q$),
                       'the Super Admin''s permissions cannot be narrowed');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-000000000001', 'super_admin'), 'Ada is still Super Admin');
  perform tests.assert((select status from public.profiles where id = 'a0000000-0000-0000-0000-000000000001') = 'active', 'Ada is still active');
end $$;

-- Nobody touches the Owner in the app: not a manager, not the Super Admin.
select tests.login('a0000000-0000-0000-0000-000000000002');  -- Mia
do $$ begin
  perform tests.assert(tests.refused($q$select public.set_profile_status('a0000000-0000-0000-0000-0000000000a1', 'suspended')$q$),
                       'a manager cannot suspend the Owner');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'a manager cannot remove the Owner role');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
do $$ begin
  perform tests.assert(tests.refused($q$select public.set_profile_status('a0000000-0000-0000-0000-0000000000a1', 'suspended')$q$),
                       'the Super Admin cannot suspend the Owner');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'the Super Admin cannot remove the Owner role');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'super_admin')$q$),
                       'the Super Admin cannot change the Owner''s roles');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'coach')$q$),
                       'the Super Admin cannot add roles to the Owner');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-0000000000a1', 'owner')
                       and (select status from public.profiles where id = 'a0000000-0000-0000-0000-0000000000a1') = 'active',
                       'Olivia is still an active Owner');
  -- The Super Admin can still make someone else Owner (once).
  perform public.grant_role('a0000000-0000-0000-0000-000000000005', 'owner');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-000000000005', 'owner'), 'the Super Admin can make someone Owner');
end $$;

-- The Owner may change their own everyday roles, never their Owner role.
select tests.login('a0000000-0000-0000-0000-0000000000a1');  -- Olivia
do $$ begin
  perform public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'coach');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-0000000000a1', 'coach'), 'the Owner can add Coach to themself');
  perform public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'coach');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-000000000005', 'owner')$q$),
                       'one Owner cannot remove another');
end $$;

-- In the database (SQL Editor, as postgres) an Owner can be removed.
reset role;
delete from public.user_roles where user_id = 'a0000000-0000-0000-0000-0000000000a1'
  and role_id = (select id from public.roles where key = 'owner');
do $$ begin
  perform tests.assert(not app_private.user_has_role('a0000000-0000-0000-0000-0000000000a1', 'owner'), 'SQL removes an Owner');
end $$;
rollback;

select 'owner suite passed' as result;
