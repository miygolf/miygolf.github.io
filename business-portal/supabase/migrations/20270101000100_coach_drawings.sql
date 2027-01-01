-- MIY portal link: what the owner takes as own pay there ("My pay") comes in as an owner drawing.
-- Only the three functions below change: the same as in 20261225000100_coach_link.sql, plus the kind 'drawing'.
alter table public.coach_records drop constraint coach_records_kind_check;
alter table public.coach_records add constraint coach_records_kind_check check (kind in ('student', 'sale', 'size', 'lesson', 'pay', 'end', 'refund', 'expense', 'drawing'));

create or replace function app.coach_unpost(p_business uuid, k public.coach_records) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_why text := 'Changed in MIY portal';
begin
  if k.kind = 'pay' then perform app.void_payment(p_business, k.target, (select payment_date from public.payments where id = k.target), v_why);
  elsif k.kind = 'expense' then perform app.void_expense(p_business, k.target, (select expense_date from public.expenses where id = k.target), v_why);
  elsif k.kind = 'drawing' then -- reversed here by hand already: nothing is left to take out
    if exists (select 1 from public.journal_entries where id = k.target and status = 'posted') then perform app.reverse(k.target, (select transaction_date from public.journal_entries where id = k.target), v_why); end if;
  elsif k.kind = 'sale' then perform app.void_invoice(p_business, k.target, (select issue_date from public.invoices where id = k.target), v_why);
  elsif k.kind = 'lesson' then
    select * into s from public.coaching_sessions where id = k.target for update;
    if s.invoice_id is not null then perform app.void_invoice(p_business, s.invoice_id, (select issue_date from public.invoices where id = s.invoice_id), v_why);
    elsif s.enrolment_id is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed here.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date, v_why); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - s.units, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'cancelled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  elsif k.kind <> 'size' then perform app.fail('Ended packages and refunds are changed by hand.');
  end if;
  if k.kind <> 'size' then delete from public.coach_records where business_id = p_business and ref = k.ref; end if;
end $$;

