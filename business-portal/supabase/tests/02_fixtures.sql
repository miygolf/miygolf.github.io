-- One business, one person per role, helpers with short names.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.my', '{"full_name":"Olive Owner"}'), ('00000000-0000-0000-0000-0000000000a2', 'manager@test.my', '{"full_name":"Mira Manager"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'coach@test.my', '{"full_name":"Cody Coach"}'), ('00000000-0000-0000-0000-0000000000a4', 'sales@test.my', '{"full_name":"Sam Sales"}'),
  ('00000000-0000-0000-0000-0000000000a5', 'accountant@test.my', '{"full_name":"Aida Accountant"}'), ('00000000-0000-0000-0000-0000000000a6', 'stranger@test.my', '{"full_name":"Stan Stranger"}');
select public.create_business('00000000-0000-0000-0000-0000000000a1', '{"legal_name":"Test Golf Enterprise","registration_number":"202600000001"}');
insert into public.business_members (business_id, user_id, role) select b.id, u.id, u.r from public.businesses b, (values ('00000000-0000-0000-0000-0000000000a2'::uuid, 'manager'), ('00000000-0000-0000-0000-0000000000a3', 'coach'), ('00000000-0000-0000-0000-0000000000a4', 'sales'), ('00000000-0000-0000-0000-0000000000a5', 'accountant')) u(id, r);

create function test.biz() returns uuid language sql stable security definer as $$ select id from public.businesses limit 1 $$;
create function test.as(p_role text) returns void language sql as $$
  select test.reset(); select test.as_user(('00000000-0000-0000-0000-0000000000a' || case p_role when 'owner' then 1 when 'manager' then 2 when 'coach' then 3 when 'sales' then 4 when 'accountant' then 5 else 6 end)::uuid) $$;
create function test.id(p_sql text) returns text language plpgsql security definer as $$ declare v text; begin execute p_sql into v; return v; end $$; -- looks things up without RLS
create function test.bank() returns text language sql as $$ select test.id('select id from public.bank_accounts where account_name = ''Maybank''') $$;
create function test.cash() returns text language sql as $$ select test.id('select id from public.bank_accounts where kind = ''cash''') $$;
create function test.pay(p_amt numeric) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('amount', p_amt, 'method', 'duitnow_qr', 'bank_account_id', test.bank())) $$;
-- signed balance (debit positive) of a system account
create function test.bal(p_key text) returns numeric language sql stable security definer as $$
  select coalesce(sum(l.debit - l.credit), 0)::numeric(14,2) from public.journal_entry_lines l join public.accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.journal_entry_id where a.system_key = p_key and e.status in ('posted', 'reversed') $$;
create function test.bankbal() returns numeric language sql stable security definer as $$
  select coalesce(sum(l.debit - l.credit), 0)::numeric(14,2) from public.journal_entry_lines l join public.bank_accounts b on b.ledger_account_id = l.account_id join public.journal_entries e on e.id = l.journal_entry_id where b.account_name = 'Maybank' and e.status in ('posted', 'reversed') $$;
create function test.books(p_label text) returns void language plpgsql security definer as $$ declare r jsonb := app.books_check(test.biz()); begin
  if not (r ->> 'ok')::boolean then raise exception 'FAIL [books after %]: %', p_label, (select jsonb_agg(x) from jsonb_array_elements(r -> 'checks') x where (x ->> 'difference')::numeric <> 0); end if;
  raise notice 'ok   books agree with the ledger: %', p_label; end $$;
create function test.pl(p_field text, p_act text default null) returns numeric language sql stable security definer as $$ select (app.pl_totals(test.biz(), null, app.today(), (select id from public.business_activities where code = p_act)) ->> p_field)::numeric(14,2) $$;
create function test.k() returns uuid language sql volatile as $$ select gen_random_uuid() $$;

select test.as('owner');
begin; select test.as('owner'); select public.save_bank_account(test.biz(), '{"account_name":"Maybank","kind":"bank","bank_name":"Maybank","account_number":"5141 2345 6789","opening_balance":"10000","opening_date":"2026-01-01"}');
select public.save_customer(test.biz(), '{"name":"Ahmad Student","phone":"012-345 6789"}'); select public.save_customer(test.biz(), '{"name":"Beng Buyer","phone":"0167778888","email":"beng@test.my"}');
select public.save_supplier(test.biz(), '{"name":"Golf Wholesale","phone":"0377771111"}'); select public.save_supplier(test.biz(), '{"name":"Pak Man","supplier_type":"individual","phone":"0191112222"}');
select public.save_product(test.biz(), jsonb_build_object('product_name','New Driver X','sku','DRV-X','classification','new','category_id',test.id('select id from public.product_categories where name=''Drivers'''),'selling_price','1500','minimum_stock','1'));
select public.save_product(test.biz(), jsonb_build_object('product_name','Used Iron Set','sku','USED-IRON','classification','preloved','category_id',test.id('select id from public.product_categories where name=''Irons'''),'selling_price','800'));
commit;
create function test.cust(p text) returns text language sql as $$ select test.id(format('select id from public.customers where name like %L', p || '%')) $$;
create function test.supp(p text) returns text language sql as $$ select test.id(format('select id from public.suppliers where name like %L', p || '%')) $$;
create function test.prod(p text) returns text language sql as $$ select test.id(format('select id from public.products where sku = %L', p)) $$;
