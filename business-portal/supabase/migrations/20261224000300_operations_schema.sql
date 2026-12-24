-- Contacts, tax, invoices, payments, coaching, inventory, sales, purchases, expenses, banking, assets, documents.
-- Composite foreign keys (business_id, id) stop a record from ever pointing into another business.

-- ------------------------------------------------------------------ contacts
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null check (char_length(name) between 2 and 200),
  phone text, phone_key text generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored,
  email text check (email is null or email = lower(email)),
  address text, city text, postcode text, state text, country text not null default 'MYS',
  id_type text check (id_type in ('NRIC', 'BRN', 'PASSPORT', 'ARMY')),
  id_number text,
  tax_identification text,          -- TIN
  sst_number text,
  notes text not null default '',
  is_walk_in boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index customers_walk_in_once on public.customers (business_id) where is_walk_in;
create unique index customers_phone_once on public.customers (business_id, phone_key) where phone_key is not null;
create unique index customers_email_once on public.customers (business_id, email) where email is not null;
create index customers_name_idx on public.customers (business_id, lower(name));

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null check (char_length(name) between 2 and 200),
  supplier_type text not null default 'company' check (supplier_type in ('company', 'individual')), -- individual = person who sells us a used club
  contact_name text,
  phone text, phone_key text generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored,
  email text check (email is null or email = lower(email)),
  address text, city text, postcode text, state text, country text not null default 'MYS',
  id_type text check (id_type in ('NRIC', 'BRN', 'PASSPORT', 'ARMY')),
  id_number text,
  tax_identification text, sst_number text,
  products_supplied text not null default '',
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index suppliers_phone_once on public.suppliers (business_id, phone_key) where phone_key is not null;
create unique index suppliers_name_once on public.suppliers (business_id, lower(name));

-- ------------------------------------------------------------------ tax set-up (rates and dates are data, never code)
create table public.tax_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  code text not null check (code ~ '^[A-Z0-9-]{1,20}$'),
  description text not null,
  tax_type text not null default 'none' check (tax_type in ('sales_tax', 'service_tax', 'exempt', 'none')),
  rate numeric(6,3) not null check (rate between 0 and 100),
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, code, effective_from),
  unique (business_id, id),
  check (tax_type not in ('exempt', 'none') or rate = 0)
);
-- Which tax code applies to what we sell. The most specific rule wins (category, then type).
create table public.tax_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  applies_to text not null check (applies_to in ('coaching', 'new', 'preloved', 'refurbished', 'other')),
  category_id uuid,
  tax_code text not null,
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  verified_note text not null default '',  -- where the owner checked this with Customs
  created_at timestamptz not null default now()
);
create table public.compliance_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  authority text not null check (authority in ('LHDN', 'RMCD', 'SSM', 'OTHER')),
  rule_key text not null check (rule_key ~ '^[a-z0-9_]{3,60}$'),
  title text not null,
  value text not null,
  effective_from date not null,
  effective_to date check (effective_to >= effective_from),
  source_url text check (source_url is null or source_url ~ '^https://'),
  checked_on date not null,
  checked_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ banking accounts and payment methods
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  ledger_account_id uuid not null,
  account_name text not null,
  kind text not null default 'bank' check (kind in ('bank', 'cash', 'ewallet')),
  bank_name text,
  account_number_masked text check (account_number_masked is null or account_number_masked ~ '^[*]{2,}[0-9]{2,4}$'), -- the full number is never stored
  currency char(3) not null default 'MYR',
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (ledger_account_id),
  foreign key (business_id, ledger_account_id) references public.accounts (business_id, id)
);
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  code text not null check (code ~ '^[a-z0-9_]{2,30}$'),
  name text not null,
  is_active boolean not null default true,
  sort smallint not null default 0,
  unique (business_id, code)
);

