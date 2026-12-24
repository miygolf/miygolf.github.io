-- The stock cost method (weighted average or first in, first out) may change only while there has never been any stock:
-- changing it later would mix two methods in the same pile. The settings screen already says so; this makes it true.
create or replace function app.lock_costing_method() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.inventory_movements where business_id = new.business_id) then
    perform app.fail('The cost of stock can only change before you have stock.');
  end if;
  return new;
end $$;
revoke all on function app.lock_costing_method() from public, anon, authenticated;
drop trigger if exists costing_method_locked on public.business_settings;
create trigger costing_method_locked before update of costing_method on public.business_settings
  for each row when (old.costing_method is distinct from new.costing_method) execute function app.lock_costing_method();
