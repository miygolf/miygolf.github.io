-- MIY Golf Outsource: cloud sync table (safe to run more than once).
-- Run in Supabase > SQL Editor. Only the signed-in owner can see or change their own rows.
create table if not exists public.outsource_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  col text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  u bigint not null default 0,
  srv_at timestamptz not null default clock_timestamp(),
  primary key (user_id, col, id)
);
create index if not exists outsource_records_srv on public.outsource_records (user_id, srv_at);

alter table public.outsource_records enable row level security;
drop policy if exists outsource_own on public.outsource_records;
create policy outsource_own on public.outsource_records for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A phone with older data can never overwrite a newer edit made on the other phone.
create or replace function public.outsource_records_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.u < old.u then
    return null;
  end if;
  new.srv_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists outsource_records_guard on public.outsource_records;
create trigger outsource_records_guard before insert or update on public.outsource_records
  for each row execute function public.outsource_records_guard();

grant select, insert, update, delete on public.outsource_records to authenticated;