-- ------------------------------------------------------------------ invoices (all money owed by customers, whatever the module)
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  activity_id uuid not null,
  kind text not null check (kind in ('coaching', 'package', 'sale', 'debit_note')),
  invoice_number text not null,
  original_invoice_id uuid references public.invoices (id), -- debit notes
  issue_date date not null,
  due_date date not null,
  subtotal numeric(14,2) not null check (subtotal >= 0),   -- before discount and tax
  discount numeric(14,2) not null default 0 check (discount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total numeric(14,2) not null check (total > 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  amount_credited numeric(14,2) not null default 0 check (amount_credited >= 0),
  balance numeric(14,2) generated always as (case when status = 'void' then 0 else total - amount_paid - amount_credited end) stored,
  status text not null default 'unpaid' check (status in ('unpaid', 'partial', 'paid', 'credited', 'void')),
  notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (business_id, invoice_number), unique (business_id, id),
  check (total = subtotal - discount + tax_amount),
  check (amount_paid + amount_credited <= total),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create index invoices_customer_idx on public.invoices (customer_id);
create index invoices_open_idx on public.invoices (business_id, due_date) where status in ('unpaid', 'partial');
create index invoices_date_idx on public.invoices (business_id, issue_date desc);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  activity_id uuid not null,
  account_id uuid not null,           -- revenue account, or the liability account for lessons still to be given
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  tax_code_id uuid references public.tax_codes (id),
  tax_rate numeric(6,3) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  net numeric(14,2) not null check (net >= 0),   -- quantity x price - discount, before tax
  total numeric(14,2) not null check (total >= 0),
  classification_code text,           -- e-Invoice classification
  credited_quantity numeric(12,2) not null default 0,
  credited_net numeric(14,2) not null default 0,
  credited_tax numeric(14,2) not null default 0,
  unique (invoice_id, line_no),
  check (credited_quantity <= quantity and credited_net <= net and credited_tax <= tax_amount),
  foreign key (business_id, account_id) references public.accounts (business_id, id)
);

create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  invoice_id uuid not null,
  credit_note_number text not null,
  issue_date date not null,
  reason text not null,
  net numeric(14,2) not null check (net >= 0),
  tax_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null check (total > 0),
  applied_to_invoice numeric(14,2) not null,        -- reduced the invoice balance
  unallocated_amount numeric(14,2) not null check (unallocated_amount >= 0), -- the invoice was already paid: customer's credit
  restocked boolean not null default false,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (business_id, credit_note_number), unique (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id)
);
create table public.credit_note_items (
  id uuid primary key default gen_random_uuid(),
  credit_note_id uuid not null references public.credit_notes (id),
  business_id uuid not null references public.businesses (id),
  invoice_item_id uuid not null references public.invoice_items (id),
  description text not null,
  quantity numeric(12,2) not null,
  net numeric(14,2) not null, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null
);
create index credit_notes_invoice_idx on public.credit_notes (invoice_id);