create or replace function app.coach_post(p_business uuid, l public.coach_link, u jsonb, x jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := u ->> 'unit'; v_kind text := x ->> 'kind'; v_date date := app.dt(x, 'date', app.today()); v_act uuid := app.act(p_business, 'COACH'); v_st public.students; v_target uuid; v_n numeric := 0; v_lines jsonb; v_pk uuid; e public.coaching_enrolments; v_type text := coalesce(app.txt(x, 'type'), 'private');
  v_at timestamptz; v_amt numeric; v_left numeric; v_keep numeric; v_credit numeric; r record; v_use numeric; v_allocs jsonb := '[]'; v_name text := left(app.txt(x, 'name'), 120);
begin
  if v_date < l.start_date then perform app.fail('Dated before ' || to_char(l.start_date, 'FMDD Mon YYYY') || ', the first day of these books. Enter it by hand if it belongs here.'); end if;
  if v_date > app.today() then perform app.fail('The date is in the future.'); end if;
  if v_kind not in ('expense', 'drawing') then
    select s.* into v_st from public.students s join public.coach_records k on k.target = s.id where k.business_id = p_business and k.ref = 'student:' || (u ->> 'student');
    if not found then perform app.fail('The student is not linked yet.'); end if;
    if app.bool(u, 'old') and not exists (select 1 from app.coach_invoices(p_business, v_unit)) then perform app.fail('Add the opening balances first (Import from MIY portal): this began before ' || to_char(l.start_date, 'FMDD Mon YYYY') || '.'); end if;
  end if;

  if v_kind = 'sale' then
    v_n := app.qty(x, 'size');
    v_lines := app.price_lines(p_business, jsonb_build_array(jsonb_build_object('description', v_name || ' (' || trim_scale(v_n) || case when v_n = 1 then ' session)' else ' sessions)' end, 'quantity', '1', 'unit_price', x ->> 'price',
      'activity_id', v_act, 'account_id', app.acc(p_business, 'unearned_coaching'), 'tax_applies', 'coaching')), 0, v_date);
    v_target := app.make_invoice(p_business, v_st.customer_id, v_act, 'package', v_date, null, v_lines, 'From MIY portal');
    select id into v_pk from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
    if v_pk is null then -- a package that is not in the price list here: a hidden one stands in for it
      insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'From MIY portal', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
      select id into v_pk from public.coaching_packages where business_id = p_business and package_name = 'From MIY portal';
    end if;
    insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, paid_sessions, net_amount, recognition_policy)
      values (p_business, v_st.id, v_pk, l.coach_id, v_target, v_name, v_type, v_date, case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end, v_n, v_n, app.sum_of(v_lines, 'net'), (select coaching_recognition from public.business_settings where business_id = p_business));

  elsif v_kind = 'size' then -- lessons added to or taken from a package; n = in total since it was sold (or since the opening balance)
    v_n := (x ->> 'n')::numeric; e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_left := e.purchased_sessions + v_n - coalesce((select n from public.coach_records where business_id = p_business and ref = x ->> 'ref'), 0);
    if v_left < e.completed_sessions or v_left <= 0 or (v_left = e.completed_sessions and e.recognised_amount + e.released_amount < e.net_amount) then perform app.fail('No lessons are left after this change. End the package in MIY portal instead.'); end if;
    update public.coaching_enrolments set paid_sessions = coalesce(paid_sessions, purchased_sessions), purchased_sessions = v_left, status = case when v_left > completed_sessions then 'active' else 'completed' end where id = e.id;

  elsif v_kind = 'lesson' then
    if l.coach_id is null then perform app.fail('Choose the coach of these lessons under Set-up.'); end if;
    v_at := ((v_date::text || ' ' || coalesce(app.txt(x, 'time'), '00:00'))::timestamp at time zone 'Asia/Kuala_Lumpur');
    if x ->> 'mode' = 'package' then e := app.coach_enrolment(p_business, v_unit); if e.id is null then perform app.fail('The package of this lesson is not here.'); end if; end if;
    insert into public.coaching_sessions (business_id, student_id, coach_id, enrolment_id, activity_id, lesson_type, location, lesson_date, duration, fee, units, created_by)
      values (p_business, v_st.id, l.coach_id, e.id, v_act, v_type, left(coalesce(app.txt(x, 'place'), ''), 120), v_at, least(greatest(app.qty(x, 'mins', 60)::integer, 15), 720), case when x ->> 'mode' = 'fee' then app.money(x, 'fee') else 0 end, app.qty(x, 'units', 1), auth.uid()) returning id into v_target;
    perform app.earn_lesson(v_target, v_date, null);
    update public.coaching_sessions set status = case when app.bool(x, 'noshow') then 'no_show' else 'completed' end, completed_at = now() where id = v_target;

  elsif v_kind = 'pay' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select id, balance from app.coach_invoices(p_business, v_unit) where balance > 0 and issue_date <= v_date order by coalesce(opening_ref like '%:owed', false) desc, issue_date, created_at loop
      v_use := least(v_amt, r.balance); exit when v_use <= 0; v_amt := v_amt - v_use; v_allocs := v_allocs || jsonb_build_object('invoice_id', r.id, 'amount', v_use::text);
    end loop;
    v_target := app.receive(p_business, v_st.customer_id, v_date, x || '{"notes":"From MIY portal"}', v_allocs, v_act);

  elsif v_kind = 'end' then -- stopped early: price = what the package costs in the end
    e := app.coach_enrolment(p_business, v_unit);
    if e.id is null or e.status not in ('active', 'completed') then perform app.fail('The package is not open here.'); end if;
    v_credit := app.money(x, 'was') - app.money(x, 'price'); v_left := e.net_amount - e.recognised_amount - e.released_amount; v_target := e.id;
    if v_credit < 0 then perform app.fail('More was kept than the package price. Add the difference by hand.'); end if;
    if v_credit > 0 then perform app.make_credit_note(p_business, e.invoice_id, v_date, 'Stopped early (MIY portal)', jsonb_build_array(jsonb_build_object('invoice_item_id', (select id from public.invoice_items where invoice_id = e.invoice_id limit 1), 'amount', v_credit::text)), false); end if;
    v_keep := v_left - v_credit; -- below zero: less was kept than the lessons already counted as income
    if v_keep <> 0 then perform app.post(p_business, v_date, 'package_end', e.id, 'Package ended: ' || e.package_name, null, v_act, jsonb_build_array(app.ln(app.acc(p_business, 'unearned_coaching'), greatest(v_keep, 0), greatest(-v_keep, 0)), app.ln(app.acc(p_business, 'rev_coaching'), greatest(-v_keep, 0), greatest(v_keep, 0)))); end if;
    update public.coaching_enrolments set recognised_amount = recognised_amount + v_keep, released_amount = released_amount + v_credit, status = 'cancelled' where id = e.id;

  elsif v_kind = 'refund' then
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose the account for "' || coalesce(app.txt(x, 'way'), 'Other') || '" payments under Set-up.'); end if;
    v_amt := app.money(x, 'amount');
    for r in select 'credit_note' t, c.id, c.unallocated_amount a from public.credit_notes c where c.invoice_id in (select id from app.coach_invoices(p_business, v_unit)) and c.unallocated_amount > 0
      union all select 'payment', y.id, y.unallocated_amount from public.payments y join public.coach_records k on k.target = y.id where k.business_id = p_business and k.unit = v_unit and k.kind = 'pay' and y.status = 'posted' and y.unallocated_amount > 0 loop
      v_use := least(v_amt, r.a); exit when v_use <= 0; v_amt := v_amt - v_use;
      v_target := (public.record_refund(p_business, x || jsonb_build_object('source_type', r.t, 'source_id', r.id, 'amount', v_use::text, 'notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    end loop;
    if v_amt > 0 then perform app.fail(app.rm(v_amt) || ' given back is more than this student has as credit here. Record this refund by hand.'); end if;

  elsif v_kind = 'expense' then
    if app.uid(x, 'category_id') is null then perform app.fail('Choose the category for "' || coalesce(app.txt(x, 'cat'), 'Other') || '" under Set-up.'); end if;
    if l.expense_from = '' then perform app.fail('Choose where expenses are paid from under Set-up.'); end if;
    v_target := (public.create_expense(p_business, x || jsonb_build_object('notes', 'From MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
    if (select approval_status from public.expenses where id = v_target) <> 'approved' then perform app.fail('The expense was not approved.'); end if;
  elsif v_kind = 'drawing' then -- the owner's own pay: out of the bank, never an expense
    if app.uid(x, 'bank_account_id') is null then perform app.fail('Choose in MIY portal which account the money came from.'); end if;
    v_target := (public.record_transaction(p_business, jsonb_build_object('type', 'drawing', 'date', v_date, 'amount', x ->> 'amount', 'bank_account_id', x ->> 'bank_account_id', 'description', x ->> 'description', 'reference', 'MIY portal'), gen_random_uuid()) ->> 'id')::uuid;
  else perform app.fail('Unknown record.');
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target, n) values (p_business, app.txt(x, 'ref', true), v_unit, v_kind, app.txt(x, 'hash', true), v_target, v_n)
    on conflict (business_id, ref) do update set hash = excluded.hash, n = excluded.n where coach_records.kind = 'size';
  if not found then perform app.fail('This record was already posted.'); end if;
end $$;

-- 'drawings' tells the server that this update is in place
create or replace function public.coach_state(p_business uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage'); perform app.coach_need(p_business);
  return jsonb_build_object('drawings', true, 'units', (select coalesce(jsonb_object_agg(unit, jsonb_build_object('h', hash, 's', state)), '{}') from public.coach_units where business_id = p_business),
    'records', (select coalesce(jsonb_object_agg(ref, jsonb_build_array(unit, hash)), '{}') from public.coach_records where business_id = p_business));
end $$;
