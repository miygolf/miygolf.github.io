-- Contacts, coaching and stock.

-- ------------------------------------------------------------------ contacts
-- Saving checks updated_at: if someone else changed the record first, nothing is overwritten.
create or replace function app.stale(p jsonb, p_current timestamptz) returns void language plpgsql immutable as $$
begin
  if app.txt(p, 'updated_at') is not null and (p ->> 'updated_at')::timestamptz <> p_current then perform app.fail('Someone else changed this record. Reload the page to see the latest version.'); end if;
end $$;

create or replace function app.save_contact(p_table text, p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_name text := app.txt(p, 'name', true); v_phone text := app.txt(p, 'phone'); v_email text := lower(app.txt(p, 'email')); v_ts timestamptz; v_dup text; v_idt text := app.txt(p, 'id_type');
begin
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform app.fail('Enter a valid email address.'); end if;
  if v_phone is not null and v_phone !~ '^[0-9+() -]{6,25}$' then perform app.fail('Enter a valid phone number.'); end if;
  execute format('select name from public.%I where business_id = $1 and id is distinct from $2 and (phone_key = nullif(right(regexp_replace(coalesce($3, ''''), ''\D'', '''', ''g''), 9), '''') or email = $4) limit 1', p_table)
    into v_dup using p_business, v_id, v_phone, v_email;
  if v_dup is not null then perform app.fail('This phone or email already belongs to ' || v_dup || '.'); end if;
  if v_id is null then
    execute format('insert into public.%I (business_id, name) values ($1, $2) returning id', p_table) into v_id using p_business, v_name;
  else
    execute format('select updated_at from public.%I where id = $1 and business_id = $2 for update', p_table) into v_ts using v_id, p_business;
    if v_ts is null then perform app.fail('Record not found.'); end if;
    perform app.stale(p, v_ts);
  end if;
  execute format('update public.%I set name = $2, phone = $3, email = $4, address = $5, city = $6, postcode = $7, state = $8, country = coalesce($9, ''MYS''), id_type = $10, id_number = $11, tax_identification = $12, sst_number = $13, notes = coalesce($14, ''''), is_active = $15 where id = $1', p_table)
    using v_id, v_name, v_phone, v_email, app.txt(p, 'address'), app.txt(p, 'city'), app.txt(p, 'postcode'), app.txt(p, 'state'), app.txt(p, 'country'), v_idt, app.txt(p, 'id_number'), upper(app.txt(p, 'tax_identification')), app.txt(p, 'sst_number'), app.txt(p, 'notes'), app.bool(p, 'is_active', true);
  return v_id;
exception when unique_violation then perform app.fail('A record with this name, phone or email already exists.');
  when check_violation then perform app.fail('Check the details and try again.');
end $$;

create or replace function public.save_customer(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'customers.manage');
  if exists (select 1 from public.customers where id = app.uid(p, 'id') and is_walk_in) then perform app.fail('The walk-in customer cannot be changed.'); end if;
  return app.save_contact('customers', p_business, p);
end $$;
create or replace function public.save_supplier(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.need(p_business, 'suppliers.manage');
  v := app.save_contact('suppliers', p_business, p);
  update public.suppliers set contact_name = app.txt(p, 'contact_name'), products_supplied = coalesce(app.txt(p, 'products_supplied'), ''), supplier_type = coalesce(app.txt(p, 'supplier_type'), 'company') where id = v;
  return v;
end $$;

-- ------------------------------------------------------------------ coaching set-up
create or replace function public.save_coach(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_prof uuid := app.uid(p, 'profile_id');
begin
  perform app.need(p_business, 'coaching.manage');
  if v_prof is not null and not exists (select 1 from public.business_members where business_id = p_business and user_id = v_prof) then perform app.fail('Choose a team member.'); end if;
  if v_id is null then insert into public.coaches (business_id, display_name) values (p_business, app.txt(p, 'display_name', true)) returning id into v_id; end if;
  update public.coaches set display_name = app.txt(p, 'display_name', true), phone = app.txt(p, 'phone'), profile_id = v_prof, status = case when app.bool(p, 'is_active', true) then 'active' else 'inactive' end where id = v_id and business_id = p_business;
  if not found then perform app.fail('Coach not found.'); end if;
  return v_id;
exception when unique_violation then perform app.fail('That login is already linked to another coach.');
end $$;

create or replace function public.save_package(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); k public.coaching_packages;
begin
  perform app.need(p_business, 'coaching.manage');
  if v_id is null then insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price) values (p_business, app.txt(p, 'package_name', true), app.txt(p, 'lesson_type', true), 1, 0) returning id into v_id;
  else select * into k from public.coaching_packages where id = v_id and business_id = p_business for update; if not found then perform app.fail('Package not found.'); end if; perform app.stale(p, k.updated_at); end if;
  update public.coaching_packages set package_name = app.txt(p, 'package_name', true), lesson_type = app.txt(p, 'lesson_type', true), session_count = app.qty(p, 'session_count')::integer, price = app.money(p, 'price'),
    duration_minutes = app.qty(p, 'duration_minutes', 60)::integer, validity_days = app.txt(p, 'validity_days')::integer, is_active = app.bool(p, 'is_active', true) where id = v_id;
  return v_id;
exception when unique_violation then perform app.fail('A package with this name already exists.');
  when check_violation or invalid_text_representation then perform app.fail('Check the lesson type, sessions, length and validity.');
end $$;

create or replace function public.save_coaching_location(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id');
begin
  perform app.need(p_business, 'coaching.manage');
  if v_id is null then insert into public.coaching_locations (business_id, name) values (p_business, app.txt(p, 'name', true)) returning id into v_id;
  else update public.coaching_locations set name = app.txt(p, 'name', true), is_active = app.bool(p, 'is_active', true) where id = v_id and business_id = p_business; end if;
  return v_id;
exception when unique_violation then perform app.fail('That location already exists.');
end $$;

-- A student is a customer who takes lessons. p: {id?, customer_id?, name, phone, email, coach_id, registration_date, handicap, notes}
create or replace function public.save_student(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_cust uuid := app.uid(p, 'customer_id'); v_coach uuid := app.uid(p, 'coach_id'); s public.students;
begin
  perform app.need(p_business, 'coaching.record');
  if not app.can(p_business, 'coaching.view_all') then
    v_coach := app.my_coach_id(p_business);
    if v_coach is null then perform app.fail('Your login is not linked to a coach yet. Ask the owner.'); end if;
    if v_id is not null and not app.my_student(p_business, v_id) then perform app.fail('You can change only your own students.'); end if;
    if v_id is null and v_cust is not null then perform app.fail('Ask the owner or manager to add an existing customer as a student.'); end if;
  end if;
  if v_coach is not null and not exists (select 1 from public.coaches where id = v_coach and business_id = p_business) then perform app.fail('Choose a coach.'); end if;
  if v_id is not null then
    select * into s from public.students where id = v_id and business_id = p_business for update;
    if not found then perform app.fail('Student not found.'); end if;
    perform app.stale(p, s.updated_at);
    if not app.can(p_business, 'coaching.view_all') then v_coach := s.coach_id; end if;
    update public.customers set name = app.txt(p, 'name', true), phone = app.txt(p, 'phone'), email = lower(app.txt(p, 'email')) where id = s.customer_id;
    update public.students set coach_id = v_coach, handicap = app.txt(p, 'handicap'), notes = coalesce(app.txt(p, 'notes'), ''), registration_date = app.dt(p, 'registration_date', s.registration_date), is_active = app.bool(p, 'is_active', true) where id = v_id;
    return v_id;
  end if;
  if v_cust is null then v_cust := app.save_contact('customers', p_business, (p - 'id' - 'notes' - 'updated_at')); end if;
  if not exists (select 1 from public.customers where id = v_cust and business_id = p_business and not is_walk_in) then perform app.fail('Choose a customer.'); end if;
  insert into public.students (business_id, customer_id, coach_id, registration_date, handicap, notes) values (p_business, v_cust, v_coach, app.dt(p, 'registration_date', app.today()), app.txt(p, 'handicap'), coalesce(app.txt(p, 'notes'), '')) returning id into v_id;
  return v_id;
exception when unique_violation then perform app.fail('This person is already a student, or the phone or email is already used.');
end $$;

-- ------------------------------------------------------------------ packages sold: the money is a liability until lessons are given
-- p: {student_id, package_id, coach_id, date, due_date, price?, discount, notes, renewed_from, payments: [...]}
create or replace function public.sell_package(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; k public.coaching_packages; s public.students; v_date date := app.dt(p, 'date', app.today()); v_price numeric; v_act uuid; v_lines jsonb; v_inv uuid; v_id uuid; v_coach uuid;
begin
  perform app.need(p_business, 'coaching.record');
  r := app.idem_begin(p_business, p_key, 'sell_package', p); if r is not null then return r; end if;
  select * into s from public.students where id = app.uid(p, 'student_id', true) and business_id = p_business;
  if not found or not app.my_student(p_business, s.id) then perform app.fail('Choose a student.'); end if;
  select * into k from public.coaching_packages where id = app.uid(p, 'package_id', true) and business_id = p_business and is_active;
  if not found then perform app.fail('Choose a package.'); end if;
  v_price := app.money(p, 'price', k.price);
  if (v_price <> k.price or app.money(p, 'discount', 0) > 0) and not app.can(p_business, 'coaching.manage') then perform app.fail('Only a manager can change the package price.'); end if;
  v_coach := coalesce(app.uid(p, 'coach_id'), s.coach_id);
  if v_coach is not null and not exists (select 1 from public.coaches where id = v_coach and business_id = p_business) then perform app.fail('Choose a coach.'); end if;
  v_act := app.act(p_business, 'COACH');
  v_lines := app.price_lines(p_business, jsonb_build_array(jsonb_build_object('description', k.package_name || ' (' || k.session_count || case when k.session_count = 1 then ' session)' else ' sessions)' end, 'quantity', '1', 'unit_price', v_price,
    'activity_id', v_act, 'account_id', app.acc(p_business, 'unearned_coaching'), 'tax_applies', 'coaching')), app.money(p, 'discount', 0), v_date);
  v_inv := app.make_invoice(p_business, s.customer_id, v_act, 'package', v_date, app.dt(p, 'due_date', v_date + (select invoice_due_days from public.business_settings where business_id = p_business)), v_lines, app.txt(p, 'notes'));
  insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, net_amount, recognition_policy, renewed_from)
    values (p_business, s.id, k.id, v_coach, v_inv, k.package_name, k.lesson_type, v_date, v_date + k.validity_days, k.session_count, app.sum_of(v_lines, 'net'), (select coaching_recognition from public.business_settings where business_id = p_business),
      (select id from public.coaching_enrolments where id = app.uid(p, 'renewed_from') and student_id = s.id)) returning id into v_id;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
  perform app.receive_many(p_business, v_inv, v_date, p -> 'payments');
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', v_id, 'invoice_id', id, 'number', invoice_number, 'balance', balance) from public.invoices where id = v_inv));
end $$;

create or replace function app.need_session(p_business uuid, p_id uuid) returns public.coaching_sessions
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions;
begin
  perform app.need(p_business, 'coaching.record');
  select * into s from public.coaching_sessions where id = p_id and business_id = p_business for update;
  if not found or not (app.can(p_business, 'coaching.view_all') or s.coach_id = app.my_coach_id(p_business)) then perform app.fail('Lesson not found.'); end if;
  return s;
end $$;

-- Moves value from liability to revenue when a package session is used, or bills a single lesson.
create or replace function app.earn_lesson(p_session uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_amt numeric; v_k integer; v_je uuid; v_act uuid; v_inv uuid; v_cust uuid; d record; v_bal numeric; v_who text;
begin
  select * into s from public.coaching_sessions where id = p_session for update;
  select st.customer_id, c.name into v_cust, v_who from public.students st join public.customers c on c.id = st.customer_id where st.id = s.student_id;
  v_act := s.activity_id;
  if s.enrolment_id is not null then
    select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
    if e.status <> 'active' or e.completed_sessions >= e.purchased_sessions then perform app.fail('This package has no sessions left.'); end if;
    v_k := e.completed_sessions + 1;
    v_amt := case when v_k = e.purchased_sessions then e.net_amount - e.recognised_amount - e.released_amount
                  when e.recognition_policy = 'on_completion' then 0
                  else round(e.net_amount * v_k / e.purchased_sessions, 2) - e.recognised_amount end;
    if v_amt > 0 then
      v_je := app.post(s.business_id, p_date, 'lesson', s.id, 'Lesson ' || v_k || ' of ' || e.purchased_sessions || ', ' || e.package_name || ', ' || v_who, null, v_act,
        jsonb_build_array(app.ln(app.acc(s.business_id, 'unearned_coaching'), v_amt, 0), app.ln(app.acc(s.business_id, 'rev_coaching'), 0, v_amt)));
    end if;
    update public.coaching_enrolments set completed_sessions = v_k, recognised_amount = recognised_amount + v_amt, status = case when v_k = purchased_sessions then 'completed' else 'active' end where id = e.id;
    update public.coaching_sessions set recognised_amount = v_amt, recognition_entry_id = v_je where id = s.id;
  elsif s.fee > 0 then
    v_inv := app.make_invoice(s.business_id, v_cust, v_act, 'coaching', p_date, null, app.price_lines(s.business_id, jsonb_build_array(jsonb_build_object(
      'description', case s.lesson_type when 'private' then 'Private lesson' when 'group' then 'Group lesson' when 'on_course_9' then '9-hole on-course coaching' when 'on_course_18' then '18-hole on-course coaching' when 'programme' then 'Training programme' else 'Coaching' end
        || ', ' || to_char(s.lesson_date at time zone 'Asia/Kuala_Lumpur', 'DD Mon YYYY') || case when s.location <> '' then ', ' || s.location else '' end,
      'quantity', '1', 'unit_price', s.fee, 'activity_id', v_act, 'account_id', app.acc(s.business_id, 'rev_coaching'), 'tax_applies', 'coaching')), 0, p_date), '');
    update public.coaching_sessions set invoice_id = v_inv, recognised_amount = (select total - tax_amount from public.invoices where id = v_inv) where id = s.id;
    for d in select id, unallocated_amount from public.payments where session_id = s.id and status = 'posted' and unallocated_amount > 0 order by payment_date loop -- deposits taken for this lesson
      select balance into v_bal from public.invoices where id = v_inv;
      exit when v_bal = 0;
      perform app.apply(s.business_id, 'payment', d.id, 'invoice', v_inv, least(v_bal, d.unallocated_amount), p_date);
    end loop;
    perform app.receive_many(s.business_id, v_inv, p_date, p_payments);
  end if;
end $$;

-- p: {student_ids: [], coach_id, use_package: bool, enrolment_id?, lesson_type, lesson_at (ISO), duration, location, fee, notes, completed: bool, payments: [...]}
create or replace function public.create_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_coach uuid := app.uid(p, 'coach_id'); v_at timestamptz; v_ids uuid[]; v_st uuid; v_enr uuid; v_group uuid; v_id uuid; v_fee numeric; v_done boolean := app.bool(p, 'completed'); v_out jsonb := '[]'; v_day date; v_pkg boolean := app.bool(p, 'use_package'); v_type text := app.txt(p, 'lesson_type', true);
begin
  perform app.need(p_business, 'coaching.record');
  r := app.idem_begin(p_business, p_key, 'create_lesson', p); if r is not null then return r; end if;
  if not app.can(p_business, 'coaching.view_all') then v_coach := app.my_coach_id(p_business); end if;
  if not exists (select 1 from public.coaches where id = v_coach and business_id = p_business and status = 'active') then perform app.fail('Choose a coach.'); end if;
  begin v_at := app.txt(p, 'lesson_at', true)::timestamptz; exception when others then perform app.fail('Enter the lesson date and time.'); end;
  v_day := (v_at at time zone 'Asia/Kuala_Lumpur')::date;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p -> 'student_ids', '[]')) x;
  if coalesce(array_length(v_ids, 1), 0) = 0 then perform app.fail('Choose a student.'); end if;
  if array_length(v_ids, 1) > 30 then perform app.fail('At most 30 students in one lesson.'); end if;
  if array_length(v_ids, 1) > 1 then v_group := gen_random_uuid(); end if;
  v_fee := case when v_pkg then 0 else app.money(p, 'fee', 0) end;
  if v_done and v_day > app.today() then perform app.fail('A future lesson cannot be marked as done.'); end if;
  if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then
    perform app.need(p_business, 'payments.record', 'coaching.payments');
    if not v_done or v_pkg or v_group is not null then perform app.fail('Record the payment on the lesson after saving it.'); end if;
  end if;
  foreach v_st in array v_ids loop
    if not exists (select 1 from public.students where id = v_st and business_id = p_business) or not app.my_student(p_business, v_st) then perform app.fail('Choose a student.'); end if;
    v_enr := null;
    if v_pkg then
      select e.id into v_enr from public.coaching_enrolments e where e.student_id = v_st and e.status = 'active' and (app.uid(p, 'enrolment_id') is null or e.id = app.uid(p, 'enrolment_id')) and (e.expiry_date is null or e.expiry_date >= v_day)
        and e.purchased_sessions - e.completed_sessions - (select count(*) from public.coaching_sessions c where c.enrolment_id = e.id and c.status = 'scheduled') > 0
        order by e.expiry_date nulls last, e.created_at limit 1 for update;
      if v_enr is null then perform app.fail((select c.name from public.students s join public.customers c on c.id = s.customer_id where s.id = v_st) || ' has no package session left for this date.'); end if;
    end if;
    insert into public.coaching_sessions (business_id, student_id, coach_id, enrolment_id, activity_id, group_id, lesson_type, location, lesson_date, duration, fee, coaching_notes, created_by)
      values (p_business, v_st, v_coach, v_enr, app.act(p_business, 'COACH'), v_group, v_type, coalesce(app.txt(p, 'location'), ''), v_at, app.qty(p, 'duration', 60)::integer, v_fee, coalesce(app.txt(p, 'notes'), ''), auth.uid()) returning id into v_id;
    insert into public.coaching_session_events (business_id, session_id, event, new_date, created_by) values (p_business, v_id, 'scheduled', v_at, auth.uid());
    if v_done then
      perform app.earn_lesson(v_id, v_day, p -> 'payments');
      update public.coaching_sessions set status = 'completed', completed_at = now() where id = v_id;
      insert into public.coaching_session_events (business_id, session_id, event, created_by) values (p_business, v_id, 'completed', auth.uid());
    end if;
    v_out := v_out || to_jsonb(v_id);
  end loop;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id, 'ids', v_out));
exception when check_violation then perform app.fail('Check the lesson type and length.');
end $$;

-- p: {session_id, action: complete|cancel|no_show|reschedule|reopen, charge?: bool, date?, new_at?, reason?, notes?, payments?}
create or replace function public.update_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; s public.coaching_sessions; v_action text := app.txt(p, 'action', true); v_day date; v_new timestamptz; v_reason text := app.txt(p, 'reason'); v_inv public.invoices; e public.coaching_enrolments;
begin
  s := app.need_session(p_business, app.uid(p, 'session_id', true));
  r := app.idem_begin(p_business, p_key, 'update_lesson', p); if r is not null then return r; end if;
  v_day := (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date;
  if v_action = 'notes' then update public.coaching_sessions set coaching_notes = coalesce(app.txt(p, 'notes'), '') where id = s.id; return app.idem_end(p_business, p_key, jsonb_build_object('id', s.id)); end if;
  if v_action in ('complete', 'cancel', 'no_show', 'reschedule') and s.status <> 'scheduled' then perform app.fail('This lesson is already ' || replace(s.status, '_', ' ') || '.'); end if;
  if v_action = 'complete' or (v_action = 'no_show' and app.bool(p, 'charge')) then
    if v_day > app.today() then perform app.fail('A future lesson cannot be closed yet.'); end if;
    if jsonb_array_length(coalesce(p -> 'payments', '[]')) > 0 then perform app.need(p_business, 'payments.record', 'coaching.payments'); end if;
    perform app.earn_lesson(s.id, app.dt(p, 'date', v_day), p -> 'payments');
    update public.coaching_sessions set status = case v_action when 'complete' then 'completed' else 'no_show' end, completed_at = now(), coaching_notes = coalesce(app.txt(p, 'notes'), coaching_notes) where id = s.id;
  elsif v_action in ('cancel', 'no_show') then
    if v_action = 'cancel' and v_reason is null then perform app.fail('Give a reason.'); end if;
    update public.coaching_sessions set status = case v_action when 'cancel' then 'cancelled' else 'no_show' end where id = s.id;
  elsif v_action = 'reschedule' then
    begin v_new := app.txt(p, 'new_at', true)::timestamptz; exception when others then perform app.fail('Enter the new date and time.'); end;
    update public.coaching_sessions set lesson_date = v_new, location = coalesce(app.txt(p, 'location'), location) where id = s.id;
  elsif v_action = 'reopen' then -- undo a mistake: the accounting is reversed, never erased
    perform app.need(p_business, 'journals.reverse', 'coaching.manage');
    if s.status = 'scheduled' then perform app.fail('This lesson is still open.'); end if;
    if v_reason is null then perform app.fail('Give a reason.'); end if;
    if s.invoice_id is not null then
      select * into v_inv from public.invoices where id = s.invoice_id for update;
      if v_inv.amount_paid > 0 or v_inv.amount_credited > 0 then perform app.fail('Invoice ' || v_inv.invoice_number || ' has payments or credits. Void those first.'); end if;
      perform app.reverse(v_inv.journal_entry_id, greatest(app.today(), v_inv.issue_date), v_reason);
      update public.invoices set status = 'void' where id = v_inv.id;
    elsif s.enrolment_id is not null and s.completed_at is not null then
      select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
      if e.status not in ('active', 'completed') then perform app.fail('The package is closed.'); end if;
      if s.recognised_amount > 0 and exists (select 1 from public.coaching_sessions x where x.enrolment_id = e.id and x.completed_at > s.completed_at) then perform app.fail('Reopen the latest lesson of this package first.'); end if;
      if s.recognition_entry_id is not null then perform app.reverse(s.recognition_entry_id, app.today(), v_reason); end if;
      update public.coaching_enrolments set completed_sessions = completed_sessions - 1, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  else perform app.fail('Unknown action.');
  end if;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, new_date, reason, created_by)
    values (p_business, s.id, case v_action when 'complete' then 'completed' when 'cancel' then 'cancelled' when 'reschedule' then 'rescheduled' when 'reopen' then 'reopened' else 'no_show' end, s.lesson_date, v_new, v_reason, auth.uid());
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status, 'invoice_id', invoice_id) from public.coaching_sessions where id = s.id));
end $$;