-- ------------------------------------------------------------------ coaching
create table public.coaches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  profile_id uuid references public.profiles (id),
  display_name text not null check (char_length(display_name) between 2 and 120),
  phone text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (business_id, profile_id)
);
create table public.students (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  coach_id uuid,                       -- main coach
  registration_date date not null,
  handicap text,
  notes text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id), unique (customer_id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id)
);
create index students_coach_idx on public.students (coach_id);
create table public.coaching_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id)
);
create table public.coaching_packages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  package_name text not null,
  lesson_type text not null check (lesson_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom')),
  session_count integer not null check (session_count between 1 and 200),
  price numeric(14,2) not null check (price >= 0),
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 720),
  validity_days integer check (validity_days between 1 and 1825),
  sort smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id), unique (business_id, package_name)
);
create table public.coaching_enrolments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  student_id uuid not null,
  package_id uuid not null,
  coach_id uuid,
  invoice_id uuid not null,
  package_name text not null,
  lesson_type text not null,
  purchase_date date not null,
  expiry_date date,
  purchased_sessions integer not null check (purchased_sessions > 0),
  completed_sessions integer not null default 0 check (completed_sessions >= 0),
  net_amount numeric(14,2) not null,                       -- package price before tax
  recognised_amount numeric(14,2) not null default 0,      -- already moved from liability to revenue
  released_amount numeric(14,2) not null default 0,        -- credited back to the customer
  recognition_policy text not null check (recognition_policy in ('per_session', 'on_completion')),
  renewed_from uuid references public.coaching_enrolments (id),
  status text not null default 'active' check (status in ('active', 'completed', 'expired', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (business_id, id), unique (invoice_id),
  check (completed_sessions <= purchased_sessions),
  check (recognised_amount >= 0 and released_amount >= 0 and recognised_amount + released_amount <= net_amount),
  foreign key (business_id, student_id) references public.students (business_id, id),
  foreign key (business_id, package_id) references public.coaching_packages (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index enrolments_student_idx on public.coaching_enrolments (student_id);
create table public.coaching_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  student_id uuid not null,
  coach_id uuid not null,
  enrolment_id uuid,
  activity_id uuid not null,
  group_id uuid,                        -- same value for everyone in one group lesson
  lesson_type text not null check (lesson_type in ('private', 'group', 'on_course_9', 'on_course_18', 'programme', 'custom')),
  location text not null default '',
  lesson_date timestamptz not null,
  duration integer not null check (duration between 15 and 720),
  fee numeric(14,2) not null default 0 check (fee >= 0),    -- 0 when covered by a package
  recognised_amount numeric(14,2) not null default 0,
  invoice_id uuid,
  recognition_entry_id uuid references public.journal_entries (id),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  coaching_notes text not null default '',
  completed_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, student_id) references public.students (business_id, id),
  foreign key (business_id, coach_id) references public.coaches (business_id, id),
  foreign key (business_id, enrolment_id) references public.coaching_enrolments (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index sessions_date_idx on public.coaching_sessions (business_id, lesson_date desc);
create index sessions_student_idx on public.coaching_sessions (student_id);
create index sessions_coach_idx on public.coaching_sessions (coach_id, lesson_date);
create index sessions_enrolment_idx on public.coaching_sessions (enrolment_id);
create table public.coaching_session_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  session_id uuid not null references public.coaching_sessions (id),
  event text not null check (event in ('scheduled', 'rescheduled', 'cancelled', 'completed', 'no_show', 'reopened')),
  old_date timestamptz, new_date timestamptz, reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp()
);
create index session_events_idx on public.coaching_session_events (session_id);

-- ------------------------------------------------------------------ inventory
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  name text not null, sort smallint not null default 0, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id)
);
alter table public.tax_rules add foreign key (business_id, category_id) references public.product_categories (business_id, id);
create table public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  location_name text not null, is_default boolean not null default false, is_active boolean not null default true,
  unique (business_id, location_name), unique (business_id, id)
);
create unique index inventory_locations_default on public.inventory_locations (business_id) where is_default;
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  sku text not null check (sku ~ '^[A-Z0-9][A-Z0-9._/-]{1,39}$'),
  product_name text not null check (char_length(product_name) between 2 and 200),
  brand text not null default '', model text not null default '',
  category_id uuid not null,
  classification text not null check (classification in ('new', 'preloved', 'refurbished')),
  track_individually boolean not null default false,   -- each piece has its own cost, condition and photos
  description text not null default '',
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  minimum_stock numeric(12,2) not null default 0 check (minimum_stock >= 0),
  supplier_id uuid,
  classification_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, sku), unique (business_id, id),
  foreign key (business_id, category_id) references public.product_categories (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);
create index products_name_idx on public.products (business_id, lower(product_name));

-- Stock on hand. One row per individually tracked piece, or per stock layer of a pooled product at a location.
-- total_cost is the exact ledger value of the row, so the sum of this table always equals the inventory accounts.
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null,
  location_id uuid not null,
  is_individual boolean not null,
  serial_number text,
  condition text check (condition in ('like_new', 'excellent', 'good', 'fair', 'for_repair')),
  acquisition_cost numeric(14,2) not null default 0 check (acquisition_cost >= 0), -- individual pieces
  repair_cost numeric(14,2) not null default 0 check (repair_cost >= 0),
  additional_cost numeric(14,2) not null default 0 check (additional_cost >= 0),
  total_cost numeric(14,2) not null default 0 check (total_cost >= 0),
  quantity numeric(12,2) not null check (quantity >= 0),
  status text not null default 'available' check (status in ('available', 'reserved', 'sold', 'returned', 'under_inspection', 'under_repair', 'written_off')),
  supplier_id uuid,
  seller_name text,                     -- original owner of a used club
  listing_price numeric(14,2) check (listing_price >= 0),
  final_selling_price numeric(14,2),
  inspection_notes text not null default '',
  reserved_for_sale uuid,
  acquired_at date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  check (not is_individual or quantity in (0, 1)),
  check (quantity > 0 or total_cost = 0),   -- no value without stock
  foreign key (business_id, product_id) references public.products (business_id, id),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);
