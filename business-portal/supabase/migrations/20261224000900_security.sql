-- Row Level Security, privileges and private storage. Nothing is readable or callable unless it is listed here.

-- Rows a coach may see
create or replace function app.my_students() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select s.id from public.students s join public.coaches c on c.business_id = s.business_id and c.profile_id = auth.uid() and c.status = 'active'
  where s.business_id in (select app.my_biz('coaching.view')) and (s.coach_id = c.id or exists (select 1 from public.coaching_sessions x where x.student_id = s.id and x.coach_id = c.id))
$$;
create or replace function app.my_student_customers() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select customer_id from public.students where id in (select app.my_students())
$$;

do $$
declare t record; v_check text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon, authenticated', t.tablename);
    execute format('grant select, insert, update, delete on public.%I to service_role', t.tablename);
  end loop;

  -- table -> any of these permissions
  for t in select * from (values
    ('business_settings', array['member']), ('business_activities', array['member']), ('payment_methods', array['member']), ('tax_codes', array['member']), ('tax_rules', array['member']), ('coaches', array['member']),
    ('document_prefixes', array['settings.manage']), ('user_invitations', array['users.manage']), ('audit_logs', array['audit.view']), ('compliance_rules', array['tax.view']),
    ('accounts', array['accounting.view', 'banking.view', 'expenses.view', 'reports.view']), ('fiscal_periods', array['accounting.view', 'periods.manage']), ('accounting_period_locks', array['accounting.view', 'periods.manage']),
    ('journal_entries', array['accounting.view', 'transactions.create']), ('journal_entry_lines', array['accounting.view', 'transactions.create']),
    ('suppliers', array['suppliers.view', 'purchases.view', 'expenses.create']), ('bank_accounts', array['banking.view']), ('bank_transactions', array['banking.view']), ('bank_imports', array['banking.view']), ('bank_matches', array['banking.view']), ('bank_reconciliations', array['banking.view']),
    ('coaching_packages', array['coaching.view']), ('coaching_locations', array['coaching.view']),
    ('products', array['inventory.view']), ('product_categories', array['inventory.view', 'tax.view']), ('inventory_locations', array['inventory.view']), ('inventory_items', array['inventory.view']), ('inventory_movements', array['inventory.view']), ('stock_counts', array['inventory.view']), ('stock_count_items', array['inventory.view']),
    ('sales', array['sales.view']), ('sale_items', array['sales.view']), ('purchases', array['purchases.view']), ('purchase_items', array['purchases.view']), ('purchase_receipts', array['purchases.view']), ('purchase_returns', array['purchases.view']),
    ('expense_categories', array['expenses.view', 'expenses.create']), ('fixed_assets', array['tax.view', 'accounting.view']), ('depreciation_runs', array['tax.view', 'accounting.view']),
    ('einvoice_documents', array['tax.view', 'sales.view']), ('einvoice_consolidated_items', array['tax.view', 'sales.view'])) v(tab, perms) loop
    select string_agg(format('business_id in (select app.my_biz(%L))', p), ' or ') into v_check from unnest(t.perms) p;
    execute format('grant select on public.%I to authenticated', t.tab);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t.tab || '_read', t.tab, v_check);
  end loop;
end $$;

grant select on public.businesses, public.profiles, public.business_members, public.permissions, public.role_permissions, public.member_permissions, public.customers, public.students, public.coaching_enrolments, public.coaching_sessions, public.coaching_session_events,
  public.invoices, public.invoice_items, public.credit_notes, public.credit_note_items, public.payments, public.payment_allocations, public.expenses, public.documents, public.document_versions to authenticated;

create policy businesses_read on public.businesses for select to authenticated using (id in (select app.my_biz('member')));
create policy profiles_read on public.profiles for select to authenticated using (id = (select auth.uid())
  or id in (select m.user_id from public.business_members m where m.business_id in (select app.my_biz('users.manage')) or m.business_id in (select app.my_biz('audit.view')) or m.business_id in (select app.my_biz('coaching.manage')) or m.business_id in (select app.my_biz('accounting.view'))));
create policy members_read on public.business_members for select to authenticated using (user_id = (select auth.uid()) or business_id in (select app.my_biz('users.manage')) or business_id in (select app.my_biz('audit.view')) or business_id in (select app.my_biz('coaching.manage')) or business_id in (select app.my_biz('accounting.view')));
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
create policy member_permissions_read on public.member_permissions for select to authenticated using (member_id in (select m.id from public.business_members m where m.user_id = (select auth.uid()) or m.business_id in (select app.my_biz('users.manage'))));

