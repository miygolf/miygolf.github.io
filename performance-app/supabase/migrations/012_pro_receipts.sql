-- NGShot — Phase 14: a receipt for every NGShot Pro payment.
-- Run once in Supabase after 011_pro.sql: SQL Editor → New query → paste → Run. Safe to run again.
--
-- A paid code gets a receipt number, the amount and the name to print when it is made. The buyer sees the
-- receipt once they have used the code, the owner at any time. A free code has none.

alter table public.ng_codes
  add column if not exists no int unique,
  add column if not exists amount numeric(10, 2) check (amount >= 0),
  add column if not exists payer text;
create sequence if not exists public.ng_receipt_no;
revoke all on sequence public.ng_receipt_no from public, anon, authenticated;
-- Paid codes from before there were receipts (RM 49 each). Their name was typed as "only you see this", so it is not printed.
update public.ng_codes c set amount = 49, no = x.no
  from (select code, nextval('public.ng_receipt_no') no
        from (select code from public.ng_codes where kind = 'paid' and no is null and stopped_at is null order by made_at) o) x
  where c.code = x.code;

drop function if exists public.ng_make_code(text, text);
create or replace function public.ng_make_code(p_kind text, p_note text default '', p_amount numeric default 49)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  k text := '';
  who text := left(btrim(coalesce(p_note, '')), 80);
  paid boolean := coalesce(p_kind, '') = 'paid';
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..11 loop
    k := k || case when i in (4, 8) then '-' else '' end || substr(a, get_byte(b, i) % 32 + 1, 1);
  end loop;
  insert into public.ng_codes (code, kind, note, no, amount, payer) values (k, p_kind, who,
    case when paid then nextval('public.ng_receipt_no') end,
    case when paid then coalesce(p_amount, 49) end,
    case when paid then nullif(who, '') end);
  return k;
end;
$$;

create or replace function public.ng_list_codes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ng_is_owner(auth.uid()) then raise exception 'Only for the owner' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'note', c.note, 'made', c.made_at,
      'used', c.used_at, 'stopped', c.stopped_at, 'email', u.email, 'until', p.until,
      'no', c.no, 'amount', c.amount, 'payer', c.payer, 'days', c.days) order by c.made_at desc)
    from (select * from public.ng_codes order by made_at desc limit 500) c
    left join auth.users u on u.id = c.used_by
    left join public.ng_pro p on p.user_id = c.used_by
  ), '[]'::jsonb);
end;
$$;

-- The receipts of the person signed in: only codes they used themselves, newest first.
create or replace function public.ng_receipts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'no', c.no, 'amount', c.amount, 'payer', c.payer,
    'email', u.email, 'made', c.made_at, 'stopped', c.stopped_at, 'days', c.days) order by c.used_at desc), '[]'::jsonb)
  from public.ng_codes c join auth.users u on u.id = c.used_by
  where c.used_by = auth.uid() and c.no is not null;
$$;

revoke execute on function public.ng_make_code(text, text, numeric), public.ng_receipts() from public, anon, authenticated;
grant execute on function public.ng_make_code(text, text, numeric), public.ng_receipts() to authenticated;

notify pgrst, 'reload schema';