create index inventory_items_product_idx on public.inventory_items (product_id, location_id);
create unique index inventory_items_serial_once on public.inventory_items (business_id, lower(serial_number)) where serial_number is not null and quantity > 0;

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null,
  inventory_item_id uuid not null,
  location_id uuid not null,
  movement_type text not null check (movement_type in ('opening', 'purchase_receipt', 'purchase_return', 'sale', 'sale_void', 'sale_return', 'adjustment_in', 'adjustment_out',
    'transfer_out', 'transfer_in', 'count_gain', 'count_loss', 'write_off', 'cost_added', 'cost_removed')),
  quantity numeric(12,2) not null,           -- signed
  unit_cost numeric(16,4) not null,
  total_cost numeric(14,2) not null,         -- signed change in stock value
  reference_type text not null,
  reference_id uuid,
  reason text,
  movement_date date not null,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id)
);
create index movements_product_idx on public.inventory_movements (product_id, created_at desc);
create index movements_ref_idx on public.inventory_movements (reference_type, reference_id);
create trigger inventory_movements_immutable before update or delete on public.inventory_movements for each row execute function app.forbid_change();
create trigger inventory_movements_no_truncate before truncate on public.inventory_movements for each statement execute function app.forbid_change();

create table public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  count_number text not null, location_id uuid not null, count_date date not null, notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, count_number),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id)
);
create table public.stock_count_items (
  id uuid primary key default gen_random_uuid(),
  stock_count_id uuid not null references public.stock_counts (id),
  business_id uuid not null references public.businesses (id),
  product_id uuid not null references public.products (id),
  expected_quantity numeric(12,2) not null, counted_quantity numeric(12,2) not null check (counted_quantity >= 0)
);

-- ------------------------------------------------------------------ sales and purchases
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  customer_id uuid not null,
  activity_id uuid not null,
  sale_number text not null,
  invoice_number text,
  invoice_id uuid,
  sale_date date not null,
  valid_until date,
  subtotal numeric(14,2) not null, discount numeric(14,2) not null default 0, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null,
  status text not null check (status in ('quotation', 'order', 'invoiced', 'cancelled', 'void')),
  notes text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, sale_number), unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index sales_date_idx on public.sales (business_id, sale_date desc);
alter table public.inventory_items add foreign key (business_id, reserved_for_sale) references public.sales (business_id, id);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  product_id uuid, inventory_item_id uuid, location_id uuid,
  activity_id uuid not null,
  invoice_item_id uuid references public.invoice_items (id),
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(16,4) not null default 0,
  total_cost numeric(14,2) not null default 0,        -- cost of goods sold for the line
  returned_quantity numeric(12,2) not null default 0,
  returned_cost numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,          -- includes the line's share of the overall discount
  tax_code_id uuid references public.tax_codes (id), tax_rate numeric(6,3) not null default 0, tax_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  unique (sale_id, line_no),
  check (returned_quantity <= quantity and returned_cost <= total_cost),
  foreign key (business_id, product_id) references public.products (business_id, id),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id),
  foreign key (business_id, location_id) references public.inventory_locations (business_id, id)
);
create index sale_items_product_idx on public.sale_items (product_id);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  supplier_id uuid not null,
  activity_id uuid not null,
  purchase_number text not null,
  supplier_invoice_number text,
  purchase_date date not null, due_date date not null,
  subtotal numeric(14,2) not null, tax_amount numeric(14,2) not null default 0, total numeric(14,2) not null check (total > 0),
  received_total numeric(14,2) not null default 0,    -- billed value: what we owe for goods received
  returned_total numeric(14,2) not null default 0,    -- purchase returns taken off the bill
  amount_paid numeric(14,2) not null default 0,
  balance numeric(14,2) generated always as (received_total - returned_total - amount_paid) stored,
  status text not null check (status in ('ordered', 'part_received', 'received', 'cancelled')),
  notes text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, purchase_number), unique (business_id, id),
  check (received_total <= total and returned_total + amount_paid <= received_total),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create unique index purchases_supplier_invoice_once on public.purchases (business_id, supplier_id, lower(supplier_invoice_number)) where supplier_invoice_number is not null and status <> 'cancelled';
