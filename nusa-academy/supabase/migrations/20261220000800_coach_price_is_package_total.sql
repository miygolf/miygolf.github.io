-- =============================================================================
-- A coach's price for a package programme can be the WHOLE package price (for
-- example "Package of 5 Lesson" = RM 1,199 for that coach), not a per-lesson
-- price. packages.coach_price_is_total (default on) says which: on = the
-- coach's price is used as it is (less the discount); off = coach price x lessons.
-- =============================================================================
alter table public.packages add column coach_price_is_total boolean not null default true;

create or replace function app_private.package_price_for(p_package_id uuid, p_coach_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k public.packages%rowtype;
  v_prog uuid;
  v_base numeric;
begin
  select * into k from public.packages where id = p_package_id;
  if k.id is null then
    return null;
  end if;
  if not k.price_per_coach or p_coach_id is null then
    return k.price_myr;
  end if;
  select pr.id into v_prog
  from public.programmes pr
  where pr.is_active and pr.max_participants = 1
    and (not exists (select 1 from public.package_programmes x where x.package_id = k.id)
         or pr.id in (select x.programme_id from public.package_programmes x where x.package_id = k.id))
  order by pr.sort_order, pr.name
  limit 1;
  v_base := app_private.lesson_price(p_coach_id, v_prog, null);
  if v_base is null then
    return k.price_myr;
  end if;
  if k.coach_price_is_total then
    return round(v_base * (100 - k.discount_percent) / 100.0, 0);
  end if;
  return round(v_base * k.credits * (100 - k.discount_percent) / 100.0, 0);
end;
$$;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;