-- Ends a package early. expire: what is left becomes income. refund: a credit note for refund_amount (before tax), the rest becomes income.
create or replace function public.end_package(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; e public.coaching_enrolments; v_mode text := app.txt(p, 'mode', true); v_date date := app.dt(p, 'date', app.today()); v_left numeric; v_ref numeric := 0; v_cn uuid; v_item uuid; v_reason text := app.txt(p, 'reason', true); v_keep numeric;
begin
  perform app.need(p_business, 'coaching.manage');
  r := app.idem_begin(p_business, p_key, 'end_package', p); if r is not null then return r; end if;
  select * into e from public.coaching_enrolments where id = app.uid(p, 'enrolment_id', true) and business_id = p_business for update;
  if not found or e.status <> 'active' then perform app.fail('This package is not active.'); end if;
  v_left := e.net_amount - e.recognised_amount - e.released_amount;
  if v_mode = 'refund' then
    perform app.need(p_business, 'sales.refund');
    v_ref := app.money(p, 'refund_amount');
    if v_ref <= 0 or v_ref > v_left then perform app.fail('The credit must be between RM 0.01 and ' || app.rm(v_left) || ' (value of the unused sessions).'); end if;
    select id into v_item from public.invoice_items where invoice_id = e.invoice_id;
    v_cn := app.make_credit_note(p_business, e.invoice_id, v_date, v_reason, jsonb_build_array(jsonb_build_object('invoice_item_id', v_item, 'amount', v_ref)), false);
  elsif v_mode <> 'expire' then perform app.fail('Choose what to do with the unused sessions.');
  end if;
  v_keep := v_left - v_ref;
  if v_keep > 0 then
    perform app.post(p_business, v_date, 'package_end', e.id, 'Package ended: ' || e.package_name || ' (' || v_reason || ')', null, app.act(p_business, 'COACH'),
      jsonb_build_array(app.ln(app.acc(p_business, 'unearned_coaching'), v_keep, 0), app.ln(app.acc(p_business, 'rev_coaching'), 0, v_keep)));
  end if;
  update public.coaching_enrolments set recognised_amount = recognised_amount + v_keep, released_amount = released_amount + v_ref, status = case v_mode when 'expire' then 'expired' else 'cancelled' end where id = e.id;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, reason, created_by) select p_business, id, 'cancelled', lesson_date, 'Package ended', auth.uid() from public.coaching_sessions where enrolment_id = e.id and status = 'scheduled';
  update public.coaching_sessions set status = 'cancelled' where enrolment_id = e.id and status = 'scheduled';
  return app.idem_end(p_business, p_key, jsonb_build_object('id', e.id, 'credit_note_id', v_cn));