create index purchases_date_idx on public.purchases (business_id, purchase_date desc);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id),
  business_id uuid not null references public.businesses (id),
  line_no smallint not null,
  product_id uuid not null,
  description text not null,
  quantity numeric(12,2) not null check (quantity > 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  tax_amount numeric(14,2) not null default 0,        -- tax charged by the supplier is part of the cost
  total numeric(14,2) not null,
  received_quantity numeric(12,2) not null default 0,
  received_total numeric(14,2) not null default 0,
  returned_quantity numeric(12,2) not null default 0,
  returned_total numeric(14,2) not null default 0,
  serial_number text, condition text, seller_name text, listing_price numeric(14,2),
  unique (purchase_id, line_no),
  check (received_quantity <= quantity and received_total <= total and returned_quantity <= received_quantity and returned_total <= received_total),
  foreign key (business_id, product_id) references public.products (business_id, id)
);
alter table public.inventory_items add column purchase_item_id uuid references public.purchase_items (id);
create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  purchase_id uuid not null, receipt_date date not null, total numeric(14,2) not null,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id)
);
create table public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  supplier_id uuid not null, purchase_id uuid not null,
  return_number text not null, return_date date not null, reason text not null,
  total numeric(14,2) not null check (total > 0),
  applied_to_purchase numeric(14,2) not null, unallocated_amount numeric(14,2) not null check (unallocated_amount >= 0),
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, return_number), unique (business_id, id),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id)
);

-- ------------------------------------------------------------------ expenses
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  group_name text not null check (group_name in ('Coaching', 'Trading', 'General')),
  name text not null,
  account_id uuid not null,
  default_activity_code text,
  tax_treatment text not null default 'deductible' check (tax_treatment in ('deductible', 'non_deductible', 'review')), -- preparation only: confirm with a tax agent
  use_purchases boolean not null default false,  -- stock must be bought through Purchases
  sort smallint not null default 0, is_active boolean not null default true,
  unique (business_id, name), unique (business_id, id),
  foreign key (business_id, account_id) references public.accounts (business_id, id)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  expense_number text not null,
  activity_id uuid not null, category_id uuid not null, supplier_id uuid,
  inventory_item_id uuid,                 -- refurbishment of one piece: added to its cost
  item_cost_kind text not null default 'repair' check (item_cost_kind in ('repair', 'additional')),
  capitalised boolean not null default false,
  expense_date date not null, due_date date,
  reference text,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0 and tax_amount <= amount), -- tax included in the amount, for information
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0 and amount_paid <= amount),
  balance numeric(14,2) generated always as (case when approval_status = 'approved' then amount - amount_paid else 0 end) stored,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  payment_method text,
  pay_from uuid, paid_by_owner boolean not null default false,
  receipt_url text,                       -- path in private storage
  notes text not null default '',
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected', 'void')),
  approved_by uuid references public.profiles (id), approved_at timestamptz, rejection_reason text,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, expense_number), unique (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, category_id) references public.expense_categories (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, inventory_item_id) references public.inventory_items (business_id, id),
  foreign key (business_id, pay_from) references public.bank_accounts (business_id, id)
);
create index expenses_date_idx on public.expenses (business_id, expense_date desc);
create index expenses_pending_idx on public.expenses (business_id) where approval_status = 'pending';

-- ------------------------------------------------------------------ payments
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  payment_number text not null,
  kind text not null check (kind in ('customer_receipt', 'customer_refund', 'supplier_payment', 'supplier_refund', 'expense_payment')),
  direction text generated always as (case when kind in ('customer_receipt', 'supplier_refund') then 'in' else 'out' end) stored,
  customer_id uuid, supplier_id uuid,
  activity_id uuid not null,
  bank_account_id uuid not null,
  payment_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  unallocated_amount numeric(14,2) not null default 0 check (unallocated_amount >= 0 and unallocated_amount <= amount),
  method text not null, reference text, notes text not null default '',
  session_id uuid references public.coaching_sessions (id),  -- money taken in advance for a booked lesson
  status text not null default 'posted' check (status in ('posted', 'void')),
  void_reason text,
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, payment_number), unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id)
);
create index payments_date_idx on public.payments (business_id, payment_date desc);
create index payments_customer_idx on public.payments (customer_id);
create index payments_supplier_idx on public.payments (supplier_id);
-- Where money (or credit) went. Exactly one source: a payment, a credit note or a purchase return.
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  payment_id uuid, credit_note_id uuid, purchase_return_id uuid,
  document_type text not null check (document_type in ('invoice', 'purchase', 'expense', 'refund')),
  document_id uuid not null,
  allocated_amount numeric(14,2) not null check (allocated_amount > 0),
  allocated_on date not null,
  journal_entry_id uuid references public.journal_entries (id), -- only when allocated later than the payment
  voided_at timestamptz,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  check (num_nonnulls(payment_id, credit_note_id, purchase_return_id) = 1),
  foreign key (business_id, payment_id) references public.payments (business_id, id),
  foreign key (business_id, credit_note_id) references public.credit_notes (business_id, id),
  foreign key (business_id, purchase_return_id) references public.purchase_returns (business_id, id)
);
create index allocations_doc_idx on public.payment_allocations (document_type, document_id);
create index allocations_payment_idx on public.payment_allocations (payment_id);

