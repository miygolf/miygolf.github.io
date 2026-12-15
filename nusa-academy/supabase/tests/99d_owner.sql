-- =============================================================================
-- Owner role: every permission and the Super Admin portal, but no power over a
-- Super Admin; no one (the Super Admin included) changes an Owner in the app,
-- and only an Owner sees who the Owner is. The role is set only in SQL.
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

-- Nobody makes an Owner in the app: not a manager, not the Super Admin.
select tests.login('a0000000-0000-0000-0000-000000000002');  -- Mia
do $$ begin
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'a manager cannot grant the Owner role');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
do $$ begin
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'the Super Admin cannot grant the Owner role');
  perform tests.assert(not exists (select 1 from public.roles where key = 'owner'), 'the Owner role is not listed to the Super Admin');
end $$;

-- The Owner is set in the database (SQL Editor, as postgres).
reset role;
insert into public.user_roles (user_id, role_id)
  select 'a0000000-0000-0000-0000-0000000000a1', id from public.roles where key = 'owner';
-- (this also makes an audit entry about the Owner's profile)
update public.profiles set status = 'active' where id = 'a0000000-0000-0000-0000-0000000000a1';
set local role authenticated;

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
                       'the Owner cannot remove their own Owner role in the app');
  perform tests.assert(tests.refused($q$select public.set_role_permission('owner', 'reports.generate', false)$q$),
                       'the Owner''s permissions cannot be narrowed');
  perform tests.assert(tests.refused($q$select public.set_role_permission('super_admin', 'reports.generate', false)$q$),
                       'the Super Admin''s permissions cannot be narrowed');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-000000000001', 'super_admin'), 'Ada is still Super Admin');
  perform tests.assert((select status from public.profiles where id = 'a0000000-0000-0000-0000-000000000001') = 'active', 'Ada is still active');
end $$;

-- Nobody else sees the Owner or touches them in the app: not a manager, not the Super Admin.
select tests.login('a0000000-0000-0000-0000-000000000002');  -- Mia
do $$ begin
  perform tests.assert(not exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-0000000000a1'),
                       'a manager does not see the Owner''s profile');
  perform tests.assert(tests.refused($q$select public.set_profile_status('a0000000-0000-0000-0000-0000000000a1', 'suspended')$q$),
                       'a manager cannot suspend the Owner');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'a manager cannot remove the Owner role');
end $$;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
do $$ begin
  perform tests.assert(not exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-0000000000a1'),
                       'the Super Admin does not see the Owner''s profile');
  perform tests.assert(not exists (select 1 from public.user_roles where user_id = 'a0000000-0000-0000-0000-0000000000a1'),
                       'the Super Admin does not see the Owner''s roles');
  perform tests.assert(not exists (select 1 from public.user_roles where role_id = (select id from public.roles r where r.key = 'owner')),
                       'the Super Admin sees no Owner role assignment');
  perform tests.assert(exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-000000000003'),
                       'the Super Admin still sees everyone else');
  perform tests.assert(not exists (select 1 from public.audit_logs
                         where (table_name = 'profiles' and record_id = 'a0000000-0000-0000-0000-0000000000a1')
                            or (table_name = 'user_roles' and coalesce(new_data, old_data) ->> 'user_id' = 'a0000000-0000-0000-0000-0000000000a1')),
                       'the Super Admin sees no audit entry about the Owner');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'role_permissions'
                                 and actor_id = 'a0000000-0000-0000-0000-0000000000a1'),
                       'what the Owner did stays in the audit log');
  perform tests.assert(not exists (select 1 from public.audit_logs a join public.profiles p on p.id = a.actor_id
                                    where a.actor_id = 'a0000000-0000-0000-0000-0000000000a1'),
                       '…with no name');
  perform tests.assert(tests.refused($q$select public.set_profile_status('a0000000-0000-0000-0000-0000000000a1', 'suspended')$q$),
                       'the Super Admin cannot suspend the Owner');
  perform tests.assert(tests.refused($q$select public.revoke_role('a0000000-0000-0000-0000-0000000000a1', 'owner')$q$),
                       'the Super Admin cannot remove the Owner role');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'super_admin')$q$),
                       'the Super Admin cannot change the Owner''s roles');
  perform tests.assert(tests.refused($q$select public.grant_role('a0000000-0000-0000-0000-0000000000a1', 'coach')$q$),
                       'the Super Admin cannot add roles to the Owner');
  perform tests.assert(app_private.user_has_role('a0000000-0000-0000-0000-0000000000a1', 'owner'), 'Olivia is still Owner');
end $$;

-- A second Owner, set in SQL.
reset role;
do $$ begin
  perform tests.assert((select status from public.profiles where id = 'a0000000-0000-0000-0000-0000000000a1') = 'active',
                       'Olivia is still active');
end $$;
insert into public.user_roles (user_id, role_id)
  select 'a0000000-0000-0000-0000-000000000005', id from public.roles where key = 'owner';
set local role authenticated;

-- The Owner may change their own everyday roles, never their Owner role.
select tests.login('a0000000-0000-0000-0000-0000000000a1');  -- Olivia
do $$ begin
  perform tests.assert(exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-0000000000a1')
                       and exists (select 1 from public.profiles where id = 'a0000000-0000-0000-0000-000000000005')
                       and exists (select 1 from public.roles where key = 'owner'),
                       'an Owner sees themself, the other Owner and the Owner role');
  perform tests.assert(exists (select 1 from public.audit_logs where table_name = 'profiles'
                                 and record_id = 'a0000000-0000-0000-0000-0000000000a1'),
                       'an Owner sees the audit entries about Owners');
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
