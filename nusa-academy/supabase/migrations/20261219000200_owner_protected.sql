-- =============================================================================
-- An Owner is protected from the Super Admin too.
--
-- A Super Admin can still make someone Owner. From then on nobody changes that
-- person's account in the app: no one removes their Owner role, changes their
-- other roles or suspends them (an Owner may still add or remove their own
-- non-admin roles, such as Coach). An Owner is removed only in the database
-- (Supabase SQL Editor, see DEPLOYMENT.md). The Owner still cannot change a
-- Super Admin, grant Super Admin or Owner, as before.
-- =============================================================================

create or replace function app_private.assert_can_change_user(p_user_id uuid, p_role_key text default null)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app_private.has_permission('users.manage') then
    raise exception 'You do not have permission to manage users' using errcode = '42501';
  end if;
  if app_private.user_has_role(p_user_id, 'super_admin') and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can change a Super Admin''s account' using errcode = '42501', hint = 'SUPER_ADMIN_PROTECTED';
  end if;
  if app_private.user_has_role(p_user_id, 'owner')
     and (p_user_id is distinct from auth.uid() or p_role_key is null or p_role_key in ('owner', 'super_admin')) then
    raise exception 'An Owner''s account cannot be changed in the app' using errcode = '42501', hint = 'OWNER_PROTECTED';
  end if;
  if app_private.is_super_admin() then
    return;
  end if;
  if p_role_key in ('super_admin', 'owner') then
    raise exception 'Only a Super Admin can grant or remove the % role', p_role_key using errcode = '42501';
  end if;
  if p_role_key = 'manager' and not app_private.is_owner() then
    raise exception 'Only a Super Admin or the Owner can grant or remove the manager role' using errcode = '42501';
  end if;
end;
$$;

-- The Owner rule now lives in assert_can_change_user.
create or replace function public.set_profile_status(p_user_id uuid, p_status public.profile_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.assert_can_change_user(p_user_id);
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own account status' using errcode = 'P0001', hint = 'SELF_STATUS';
  end if;
  if not app_private.is_admin() and app_private.user_has_role(p_user_id, 'manager') then
    raise exception 'Only a Super Admin or the Owner can change an admin account' using errcode = '42501';
  end if;
  update public.profiles set status = p_status where id = p_user_id;
end;
$$;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