create policy customers_read on public.customers for select to authenticated using (business_id in (select app.my_biz('customers.view')) or business_id in (select app.my_biz('sales.view')) or business_id in (select app.my_biz('coaching.view_all')) or id in (select app.my_student_customers()));
create policy students_read on public.students for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or id in (select app.my_students()));
create policy enrolments_read on public.coaching_enrolments for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or student_id in (select app.my_students()));
create policy sessions_read on public.coaching_sessions for select to authenticated using (business_id in (select app.my_biz('coaching.view_all')) or (business_id in (select app.my_biz('coaching.view')) and coach_id in (select c.id from public.coaches c where c.profile_id = (select auth.uid()))));
create policy session_events_read on public.coaching_session_events for select to authenticated using (session_id in (select id from public.coaching_sessions)); -- sessions policy applies

create policy invoices_read on public.invoices for select to authenticated using (business_id in (select app.my_biz('sales.view')) or business_id in (select app.my_biz('coaching.view_all')) and kind in ('coaching', 'package') or kind in ('coaching', 'package') and customer_id in (select app.my_student_customers()));
create policy invoice_items_read on public.invoice_items for select to authenticated using (invoice_id in (select id from public.invoices));
create policy credit_notes_read on public.credit_notes for select to authenticated using (invoice_id in (select id from public.invoices));
create policy credit_note_items_read on public.credit_note_items for select to authenticated using (credit_note_id in (select id from public.credit_notes));
create policy payments_read on public.payments for select to authenticated using (business_id in (select app.my_biz('payments.record')) or business_id in (select app.my_biz('banking.view')) or business_id in (select app.my_biz('accounting.view'))
  or (activity_id in (select a.id from public.business_activities a where a.code = 'COACH') and customer_id in (select app.my_student_customers())));
create policy allocations_read on public.payment_allocations for select to authenticated using (payment_id in (select id from public.payments) or credit_note_id in (select id from public.credit_notes) or purchase_return_id in (select id from public.purchase_returns));
create policy expenses_read on public.expenses for select to authenticated using (business_id in (select app.my_biz('expenses.view')) or (created_by = (select auth.uid()) and business_id in (select app.my_biz('expenses.create'))));
create policy documents_read on public.documents for select to authenticated using (business_id in (select app.my_biz('member')) and (uploaded_by = (select auth.uid()) or case document_type
  when 'logo' then true when 'product_photo' then business_id in (select app.my_biz('inventory.view')) when 'item_photo' then business_id in (select app.my_biz('inventory.view')) when 'receipt' then business_id in (select app.my_biz('expenses.view'))
  when 'supplier_invoice' then business_id in (select app.my_biz('purchases.view')) when 'statement' then business_id in (select app.my_biz('banking.view')) else business_id in (select app.my_biz('tax.view')) end));
create policy document_versions_read on public.document_versions for select to authenticated using (case document_type when 'invoice' then document_id in (select id from public.invoices) when 'credit_note' then document_id in (select id from public.credit_notes)
  when 'payment' then document_id in (select id from public.payments) when 'sale' then document_id in (select id from public.sales) when 'purchase' then document_id in (select id from public.purchases) when 'expense' then document_id in (select id from public.expenses) else false end);

-- ------------------------------------------------------------------ functions: closed by default
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app') and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' or f.proname in ('my_biz', 'can', 'is_owner', 'my_coach_id', 'my_student', 'my_students', 'my_student_customers') then execute format('grant execute on function %s to service_role', f.sig); end if;
    if f.nspname = 'app' and f.proname in ('my_biz', 'can', 'is_owner', 'my_coach_id', 'my_student', 'my_students', 'my_student_customers') then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.nspname = 'public' and f.proname not in ('create_business', 'check_rate_limit', 'einvoice_authority_update') then execute format('grant execute on function %s to authenticated', f.sig); end if; -- each one checks permissions itself
  end loop;
end $$;

-- ------------------------------------------------------------------ private files: <business id>/<type>/<random name>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('business-files', 'business-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) on conflict (id) do nothing;
create policy business_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'business-files' and array_length(storage.foldername(name), 1) = 2 and case (storage.foldername(name))[2]
  when 'receipt' then (storage.foldername(name))[1] in (select app.my_biz('expenses.create')::text) when 'supplier_invoice' then (storage.foldername(name))[1] in (select app.my_biz('purchases.create')::text)
  when 'product_photo' then (storage.foldername(name))[1] in (select app.my_biz('inventory.manage')::text) when 'item_photo' then (storage.foldername(name))[1] in (select app.my_biz('inventory.manage')::text)
  when 'logo' then (storage.foldername(name))[1] in (select app.my_biz('settings.manage')::text) when 'asset' then (storage.foldername(name))[1] in (select app.my_biz('tax.manage')::text) else false end);
create policy business_files_read on storage.objects for select to authenticated using (bucket_id = 'business-files' and (owner_id = (select auth.uid())::text or name in (select d.file_path from public.documents d)));
-- no update or delete policy: files kept as evidence cannot be replaced or removed from the app