end $$;

-- ------------------------------------------------------------------ stock engine
create or replace function app.inv_account(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.acc(p_business, case p_class when 'new' then 'inventory_new' else 'inventory_preloved' end) $$;
create or replace function app.cogs_account(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.acc(p_business, case p_class when 'new' then 'cogs_new' else 'cogs_preloved' end) $$;
create or replace function app.class_activity(p_business uuid, p_class text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select app.act(p_business, case p_class when 'new' then 'NEW' else 'PRE' end) $$;
create or replace function app.default_location(p_business uuid) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.inventory_locations where business_id = p_business and is_default $$;

-- Locks the product: all stock changes of one product happen one after another.
create or replace function app.lock_product(p_business uuid, p_product uuid) returns public.products
language plpgsql security definer set search_path = public, pg_temp as $$
declare x public.products;
begin
  select * into x from public.products where id = p_product and business_id = p_business for update;
  if not found then perform app.fail('Choose a product.'); end if;
  return x;
end $$;

create or replace function app.move(p_item uuid, p_type text, p_qty numeric, p_cost numeric, p_ref text, p_ref_id uuid, p_date date, p_reason text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.inventory_movements (business_id, product_id, inventory_item_id, location_id, movement_type, quantity, unit_cost, total_cost, reference_type, reference_id, movement_date, reason, created_by)
  select business_id, product_id, id, location_id, p_type, p_qty, case when p_qty = 0 then 0 else round(abs(p_cost / p_qty), 4) end, p_cost, p_ref, p_ref_id, p_date, p_reason, auth.uid() from public.inventory_items where id = p_item
$$;

-- Puts stock in at an exact total cost. x: extra fields for individually tracked pieces.
create or replace function app.stock_in(p_business uuid, p_product uuid, p_location uuid, p_qty numeric, p_cost numeric, p_type text, p_ref text, p_ref_id uuid, p_date date, p_reason text default null, x jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; v_loc uuid := coalesce(p_location, app.default_location(p_business)); v_id uuid; v_serial text := app.txt(x, 'serial_number');
begin
  pr := app.lock_product(p_business, p_product);
  if not exists (select 1 from public.inventory_locations where id = v_loc and business_id = p_business and is_active) then perform app.fail('Choose a stock location.'); end if;
  if pr.track_individually then
    if p_qty <> 1 then perform app.fail(pr.product_name || ' is tracked piece by piece: use quantity 1 per line.'); end if;
    if v_serial is not null and exists (select 1 from public.inventory_items where business_id = p_business and lower(serial_number) = lower(v_serial) and quantity > 0) then perform app.fail('Serial number ' || v_serial || ' is already in stock.'); end if;
    insert into public.inventory_items (business_id, product_id, location_id, is_individual, serial_number, condition, acquisition_cost, total_cost, quantity, status, supplier_id, seller_name, listing_price, inspection_notes, acquired_at, purchase_item_id)
      values (p_business, p_product, v_loc, true, v_serial, app.txt(x, 'condition'), p_cost, p_cost, 1, coalesce(app.txt(x, 'status'), 'available'), app.uid(x, 'supplier_id'), app.txt(x, 'seller_name'), coalesce(app.money(x, 'listing_price', 0), 0), coalesce(app.txt(x, 'inspection_notes'), ''), p_date, app.uid(x, 'purchase_item_id')) returning id into v_id;
  else
    if (select costing_method from public.business_settings where business_id = p_business) = 'weighted_average' then
      select id into v_id from public.inventory_items where product_id = p_product and location_id = v_loc and not is_individual order by (quantity > 0) desc, acquired_at, created_at limit 1 for update;
    end if;
    if v_id is not null then update public.inventory_items set quantity = quantity + p_qty, total_cost = total_cost + p_cost where id = v_id;
    else insert into public.inventory_items (business_id, product_id, location_id, is_individual, total_cost, quantity, acquired_at) values (p_business, p_product, v_loc, false, p_cost, p_qty, p_date) returning id into v_id; end if;
  end if;
  perform app.move(v_id, p_type, p_qty, p_cost, p_ref, p_ref_id, p_date, p_reason);
  return v_id;
end $$;

-- Takes stock out and returns its exact cost. Never lets stock go below zero.
create or replace function app.stock_out(p_business uuid, p_product uuid, p_item uuid, p_location uuid, p_qty numeric, p_type text, p_ref text, p_ref_id uuid, p_date date, p_reason text default null, p_status text default 'sold') returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.products; i public.inventory_items; v_need numeric := p_qty; v_take numeric; v_cost numeric; v_total numeric := 0; v_have numeric;
begin
  pr := app.lock_product(p_business, p_product);
  if pr.track_individually then
    select * into i from public.inventory_items where id = p_item and product_id = p_product and business_id = p_business for update;
    if not found then perform app.fail('Choose which piece of ' || pr.product_name || '.'); end if;
    if i.quantity = 0 then perform app.fail(pr.product_name || ' ' || coalesce(i.serial_number, '') || ' is no longer in stock.'); end if;
    if p_qty <> 1 then perform app.fail('Quantity must be 1 for a tracked piece.'); end if;
    v_cost := i.total_cost;
    perform app.move(i.id, p_type, -1, -v_cost, p_ref, p_ref_id, p_date, p_reason);
    update public.inventory_items set quantity = 0, total_cost = 0, status = p_status, reserved_for_sale = null where id = i.id;
    return v_cost;
  end if;
  select coalesce(sum(quantity), 0) into v_have from public.inventory_items where product_id = p_product and not is_individual and (p_location is null or location_id = p_location);
  if v_have < p_qty then perform app.fail('Not enough stock: ' || pr.product_name || ' has ' || to_char(v_have, 'FM999990.##') || ' on hand.'); end if;
  for i in select x.* from public.inventory_items x join public.inventory_locations l on l.id = x.location_id where x.product_id = p_product and not x.is_individual and x.quantity > 0 and (p_location is null or x.location_id = p_location)
           order by (p_location is null and l.is_default) desc, x.acquired_at, x.created_at for update of x loop
    v_take := least(v_need, i.quantity);
    v_cost := case when v_take = i.quantity then i.total_cost else round(i.total_cost * v_take / i.quantity, 2) end; -- the last unit takes what is left, so value never drifts
    perform app.move(i.id, p_type, -v_take, -v_cost, p_ref, p_ref_id, p_date, p_reason);
    update public.inventory_items set quantity = quantity - v_take, total_cost = total_cost - v_cost where id = i.id;
    v_total := v_total + v_cost; v_need := v_need - v_take;
    exit when v_need = 0;
  end loop;
  return v_total;
end $$;

create or replace function public.save_product(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); x public.products; v_class text := app.txt(p, 'classification', true); v_track boolean; v_sku text := upper(app.txt(p, 'sku')); v_cat uuid := app.uid(p, 'category_id', true); v_used boolean;
begin
  perform app.need(p_business, 'inventory.manage');
  if not exists (select 1 from public.product_categories where id = v_cat and business_id = p_business) then perform app.fail('Choose a category.'); end if;
  v_track := app.bool(p, 'track_individually', v_class <> 'new');
  if v_sku is null then v_sku := app.next_number(p_business, 'sku', app.today()); end if;
  if v_id is not null then
    select * into x from public.products where id = v_id and business_id = p_business for update;
    if not found then perform app.fail('Product not found.'); end if;
    perform app.stale(p, x.updated_at);
    v_used := exists (select 1 from public.inventory_movements where product_id = v_id);
    if v_used and (v_class <> x.classification or v_track <> x.track_individually) then perform app.fail('The type of a product with stock history cannot change. Create a new product instead.'); end if;
  else insert into public.products (business_id, sku, product_name, category_id, classification) values (p_business, v_sku, app.txt(p, 'product_name', true), v_cat, v_class) returning id into v_id; end if;
  update public.products set sku = v_sku, product_name = app.txt(p, 'product_name', true), brand = coalesce(app.txt(p, 'brand'), ''), model = coalesce(app.txt(p, 'model'), ''), category_id = v_cat, classification = v_class, track_individually = v_track,
    description = coalesce(app.txt(p, 'description'), ''), selling_price = app.money(p, 'selling_price', 0), minimum_stock = app.money(p, 'minimum_stock', 0), supplier_id = app.uid(p, 'supplier_id'), classification_code = app.txt(p, 'classification_code'), is_active = app.bool(p, 'is_active', true)
    where id = v_id;
  return v_id;
exception when unique_violation then perform app.fail('SKU ' || v_sku || ' is already used.');
  when check_violation then perform app.fail('Check the SKU (letters, numbers, dashes) and the other details.');
  when foreign_key_violation then perform app.fail('Choose a supplier from the list.');
end $$;

create or replace function public.save_inventory_setup(p_business uuid, p jsonb) returns uuid -- {what: location|category, id?, name, is_default?, is_active}
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := app.uid(p, 'id'); v_name text := app.txt(p, 'name', true);
begin
  perform app.need(p_business, 'inventory.manage');
  if app.txt(p, 'what') = 'location' then
    if v_id is null then insert into public.inventory_locations (business_id, location_name) values (p_business, v_name) returning id into v_id; end if;
    if app.bool(p, 'is_default') then update public.inventory_locations set is_default = false where business_id = p_business and is_default and id <> v_id; end if;
    if not app.bool(p, 'is_active', true) and exists (select 1 from public.inventory_items where location_id = v_id and quantity > 0) then perform app.fail('Move the stock out of this location first.'); end if;
    update public.inventory_locations set location_name = v_name, is_default = is_default or app.bool(p, 'is_default'), is_active = app.bool(p, 'is_active', true) or is_default where id = v_id and business_id = p_business;
  else
    if v_id is null then insert into public.product_categories (business_id, name) values (p_business, v_name) returning id into v_id;
    else update public.product_categories set name = v_name, is_active = app.bool(p, 'is_active', true) where id = v_id and business_id = p_business; end if;
  end if;
  return v_id;
exception when unique_violation then perform app.fail('That name already exists.');
end $$;

-- Details of one used club. Costs are not edited here: they come from purchases and expenses.
create or replace function public.save_item(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.inventory_items; v_status text := app.txt(p, 'status');
begin
  perform app.need(p_business, 'inventory.manage');
  select * into i from public.inventory_items where id = app.uid(p, 'id', true) and business_id = p_business and is_individual for update;
  if not found then perform app.fail('Item not found.'); end if;
  perform app.stale(p, i.updated_at);
  v_status := coalesce(v_status, i.status);
  if v_status <> i.status then
    if i.quantity = 0 then perform app.fail('This item has left the stock.'); end if;
    if i.reserved_for_sale is not null then perform app.fail('This item is reserved for an order. Cancel the order first.'); end if;
    if v_status not in ('available', 'reserved', 'under_inspection', 'under_repair', 'returned') then perform app.fail('Sell or write off the item with the matching action.'); end if;
  end if;
  update public.inventory_items set serial_number = app.txt(p, 'serial_number'), condition = app.txt(p, 'condition'), listing_price = app.money(p, 'listing_price', 0), seller_name = app.txt(p, 'seller_name'), inspection_notes = coalesce(app.txt(p, 'inspection_notes'), ''), status = v_status where id = i.id;
  return i.id;
exception when unique_violation then perform app.fail('That serial number is already in stock.');
  when check_violation then perform app.fail('Choose a condition from the list.');
end $$;

-- p: {kind: opening|in|out|write_off, product_id, item_id?, location_id?, quantity, unit_cost?, reason, date, serial_number, condition, ...}
create or replace function public.adjust_stock(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; pr public.products; v_kind text := app.txt(p, 'kind', true); v_q numeric := app.qty(p, 'quantity', 1); v_cost numeric; v_date date := app.dt(p, 'date', app.today()); v_ref uuid := gen_random_uuid(); v_item uuid; v_act uuid; v_reason text := app.txt(p, 'reason'); v_inv uuid; v_je uuid;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'adjust_stock', p); if r is not null then return r; end if;
  pr := app.lock_product(p_business, app.uid(p, 'product_id', true));
  v_act := app.class_activity(p_business, pr.classification); v_inv := app.inv_account(p_business, pr.classification);
  if v_kind in ('opening', 'in') then
    if v_kind = 'in' and v_reason is null then perform app.fail('Give a reason.'); end if;
    v_cost := round(app.money(p, 'unit_cost') * v_q, 2);
    v_item := app.stock_in(p_business, pr.id, app.uid(p, 'location_id'), v_q, v_cost, case v_kind when 'opening' then 'opening' else 'adjustment_in' end, 'adjustment', v_ref, v_date, v_reason, p);
    if v_cost > 0 then v_je := app.post(p_business, v_date, 'stock_adjustment', v_ref, case v_kind when 'opening' then 'Opening stock: ' else 'Stock added: ' end || pr.product_name, pr.sku, v_act,
      jsonb_build_array(app.ln(v_inv, v_cost, 0), app.ln(app.acc(p_business, case v_kind when 'opening' then 'opening_equity' else 'stock_adjust' end), 0, v_cost))); end if;
  elsif v_kind in ('out', 'write_off') then
    if v_reason is null then perform app.fail('Give a reason.'); end if;
    v_item := app.uid(p, 'item_id');
    if exists (select 1 from public.inventory_items where id = v_item and reserved_for_sale is not null) then perform app.fail('This item is reserved for an order.'); end if;
    v_cost := app.stock_out(p_business, pr.id, v_item, app.uid(p, 'location_id'), v_q, case v_kind when 'out' then 'adjustment_out' else 'write_off' end, 'adjustment', v_ref, v_date, v_reason, 'written_off');
    if v_cost > 0 then v_je := app.post(p_business, v_date, 'stock_adjustment', v_ref, case v_kind when 'out' then 'Stock removed: ' else 'Stock written off: ' end || pr.product_name || ' (' || v_reason || ')', pr.sku, v_act,
      jsonb_build_array(app.ln(app.acc(p_business, 'stock_adjust'), v_cost, 0), app.ln(v_inv, 0, v_cost))); end if;
  else perform app.fail('Unknown adjustment.');
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_ref, 'item_id', v_item, 'cost', v_cost, 'journal_id', v_je));
end $$;

create or replace function public.transfer_stock(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; pr public.products; v_from uuid := app.uid(p, 'from_location_id', true); v_to uuid := app.uid(p, 'to_location_id', true); v_ref uuid := gen_random_uuid(); v_cost numeric; v_q numeric := app.qty(p, 'quantity', 1); v_date date := app.dt(p, 'date', app.today()); i public.inventory_items;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'transfer_stock', p); if r is not null then return r; end if;
  if v_from = v_to then perform app.fail('Choose two different locations.'); end if;
  if not exists (select 1 from public.inventory_locations where id = v_to and business_id = p_business and is_active) then perform app.fail('Choose where the stock goes.'); end if;
  pr := app.lock_product(p_business, app.uid(p, 'product_id', true));
  if pr.track_individually then
    select * into i from public.inventory_items where id = app.uid(p, 'item_id', true) and product_id = pr.id and location_id = v_from and quantity = 1 for update;
    if not found then perform app.fail('That piece is not at this location.'); end if;
    perform app.move(i.id, 'transfer_out', -1, -i.total_cost, 'transfer', v_ref, v_date, app.txt(p, 'reason'));
    update public.inventory_items set location_id = v_to where id = i.id;
    perform app.move(i.id, 'transfer_in', 1, i.total_cost, 'transfer', v_ref, v_date, app.txt(p, 'reason'));
  else
    v_cost := app.stock_out(p_business, pr.id, null, v_from, v_q, 'transfer_out', 'transfer', v_ref, v_date, app.txt(p, 'reason'));
    perform app.stock_in(p_business, pr.id, v_to, v_q, v_cost, 'transfer_in', 'transfer', v_ref, v_date, app.txt(p, 'reason'));
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_ref));
end $$;

-- p: {location_id, date, notes, items: [{product_id, counted}]}. Pooled products only; used clubs are checked piece by piece.
create or replace function public.record_stock_count(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_id uuid := gen_random_uuid(); v_loc uuid := app.uid(p, 'location_id', true); v_date date := app.dt(p, 'date', app.today()); x jsonb; pr public.products; v_have numeric; v_count numeric; v_cost numeric; v_avg numeric; v_j jsonb := '[]'; v_je uuid; v_act uuid; n integer := 0;
begin
  perform app.need(p_business, 'inventory.adjust');
  r := app.idem_begin(p_business, p_key, 'record_stock_count', p); if r is not null then return r; end if;
  if v_date <> app.today() then perform app.fail('A stock count is recorded on the day it is done.'); end if;
  insert into public.stock_counts (id, business_id, count_number, location_id, count_date, notes, created_by) values (v_id, p_business, app.next_number(p_business, 'stock_count', v_date), v_loc, v_date, coalesce(app.txt(p, 'notes'), ''), auth.uid());
  for x in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) order by value ->> 'product_id' loop
    if app.txt(x, 'counted') is null then continue; end if;
    v_count := app.money(x, 'counted'); pr := app.lock_product(p_business, app.uid(x, 'product_id', true));
    if pr.track_individually then perform app.fail(pr.product_name || ' is tracked piece by piece. Write off missing pieces one by one.'); end if;
    select coalesce(sum(quantity), 0) into v_have from public.inventory_items where product_id = pr.id and location_id = v_loc;
    insert into public.stock_count_items (stock_count_id, business_id, product_id, expected_quantity, counted_quantity) values (v_id, p_business, pr.id, v_have, v_count);
    n := n + 1; v_act := app.class_activity(p_business, pr.classification);
    if v_count < v_have then
      v_cost := app.stock_out(p_business, pr.id, null, v_loc, v_have - v_count, 'count_loss', 'stock_count', v_id, v_date);
      v_j := v_j || app.ln(app.acc(p_business, 'stock_adjust'), v_cost, 0, v_act, pr.product_name) || app.ln(app.inv_account(p_business, pr.classification), 0, v_cost, v_act, pr.product_name);
    elsif v_count > v_have then
      select coalesce((select sum(total_cost) / nullif(sum(quantity), 0) from public.inventory_items where product_id = pr.id), (select unit_cost from public.inventory_movements where product_id = pr.id and unit_cost > 0 order by created_at desc limit 1), 0) into v_avg;
      v_cost := round(v_avg * (v_count - v_have), 2);
      perform app.stock_in(p_business, pr.id, v_loc, v_count - v_have, v_cost, 'count_gain', 'stock_count', v_id, v_date);
      v_j := v_j || app.ln(app.inv_account(p_business, pr.classification), v_cost, 0, v_act, pr.product_name) || app.ln(app.acc(p_business, 'stock_adjust'), 0, v_cost, v_act, pr.product_name);
    end if;
  end loop;
  if n = 0 then perform app.fail('Enter at least one counted quantity.'); end if;
  if exists (select 1 from jsonb_array_elements(v_j) l where (l ->> 'dr')::numeric + (l ->> 'cr')::numeric > 0) then
    v_je := app.post(p_business, v_date, 'stock_count', v_id, 'Stock count', null, coalesce(v_act, app.act(p_business, 'NEW')), v_j);
    update public.stock_counts set journal_entry_id = v_je where id = v_id;
  end if;
  return app.idem_end(p_business, p_key, jsonb_build_object('id', v_id));
end $$;
