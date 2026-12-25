-- Link with the MIY coach portal: one way, from there to here. The server reads the coach portal and sends what changed to
-- public.coach_sync, which posts each record once. Nothing is ever written to the coach portal.
--   coach_link     one row: the sign-in (encrypted by the server; no browser can read this table), the start day and the accounts to use
--   coach_units    one row per student, package, single lesson and expense: done, waiting for the owner, or left out
--   coach_records  what was posted for it (a sale, a lesson, a payment ...), so that nothing is posted twice and changes can be followed
create table public.coach_link (
  business_id uuid primary key references public.businesses (id),
  coach_user uuid, email text not null default '', session text,
  start_date date not null,
  coach_id uuid,
  accounts jsonb not null default '{}',      -- payment type in the coach portal > bank or cash account
  expense_from text not null default '',     -- bank or cash account, or 'owner'
  categories jsonb not null default '{}',    -- expense type in the coach portal > expense category
  seen timestamptz,                          -- how new the last records were; older ones are refused
  done timestamptz, ran_at timestamptz, busy_until timestamptz, error text, held integer not null default 0, late integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (business_id, coach_id) references public.coaches (business_id, id)
);
create table public.coach_units (
  business_id uuid not null references public.businesses (id),
  unit text not null check (char_length(unit) between 1 and 120),
  kind text not null check (kind in ('student', 'package', 'lesson', 'expense')),
  label text not null default '', hash text not null default '',
  state text not null check (state in ('ok', 'issue', 'ignored')),
  message text not null default '', data jsonb not null default '{}', updated_at timestamptz not null default now(),
  primary key (business_id, unit)
);
create table public.coach_records (
  business_id uuid not null references public.businesses (id),
  ref text not null check (char_length(ref) between 1 and 160),
  unit text not null, kind text not null check (kind in ('student', 'sale', 'size', 'lesson', 'pay', 'end', 'refund', 'expense')),
  hash text not null, target uuid, n numeric(8,2) not null default 0, created_at timestamptz not null default now(),
  primary key (business_id, ref)
);
create index coach_records_unit on public.coach_records (business_id, unit);
create index coach_records_target on public.coach_records (target);
do $$ declare t text; begin
  foreach t in array array['coach_link', 'coach_units', 'coach_records'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t); -- no policy: only the server and the functions below
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ half and double lessons
alter table public.coaching_enrolments alter column purchased_sessions type numeric(8,2), alter column completed_sessions type numeric(8,2);
alter table public.coaching_sessions add column units numeric(6,2) not null default 1 check (units > 0); -- package lessons it uses
alter table public.coaching_enrolments add column paid_sessions numeric(8,2) check (paid_sessions > 0); -- lessons the price was for, when some were added for free later; empty = all of them