-- ------------------------------------------------------------------ bank statements and reconciliation
create table public.bank_imports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null, file_name text not null, rows_total integer not null, rows_new integer not null,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null,
  import_id uuid references public.bank_imports (id),
  transaction_date date not null,
  description text not null default '',
  debit numeric(14,2) not null default 0 check (debit >= 0),   -- money out, as printed on the statement
  credit numeric(14,2) not null default 0 check (credit >= 0), -- money in
  external_reference text not null default '',
  occurrence smallint not null default 1,                      -- 2nd identical line on the same day, and so on
  reconciliation_status text not null default 'unmatched' check (reconciliation_status in ('unmatched', 'matched', 'reconciled', 'ignored')),
  created_at timestamptz not null default now(),
  check ((debit > 0) <> (credit > 0)),
  unique (bank_account_id, transaction_date, debit, credit, external_reference, description, occurrence),
  unique (business_id, id),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create index bank_transactions_idx on public.bank_transactions (bank_account_id, transaction_date);
create table public.bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_account_id uuid not null,
  period_start date not null, period_end date not null check (period_end >= period_start),
  statement_balance numeric(14,2) not null,
  reconciled_balance numeric(14,2) not null,
  ledger_balance numeric(14,2) not null,
  outstanding_items jsonb not null default '[]',  -- in the ledger, not yet on the statement
  status text not null default 'completed' check (status in ('completed', 'reopened')),
  completed_by uuid references public.profiles (id), completed_at timestamptz not null default now(),
  foreign key (business_id, bank_account_id) references public.bank_accounts (business_id, id)
);
create table public.bank_matches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  bank_transaction_id uuid not null,
  journal_line_id uuid not null unique references public.journal_entry_lines (id), -- a ledger line can be matched once
  matched_by uuid references public.profiles (id), matched_at timestamptz not null default now(),
  foreign key (business_id, bank_transaction_id) references public.bank_transactions (business_id, id)
);
create index bank_matches_txn_idx on public.bank_matches (bank_transaction_id);

-- ------------------------------------------------------------------ fixed assets
create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  asset_number text not null, name text not null, activity_id uuid not null, supplier_id uuid,
  asset_account_id uuid not null,
  acquired_on date not null, cost numeric(14,2) not null check (cost > 0), residual_value numeric(14,2) not null default 0 check (residual_value >= 0),
  useful_life_months integer not null check (useful_life_months between 1 and 600),
  accumulated_depreciation numeric(14,2) not null default 0 check (accumulated_depreciation >= 0), depreciated_to date,
  status text not null default 'in_use' check (status in ('in_use', 'disposed', 'void')),
  disposed_on date, disposal_proceeds numeric(14,2),
  capital_allowance_note text not null default '', serial_number text, notes text not null default '',
  journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, asset_number), unique (business_id, id),
  check (residual_value < cost and accumulated_depreciation <= cost - residual_value),
  foreign key (business_id, activity_id) references public.business_activities (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers (business_id, id),
  foreign key (business_id, asset_account_id) references public.accounts (business_id, id)
);
create table public.depreciation_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  period_end date not null, total numeric(14,2) not null, journal_entry_id uuid references public.journal_entries (id),
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (business_id, period_end)
);

-- ------------------------------------------------------------------ e-Invoice records (prepared here, validated only by LHDN)
create table public.einvoice_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_kind text not null check (document_kind in ('invoice', 'credit_note', 'debit_note', 'refund_note', 'self_billed_invoice', 'consolidated')),
  type_code text not null check (type_code in ('01', '02', '03', '04', '11', '12', '13', '14')),
  invoice_id uuid, credit_note_id uuid, purchase_id uuid,
  document_date date not null,
  total numeric(14,2) not null,
  submission_reference text,               -- number typed by a person or returned by MyInvois
  document_uuid text,
  validation_status text not null default 'pending' check (validation_status in ('pending', 'submitted', 'valid', 'rejected', 'cancelled')),
  validated_at timestamptz,
  confirmed_by_authority boolean not null default false, -- only the MyInvois connection (service role) can set this
  rejection_reason text,
  cancellation_status text not null default 'none' check (cancellation_status in ('none', 'requested', 'cancelled')), cancelled_at timestamptz,
  response_payload jsonb,
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, id),
  check (validation_status <> 'valid' or (confirmed_by_authority and document_uuid is not null and validated_at is not null)),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id),
  foreign key (business_id, credit_note_id) references public.credit_notes (business_id, id),
  foreign key (business_id, purchase_id) references public.purchases (business_id, id)
);
create table public.einvoice_consolidated_items (
  einvoice_id uuid not null references public.einvoice_documents (id), business_id uuid not null references public.businesses (id),
  invoice_id uuid not null references public.invoices (id), primary key (einvoice_id, invoice_id)
);

-- ------------------------------------------------------------------ files and issued versions
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_type text not null check (document_type in ('receipt', 'supplier_invoice', 'product_photo', 'item_photo', 'logo', 'asset', 'statement', 'other')),
  file_path text not null unique, file_name text not null default '', mime_type text not null default '', size_bytes bigint,
  reference_type text, reference_id uuid,
  retain_until date,
  uploaded_by uuid references public.profiles (id), created_at timestamptz not null default now()
);
create index documents_ref_idx on public.documents (reference_type, reference_id);
-- Exactly what was issued, word for word. A changed customer name or logo never rewrites an old invoice.
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id),
  document_type text not null, document_id uuid not null, version smallint not null, document_number text not null,
  snapshot jsonb not null, reason text not null default 'issued',
  created_by uuid references public.profiles (id), created_at timestamptz not null default now(),
  unique (document_type, document_id, version)
);
create trigger document_versions_immutable before update or delete on public.document_versions for each row execute function app.forbid_change();

-- ------------------------------------------------------------------ no deletes on business records, audit on everything a person can change
do $$ declare t text; begin
  foreach t in array array['customers', 'suppliers', 'invoices', 'invoice_items', 'credit_notes', 'credit_note_items', 'coaching_enrolments', 'coaching_sessions', 'coaching_session_events',
    'products', 'inventory_items', 'sales', 'purchases', 'purchase_receipts', 'purchase_returns', 'expenses', 'payments', 'payment_allocations', 'bank_accounts', 'bank_reconciliations',
    'fixed_assets', 'depreciation_runs', 'einvoice_documents', 'stock_counts', 'stock_count_items'] loop
    execute format('create trigger %1$s_no_delete before delete on public.%1$s for each row execute function app.forbid_change()', t);
  end loop;
  foreach t in array array['customers', 'suppliers', 'students', 'coaches', 'coaching_packages', 'coaching_enrolments', 'coaching_sessions', 'products', 'inventory_items', 'inventory_locations',
    'product_categories', 'tax_codes', 'tax_rules', 'compliance_rules', 'bank_accounts', 'payment_methods', 'expense_categories', 'invoices', 'credit_notes', 'sales', 'purchases', 'purchase_returns',
    'expenses', 'payments', 'payment_allocations', 'bank_matches', 'bank_reconciliations', 'fixed_assets', 'einvoice_documents', 'documents', 'coaching_locations'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
  foreach t in array array['customers', 'suppliers', 'students', 'coaching_packages', 'coaching_sessions', 'products', 'inventory_items', 'sales', 'purchases', 'expenses', 'einvoice_documents'] loop
    execute format('create trigger %1$s_touch before update on public.%1$s for each row execute function app.touch()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ links that need tables created further down
alter table public.inventory_movements add foreign key (business_id, product_id) references public.products (business_id, id);
alter table public.inventory_movements add foreign key (business_id, location_id) references public.inventory_locations (business_id, id);
alter table public.sale_items add foreign key (business_id, activity_id) references public.business_activities (business_id, id);
alter table public.invoice_items add foreign key (business_id, activity_id) references public.business_activities (business_id, id);