create or replace function app.earn_lesson(p_session uuid, p_date date, p_payments jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_amt numeric; v_k numeric; v_je uuid; v_act uuid; v_inv uuid; v_cust uuid; d record; v_bal numeric; v_who text;
begin
  select * into s from public.coaching_sessions where id = p_session for update;
  select st.customer_id, c.name into v_cust, v_who from public.students st join public.customers c on c.id = st.customer_id where st.id = s.student_id;
  v_act := s.activity_id;
  if s.enrolment_id is not null then
    select * into e from public.coaching_enrolments where id = s.enrolment_id for update;
    if e.status <> 'active' or e.completed_sessions + s.units > e.purchased_sessions then perform app.fail('This package has no sessions left.'); end if;
    v_k := e.completed_sessions + s.units;
    v_amt := case when v_k = e.purchased_sessions then e.net_amount - e.recognised_amount - e.released_amount
                  when e.recognition_policy = 'on_completion' then 0
                  else greatest(least(round(e.net_amount * v_k / coalesce(e.paid_sessions, e.purchased_sessions), 2), e.net_amount - e.released_amount) - e.recognised_amount, 0) end; -- 0 for lessons added for free
    if v_amt > 0 then
      v_je := app.post(s.business_id, p_date, 'lesson', s.id, 'Lesson ' || trim_scale(v_k) || ' of ' || trim_scale(e.purchased_sessions) || ', ' || e.package_name || ', ' || v_who, null, v_act,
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

create or replace function public.update_lesson(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; s public.coaching_sessions; v_action text := app.txt(p, 'action', true); v_day date; v_new timestamptz; v_reason text := app.txt(p, 'reason'); v_inv public.invoices; e public.coaching_enrolments;
begin
  s := app.need_session(p_business, app.uid(p, 'session_id', true));
  r := app.idem_begin(p_business, p_key, 'update_lesson', p); if r is not null then return r; end if;
  v_day := (s.lesson_date at time zone 'Asia/Kuala_Lumpur')::date;
  if v_action = 'notes' then update public.coaching_sessions set coaching_notes = coalesce(app.txt(p, 'notes'), '') where id = s.id; return app.idem_end(p_business, p_key, jsonb_build_object('id', s.id)); end if;
  if exists (select 1 from public.coach_records where business_id = p_business and target = s.id and kind = 'lesson') then perform app.fail('This lesson comes from MIY portal. Change it there: it is updated here by itself.'); end if;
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
      update public.coaching_enrolments set completed_sessions = completed_sessions - s.units, recognised_amount = recognised_amount - s.recognised_amount, status = 'active' where id = e.id;
    end if;
    update public.coaching_sessions set status = 'scheduled', completed_at = null, invoice_id = null, recognition_entry_id = null, recognised_amount = 0 where id = s.id;
  else perform app.fail('Unknown action.');
  end if;
  insert into public.coaching_session_events (business_id, session_id, event, old_date, new_date, reason, created_by)
    values (p_business, s.id, case v_action when 'complete' then 'completed' when 'cancel' then 'cancelled' when 'reschedule' then 'rescheduled' when 'reopen' then 'reopened' else 'no_show' end, s.lesson_date, v_new, v_reason, auth.uid());
  return app.idem_end(p_business, p_key, (select jsonb_build_object('id', id, 'status', status, 'invoice_id', invoice_id) from public.coaching_sessions where id = s.id));
end $$;

create or replace function public.add_opening_lessons(p_business uuid, p jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; v_date date := app.dt(p, 'date'); v_items jsonb := coalesce(p -> 'items', '[]'); x jsonb; s record; k record; v_act uuid; v_due date; v_policy text; v_from text; v_kind text; v_ref text; v_name text; v_when date; v_left numeric; v_value numeric; v_paid numeric;
  v_id uuid; v_no text; v_je uuid; v_acc uuid; v_text text; v_exp date; v_type text; n_new integer := 0; n_same integer := 0; t_ahead numeric := 0; t_owed numeric := 0; t_left numeric := 0;
begin
  perform app.need(p_business, 'coaching.manage'); perform app.need(p_business, 'journals.approve');
  r := app.idem_begin(p_business, p_key, 'add_opening_lessons', p); if r is not null then return r; end if;
  v_from := to_char(v_date, 'FMDD Mon YYYY');
  if v_date <> app.fy_start(p_business, v_date) then perform app.fail('Opening balances belong on the first day of your financial year.'); end if;
  if v_date > app.today() then perform app.fail('You can add the opening balances from ' || v_from || '.'); end if;
  if app.dt(p, 'saved_on') < v_date - 1 then perform app.fail('This backup file is too old. Save a new one in MIY portal: lessons up to ' || to_char(v_date - 1, 'FMDD Mon YYYY') || ' must be in it.'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then perform app.fail('Choose what to add.'); end if;
  if jsonb_array_length(v_items) > 200 then perform app.fail('At most 200 lines at a time.'); end if;
  perform 1 from public.businesses where id = p_business for no key update; -- two people at once: one after the other
  if not exists (select 1 from public.document_prefixes where business_id = p_business and doc_type = 'opening') then
    insert into public.document_prefixes (business_id, doc_type, prefix) values (p_business, 'opening', case when exists (select 1 from public.document_prefixes where business_id = p_business and prefix = 'OB') then 'OPENING' else 'OB' end);
  end if;
  v_act := app.act(p_business, 'COACH');
  select v_date + invoice_due_days, coaching_recognition into v_due, v_policy from public.business_settings where business_id = p_business;
  for x in select * from jsonb_array_elements(v_items) loop
    v_ref := app.txt(x, 'ref', true); v_kind := app.txt(x, 'kind', true); v_name := left(app.txt(x, 'name', true), 90);
    if exists (select 1 from public.invoices where business_id = p_business and opening_ref = v_ref and status <> 'void') then n_same := n_same + 1; continue; end if;
    select st.id, st.customer_id, st.coach_id, c.name into s from public.students st join public.customers c on c.id = st.customer_id where st.customer_id = app.uid(x, 'customer_id', true) and st.business_id = p_business;
    if not found then perform app.fail('Add the student of "' || v_name || '" first.'); end if;
    v_when := app.dt(x, 'bought', v_date); if v_when > v_date then perform app.fail(s.name || ': ' || v_name || ' is dated after ' || v_from || '.'); end if;
    if v_kind = 'lessons' then
      v_left := trim_scale(app.qty(x, 'left')); v_value := app.money(x, 'value'); v_paid := app.money(x, 'paid', 0); v_acc := app.acc(p_business, 'unearned_coaching');
      if v_left not between 0.1 and 400 or v_value <= 0 or v_paid > v_value then perform app.fail(s.name || ': check the lessons left and the amounts of ' || v_name || '.'); end if;
      v_text := v_name || ', ' || v_left || case when v_left = 1 then ' lesson' else ' lessons' end || ' left on ' || v_from;
    elsif v_kind = 'owed' then
      v_value := app.money(x, 'owed'); v_paid := 0; v_acc := app.acc(p_business, 'opening_equity');
      if v_value <= 0 then perform app.fail(s.name || ': check the amount owed for ' || v_name || '.'); end if;
      v_text := 'Owed for lessons before ' || v_from || ': ' || v_name || case when app.txt(x, 'bought') is not null then ', ' || to_char(v_when, 'FMDD Mon YYYY') else '' end;
    else perform app.fail('Unknown kind of opening balance.'); end if;

    v_id := gen_random_uuid(); v_no := app.next_number(p_business, 'opening', v_date);
    insert into public.invoices (id, business_id, customer_id, activity_id, kind, invoice_number, issue_date, due_date, subtotal, total, amount_paid, opening_paid, opening_ref, notes, created_by)
      values (v_id, p_business, s.customer_id, v_act, case v_kind when 'lessons' then 'package' else 'coaching' end, v_no, v_date, v_due, v_value, v_value, v_paid, v_paid, v_ref, 'Balance from before ' || v_from || ', from MIY portal', auth.uid());
    insert into public.invoice_items (invoice_id, business_id, line_no, activity_id, account_id, description, quantity, unit_price, net, total) values (v_id, p_business, 1, v_act, v_acc, v_text, 1, v_value, v_value, v_value);
    v_je := app.post(p_business, v_date, 'invoice', v_id, 'Opening balance ' || v_no || ': ' || s.name || ', ' || v_text, v_no, v_act,
      jsonb_build_array(app.ln(app.acc(p_business, 'ar'), v_value - v_paid, 0, v_act, v_no), app.ln(app.acc(p_business, 'opening_equity'), v_paid, 0, v_act, 'Paid before ' || v_from), app.ln(v_acc, 0, v_value, v_act, v_text)));
    update public.invoices set journal_entry_id = v_je where id = v_id;
    perform app.refresh_invoice(v_id);
    if v_kind = 'lessons' then
      select id, lesson_type into k from public.coaching_packages where business_id = p_business and lower(btrim(package_name)) = lower(btrim(v_name)) order by is_active desc limit 1;
      if not found then -- a package that is not sold here: a hidden one stands in for it
        insert into public.coaching_packages (business_id, package_name, lesson_type, session_count, price, is_active) values (p_business, 'Brought forward', 'private', 1, 0, false) on conflict (business_id, package_name) do nothing;
        select id, lesson_type into k from public.coaching_packages where business_id = p_business and package_name = 'Brought forward';
        v_type := app.txt(x, 'lesson_type'); if v_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom') then k.lesson_type := v_type; end if;
      end if;
      v_exp := case when app.txt(x, 'expires') is not null then app.dt(x, 'expires') end; if v_exp < v_date then v_exp := null; end if; -- ticked although expired: they may still use it
      insert into public.coaching_enrolments (business_id, student_id, package_id, coach_id, invoice_id, package_name, lesson_type, purchase_date, expiry_date, purchased_sessions, net_amount, recognition_policy)
        values (p_business, s.id, k.id, s.coach_id, v_id, v_name || ' (from before ' || v_from || ')', k.lesson_type, v_when, v_exp, v_left, v_value, v_policy);
      t_left := t_left + v_left; t_ahead := t_ahead + v_paid;
    end if;
    perform app.snapshot('invoice', v_id);
    n_new := n_new + 1; t_owed := t_owed + v_value - v_paid;
  end loop;
  return app.idem_end(p_business, p_key, jsonb_build_object('added', n_new, 'same', n_same, 'lessons', t_left, 'paid_ahead', t_ahead, 'owed', t_owed));
end $$;

-- ------------------------------------------------------------------ helpers
create or replace function app.coach_need(p_business uuid) returns public.coach_link
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link;
begin
  if auth.uid() is null or not app.is_owner(p_business) then raise exception 'Only the owner can do this.' using errcode = '42501'; end if;
  select * into l from public.coach_link where business_id = p_business for update; -- one at a time
  if not found then perform app.fail('MIY portal is not linked.'); end if;
  return l;
end $$;

-- The student here for a student there. x: {key, name, phone, since, notes, customer_id?}
create or replace function app.coach_student(p_business uuid, p_coach uuid, x jsonb, p_hash text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ref text := 'student:' || app.txt(x, 'key', true); v_id uuid; v_cust uuid := app.uid(x, 'customer_id'); v_name text := left(app.txt(x, 'name', true), 160); v_phone text := app.txt(x, 'phone');
begin
  select target into v_id from public.coach_records where business_id = p_business and ref = v_ref;
  if v_id is not null then -- the name or phone was changed there
    select customer_id into v_cust from public.students where id = v_id;
    update public.customers set name = v_name where id = v_cust and name <> v_name;
    begin update public.customers set phone = v_phone where id = v_cust and v_phone is not null and phone is distinct from v_phone; exception when unique_violation or check_violation then null; end;
    update public.coach_records set hash = p_hash where business_id = p_business and ref = v_ref;
    return v_id;
  end if;
  if v_cust is null then v_cust := app.save_contact('customers', p_business, jsonb_build_object('name', v_name, 'phone', v_phone));
  elsif not exists (select 1 from public.customers where id = v_cust and business_id = p_business and not is_walk_in) then perform app.fail('Choose a customer.'); end if;
  select id into v_id from public.students where customer_id = v_cust;
  if v_id is null then
    insert into public.students (business_id, customer_id, coach_id, registration_date, notes) values (p_business, v_cust, p_coach, least(app.dt(x, 'since', app.today()), app.today()), coalesce(app.txt(x, 'notes'), '')) returning id into v_id;
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target) values (p_business, v_ref, v_ref, 'student', p_hash, v_id);
  return v_id;
end $$;

-- The invoices of a package or single lesson: posted by this link, or brought in as an opening balance.
create or replace function app.coach_invoices(p_business uuid, p_unit text) returns setof public.invoices
language sql stable security definer set search_path = public, pg_temp as $$
  select i.* from public.invoices i where i.business_id = p_business and i.status <> 'void' and (i.opening_ref in (p_unit, p_unit || ':owed')
    or i.id in (select r.target from public.coach_records r where r.business_id = p_business and r.unit = p_unit and r.kind = 'sale')
    or i.id in (select s.invoice_id from public.coach_records r join public.coaching_sessions s on s.id = r.target where r.business_id = p_business and r.unit = p_unit and r.kind = 'lesson'))
$$;
create or replace function app.coach_enrolment(p_business uuid, p_unit text) returns public.coaching_enrolments
language sql stable security definer set search_path = public, pg_temp as $$
  select e.* from public.coaching_enrolments e join app.coach_invoices(p_business, p_unit) i on i.id = e.invoice_id limit 1
$$;

-- Takes one posted record out again, dated on its own day, so that the month it belongs to is right.
create or replace function app.coach_unpost(p_business uuid, k public.coach_records) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.coaching_sessions; e public.coaching_enrolments; v_why text := 'Changed in MIY portal';
begin
  if k.kind = 'pay' then perform app.void_payment(p_business, k.target, (select payment_date from public.payments where id = k.target), v_why);
  elsif k.kind = 'expense' then perform app.void_expense(p_business, k.target, (select expense_date from public.expenses where id = k.target), v_why);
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

-- Posts one record. x: see src/lib/coach/plan.ts
create or replace function app.coach_post(p_business uuid, l public.coach_link, u jsonb, x jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := u ->> 'unit'; v_kind text := x ->> 'kind'; v_date date := app.dt(x, 'date', app.today()); v_act uuid := app.act(p_business, 'COACH'); v_st public.students; v_target uuid; v_n numeric := 0; v_lines jsonb; v_pk uuid; e public.coaching_enrolments; v_type text := coalesce(app.txt(x, 'type'), 'private');
  v_at timestamptz; v_amt numeric; v_left numeric; v_keep numeric; v_credit numeric; r record; v_use numeric; v_allocs jsonb := '[]'; v_name text := left(app.txt(x, 'name'), 120);
begin
  if v_date < l.start_date then perform app.fail('Dated before ' || to_char(l.start_date, 'FMDD Mon YYYY') || ', the first day of these books. Enter it by hand if it belongs here.'); end if;
  if v_date > app.today() then perform app.fail('The date is in the future.'); end if;
  if v_kind <> 'expense' then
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
  else perform app.fail('Unknown record.');
  end if;
  insert into public.coach_records (business_id, ref, unit, kind, hash, target, n) values (p_business, app.txt(x, 'ref', true), v_unit, v_kind, app.txt(x, 'hash', true), v_target, v_n)
    on conflict (business_id, ref) do update set hash = excluded.hash, n = excluded.n where coach_records.kind = 'size';
  if not found then perform app.fail('This record was already posted.'); end if;
end $$;

-- Brings one package, single lesson or expense in line: takes out what changed, then posts what is missing.
create or replace function app.coach_unit(p_business uuid, l public.coach_link, u jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_unit text := app.txt(u, 'unit', true); k public.coach_records; x jsonb; v_gone text[]; y record; i record; v_free numeric;
begin
  select coalesce(array_agg(r.ref), '{}') into v_gone from public.coach_records r where r.business_id = p_business and r.unit = v_unit
    and not exists (select 1 from jsonb_array_elements(u -> 'records') w where w ->> 'ref' = r.ref and w ->> 'hash' = r.hash);
  if cardinality(v_gone) > 0 then
    if exists (select 1 from public.coach_records where business_id = p_business and unit = v_unit and kind in ('end', 'refund') and (ref = any (v_gone) or exists (select 1 from public.coach_records g where g.ref = any (v_gone) and g.business_id = p_business and g.kind <> 'pay'))) then
      perform app.fail('This package was already ended here, and changed in MIY portal after that. Correct it by hand, then leave it out.');
    end if;
    -- the sale itself changed: take everything of it out and start again
    if exists (select 1 from public.coach_records r where r.business_id = p_business and r.ref = any (v_gone) and (r.kind = 'sale' or (r.kind = 'lesson' and exists (select 1 from public.coaching_sessions s where s.id = r.target and s.invoice_id is not null)))) then
      select array_agg(ref) into v_gone from public.coach_records where business_id = p_business and unit = v_unit;
    end if;
    for k in select * from public.coach_records where business_id = p_business and ref = any (v_gone) order by case kind when 'pay' then 1 when 'lesson' then 2 when 'size' then 3 else 4 end, created_at desc loop
      perform app.coach_unpost(p_business, k);
      if k.kind = 'size' and exists (select 1 from public.coach_records where business_id = p_business and unit = v_unit and kind = 'sale' and ref = any (v_gone)) then delete from public.coach_records where business_id = p_business and ref = k.ref; end if;
    end loop;
  end if;
  for x in select * from jsonb_array_elements(u -> 'records') loop
    if not exists (select 1 from public.coach_records where business_id = p_business and ref = x ->> 'ref' and hash = x ->> 'hash') then perform app.coach_post(p_business, l, u, x); end if;
  end loop;
  -- money that came in before the lesson or package was there
  for y in select p.id, p.unallocated_amount, p.payment_date from public.payments p join public.coach_records r on r.target = p.id where r.business_id = p_business and r.unit = v_unit and r.kind = 'pay' and p.status = 'posted' and p.unallocated_amount > 0 order by p.payment_date loop
    v_free := y.unallocated_amount;
    for i in select id, balance, issue_date from app.coach_invoices(p_business, v_unit) where balance > 0 order by coalesce(opening_ref like '%:owed', false) desc, issue_date loop
      exit when v_free <= 0;
      perform app.apply(p_business, 'payment', y.id, 'invoice', i.id, least(v_free, i.balance), greatest(y.payment_date, i.issue_date)); v_free := v_free - least(v_free, i.balance);
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ called by the server, signed in as the owner
-- What is here already: {units: {unit: {h: hash, s: state}}, records: {ref: [unit, hash, target]}}
create or replace function public.coach_state(p_business uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.need(p_business, 'settings.manage'); perform app.coach_need(p_business);
  return jsonb_build_object('units', (select coalesce(jsonb_object_agg(unit, jsonb_build_object('h', hash, 's', state)), '{}') from public.coach_units where business_id = p_business),
    'records', (select coalesce(jsonb_object_agg(ref, jsonb_build_array(unit, hash)), '{}') from public.coach_records where business_id = p_business));
end $$;

-- p: {seen, units: [{unit, kind, student, label, hash, old, problem?, data?, records: [...]}]}. Each one on its own: a problem in one never stops the others.
create or replace function public.coach_sync(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link; u jsonb; v_state text; v_msg text; v_seen timestamptz := (p ->> 'seen')::timestamptz; n_ok integer := 0; n_bad integer := 0;
begin
  perform app.need(p_business, 'settings.manage'); l := app.coach_need(p_business);
  if v_seen < l.seen then perform app.fail('Newer records were already read. Try again.'); end if;
  if (select sst_registered from public.business_settings where business_id = p_business) then perform app.fail('SST is switched on here. The link does not work with SST yet, so nothing was posted.'); end if;
  if jsonb_array_length(coalesce(p -> 'units', '[]')) > 50 then perform app.fail('Too many at a time.'); end if;
  update public.coach_link set seen = greatest(seen, v_seen) where business_id = p_business;
  for u in select * from jsonb_array_elements(coalesce(p -> 'units', '[]')) loop
    if exists (select 1 from public.coach_units where business_id = p_business and unit = u ->> 'unit' and state = 'ignored') then continue; end if;
    v_state := 'ok'; v_msg := '';
    if app.txt(u, 'problem') is not null then v_state := 'issue'; v_msg := u ->> 'problem';
    else
      begin
        if u ->> 'kind' = 'student' then perform app.coach_student(p_business, l.coach_id, u -> 'data', u ->> 'hash'); else perform app.coach_unit(p_business, l, u); end if;
      exception when serialization_failure or deadlock_detected then raise;
        when others then v_state := 'issue'; v_msg := case when sqlstate = 'P0001' then sqlerrm else 'This could not be saved (' || sqlstate || ').' end;
      end;
    end if;
    if v_state = 'ok' then n_ok := n_ok + 1; else n_bad := n_bad + 1; end if;
    if v_state = 'ok' and u ->> 'kind' <> 'student' and not exists (select 1 from public.coach_records where business_id = p_business and unit = u ->> 'unit') then delete from public.coach_units where business_id = p_business and unit = u ->> 'unit'; continue; end if;
    insert into public.coach_units (business_id, unit, kind, label, hash, state, message, data) values (p_business, app.txt(u, 'unit', true), u ->> 'kind', left(coalesce(u ->> 'label', ''), 300), coalesce(u ->> 'hash', ''), v_state, left(v_msg, 500), case when v_state = 'issue' then coalesce(u -> 'data', '{}') else '{}' end)
      on conflict (business_id, unit) do update set label = coalesce(nullif(excluded.label, ''), coach_units.label), hash = excluded.hash, state = excluded.state, message = excluded.message, data = excluded.data, updated_at = now();
  end loop;
  return jsonb_build_object('ok', n_ok, 'issues', n_bad);
end $$;

-- The owner's answer in the "Please check" list. p: {unit, action: ignore|retry|same|new}
create or replace function public.coach_decide(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.coach_link; k public.coach_units; v_act text := app.txt(p, 'action', true); d jsonb;
begin
  perform app.need(p_business, 'settings.manage'); l := app.coach_need(p_business);
  select * into k from public.coach_units where business_id = p_business and unit = app.txt(p, 'unit', true) for update;
  if not found or k.state = 'ok' then perform app.fail('This was already settled.'); end if;
  if v_act = 'ignore' then update public.coach_units set state = 'ignored', updated_at = now() where business_id = p_business and unit = k.unit;
  elsif v_act = 'retry' then update public.coach_units set state = 'issue', hash = '', updated_at = now() where business_id = p_business and unit = k.unit;
  elsif v_act in ('same', 'new') and k.kind = 'student' and k.state = 'issue' then
    d := k.data;
    if v_act = 'same' then d := d || jsonb_build_object('customer_id', app.txt(d, 'like_id', true));
    elsif app.txt(d, 'phone') is not null and exists (select 1 from public.customers where business_id = p_business and phone_key = right(regexp_replace(d ->> 'phone', '\D', '', 'g'), 9)) then
      d := d || jsonb_build_object('phone', '', 'notes', concat_ws(E'\n', 'Same phone as someone else here: ' || (d ->> 'phone'), app.txt(d, 'notes'))); -- a parent's number, for example
    end if;
    perform app.coach_student(p_business, l.coach_id, d, k.hash);
    update public.coach_units set state = 'ok', message = '', data = '{}', updated_at = now() where business_id = p_business and unit = k.unit;
  else perform app.fail('Unknown answer.'); end if;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'coach\_%' and n.nspname in ('app', 'public') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
