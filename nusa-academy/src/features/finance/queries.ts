import "server-only";
import { DEFAULT_ACADEMY_NAME } from "@/lib/academy";
import { createClient } from "@/lib/supabase/server";

type Named = { name: string } | null;
type Person = { first_name: string; last_name: string } | null;
export const personName = (p: Person) => (p ? `${p.first_name} ${p.last_name}`.trim() : "Student");

// -----------------------------------------------------------------------------
// Packages (catalogue)
// -----------------------------------------------------------------------------
export type PackageRow = {
  id: string;
  name: string;
  description: string | null;
  audience: "junior" | "adult" | "all";
  price_myr: number;
  credits: number;
  validity_days: number;
  sale_ends_on: string | null;
  is_transferable: boolean;
  transfer_rules: string | null;
  is_active: boolean;
  sort_order: number;
  price_per_coach: boolean;
  discount_percent: number;
  coach_price_is_total: boolean;
  package_programmes: { programme_id: string; programmes: Named }[];
  package_locations: { location_id: string; locations: Named }[];
  package_coaches: { coach_id: string; coaches: { display_name: string } | null }[];
};
const PACKAGE_COLS =
  "id, name, description, audience, price_myr, credits, validity_days, sale_ends_on, is_transferable, transfer_rules, is_active, sort_order, price_per_coach, discount_percent, coach_price_is_total, package_programmes(programme_id, programmes(name)), package_locations(location_id, locations(name)), package_coaches(coach_id, coaches(display_name))";

export async function listPackages(activeOnly = false) {
  const supabase = await createClient();
  let q = supabase.from("packages").select(PACKAGE_COLS);
  if (activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q.order("sort_order").order("name");
  return { rows: (data ?? []) as unknown as PackageRow[], error: error?.message ?? null };
}

export async function getPackage(id: string) {
  const supabase = await createClient();
  const [pkg, programmes, locations, coaches] = await Promise.all([
    supabase.from("packages").select(PACKAGE_COLS).eq("id", id).maybeSingle(),
    supabase.from("programmes").select("id, name, is_active").order("sort_order").order("name"),
    supabase.from("locations").select("id, name, is_active").order("name"),
    supabase.from("coaches").select("id, display_name, is_active").order("display_name"),
  ]);
  return {
    coaches: (coaches.data ?? []) as { id: string; display_name: string; is_active: boolean }[],
    pkg: (pkg.data as unknown as PackageRow | null) ?? null,
    programmes: (programmes.data ?? []) as { id: string; name: string; is_active: boolean }[],
    locations: (locations.data ?? []) as { id: string; name: string; is_active: boolean }[],
  };
}

/** Packages a student can buy now (active, on sale, right age group). */
export function forStudent(rows: PackageRow[], isJunior: boolean, today: string) {
  return rows.filter(
    (p) => p.is_active && (!p.sale_ends_on || p.sale_ends_on >= today) && (p.audience === "all" || (p.audience === "junior") === isJunior),
  );
}

// -----------------------------------------------------------------------------
// Purchases, balances, payments
// -----------------------------------------------------------------------------
export type PurchaseRow = {
  id: string;
  student_id: string;
  package_id: string;
  package_name: string;
  price_myr: number;
  credits_total: number;
  starts_at: string | null;
  expires_at: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};
export type PaymentRow = {
  id: string;
  student_id: string;
  package_purchase_id: string | null;
  booking_id: string | null;
  amount_myr: number;
  status: string;
  reference: string | null;
  receipt_path: string | null;
  paid_at: string | null;
  created_at: string;
  verified_at: string | null;
  receipt_number: string | null;
  rejection_reason: string | null;
  notes: string | null;
  submitted_by: string | null;
  payment_methods: Named;
  students: Person;
  package_purchases: { package_name: string } | null;
  bookings: { starts_at: string; late_fee_percent: number | null; programmes: Named } | null;
  refunds: { id: string; amount_myr: number; reason: string; credits_reversed: number; processed_at: string | null; status: string }[];
};
const PAYMENT_COLS =
  "id, student_id, package_purchase_id, booking_id, amount_myr, status, reference, receipt_path, paid_at, created_at, verified_at, receipt_number, rejection_reason, notes, submitted_by, payment_methods(name), students(first_name, last_name), package_purchases(package_name), bookings(starts_at, late_fee_percent, programmes(name)), refunds(id, amount_myr, reason, credits_reversed, processed_at, status)";

export type LedgerRow = { id: string; package_purchase_id: string; entry_type: string; credits: number; reason: string | null; created_at: string; booking_id: string | null };

export type DueLesson = {
  id: string;
  student_id: string;
  starts_at: string;
  price_myr: number;
  status: string;
  /** Set when this is the fee for a late cancellation (share of the lesson price). */
  late_fee_percent: number | null;
  coach_top_up_myr: number;
  programmes: Named;
  coaches: { display_name: string } | null;
  due: number;
  pending: number;
};

/** Everything money-related for some students (RLS decides what is visible). */
export async function familyFinance(studentIds: string[]) {
  const ids = studentIds.length ? studentIds : ["00000000-0000-0000-0000-000000000000"];
  const supabase = await createClient();
  const [purchases, payments, lessons] = await Promise.all([
    supabase
      .from("package_purchases")
      .select("id, student_id, package_id, package_name, price_myr, credits_total, starts_at, expires_at, status, notes, created_at")
      .in("student_id", ids)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("payments").select(PAYMENT_COLS).in("student_id", ids).order("created_at", { ascending: false }).limit(200),
    supabase
      .from("bookings")
      .select("id, student_id, starts_at, price_myr, status, late_fee_percent, coach_top_up_myr, programmes(name), coaches(display_name)")
      .in("student_id", ids)
      .not("price_myr", "is", null)
      .or("status.in.(confirmed,completed,no_show),and(status.eq.cancelled,late_fee_percent.not.is.null)")
      .order("starts_at", { ascending: false })
      .limit(100),
  ]);
  const rows = (purchases.data ?? []) as PurchaseRow[];
  const purchaseIds = rows.map((r) => r.id);
  const ledger = purchaseIds.length
    ? ((
        await supabase
          .from("credit_ledger")
          .select("id, package_purchase_id, entry_type, credits, reason, created_at, booking_id")
          .in("package_purchase_id", purchaseIds)
          .order("created_at", { ascending: false })
      ).data ?? []) as LedgerRow[]
    : [];
  // Lessons already booked (upcoming) on each package, not yet taken off.
  const reserved = purchaseIds.length
    ? ((
        await supabase
          .from("bookings")
          .select("id, package_purchase_id")
          .in("package_purchase_id", purchaseIds)
          .in("status", ["requested", "confirmed"])
          .gte("starts_at", new Date().toISOString())
      ).data ?? []) as { id: string; package_purchase_id: string }[]
    : [];
  const takenOff = new Set(ledger.filter((l) => l.entry_type === "lesson_deduction" && l.booking_id).map((l) => l.booking_id));
  const pays = (payments.data ?? []) as unknown as PaymentRow[];
  const balance = (id: string) => ledger.filter((l) => l.package_purchase_id === id).reduce((s, l) => s + l.credits, 0);
  const paidFor = (pick: (p: PaymentRow) => boolean, statuses: string[]) =>
    pays.filter((p) => pick(p) && statuses.includes(p.status)).reduce((s, p) => s + Number(p.amount_myr), 0);
  const PAID = ["verified", "partially_refunded", "refunded"];
  const purchasesOut = rows.map((r) => ({
    ...r,
    credits_left: balance(r.id),
    credits_used: -ledger.filter((l) => l.package_purchase_id === r.id && (l.entry_type === "lesson_deduction" || l.entry_type === "lesson_reversal")).reduce((s, l) => s + l.credits, 0),
    credits_booked: reserved.filter((b) => b.package_purchase_id === r.id && !takenOff.has(b.id)).length,
    paid: paidFor((p) => p.package_purchase_id === r.id, PAID),
    pending: paidFor((p) => p.package_purchase_id === r.id, ["submitted"]),
    due: Number(r.price_myr) - paidFor((p) => p.package_purchase_id === r.id, [...PAID, "submitted"]),
    ledger: ledger.filter((l) => l.package_purchase_id === r.id),
  }));
  const lessonsOut = ((lessons.data ?? []) as unknown as DueLesson[])
    .map((b) => ({
      ...b,
      pending: paidFor((p) => p.booking_id === b.id, ["submitted"]),
      due: Number(b.price_myr) - paidFor((p) => p.booking_id === b.id, [...PAID, "submitted"]),
    }))
    .filter((b) => b.due > 0 || b.pending > 0);
  return {
    purchases: purchasesOut,
    payments: pays,
    lessons: lessonsOut,
    error: purchases.error?.message ?? payments.error?.message ?? null,
  };
}
export type FamilyFinance = Awaited<ReturnType<typeof familyFinance>>;
export type PurchaseWithBalance = FamilyFinance["purchases"][number];

export async function listPayments(filter: { statuses?: string[]; limit?: number; studentId?: string }) {
  const supabase = await createClient();
  let q = supabase.from("payments").select(PAYMENT_COLS);
  if (filter.statuses) q = q.in("status", filter.statuses);
  if (filter.studentId) q = q.eq("student_id", filter.studentId);
  const { data, error } = await q.order("created_at", { ascending: filter.statuses?.includes("submitted") ? true : false }).limit(filter.limit ?? 100);
  return { rows: (data ?? []) as unknown as PaymentRow[], error: error?.message ?? null };
}

export async function getPayment(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("payments").select(PAYMENT_COLS).eq("id", id).maybeSingle();
  return (data as unknown as PaymentRow | null) ?? null;
}

export async function paymentMethods(includeInactive = false) {
  const supabase = await createClient();
  let q = supabase.from("payment_methods").select("id, key, name, instructions, requires_reference, requires_receipt, is_online, is_active, sort_order");
  if (!includeInactive) q = q.eq("is_active", true);
  const { data } = await q.order("sort_order");
  return (data ?? []) as {
    id: string;
    key: string;
    name: string;
    instructions: string | null;
    requires_reference: boolean;
    requires_receipt: boolean;
    is_online: boolean;
    is_active: boolean;
    sort_order: number;
  }[];
}
export type MethodRow = Awaited<ReturnType<typeof paymentMethods>>[number];

/** A short-lived link to a receipt file (RLS on storage decides who may open it). */
export async function receiptLink(path: string | null) {
  if (!path) return null;
  const supabase = await createClient();
  const { data } = await supabase.storage.from("payment-receipts").createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}

// -----------------------------------------------------------------------------
// Attendance register
// -----------------------------------------------------------------------------
export type RegisterSession = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  coach_id: string;
  coaches: { display_name: string } | null;
  locations: Named;
  programmes: Named;
  bookings: {
    id: string;
    status: string;
    student_id: string;
    package_purchase_id: string | null;
    price_myr: number | null;
    students: Person & { is_junior?: boolean };
    booking_attendance: { status: string; credit_deducted: boolean; notes: string | null } | null;
  }[];
};

export async function registerSessions(filter: { from: string; to: string; coachId?: string }) {
  const supabase = await createClient();
  let q = supabase
    .from("lesson_sessions")
    .select(
      "id, starts_at, ends_at, status, coach_id, coaches(display_name), locations(name), programmes(name), bookings(id, status, student_id, package_purchase_id, price_myr, students(first_name, last_name, is_junior), booking_attendance(status, credit_deducted, notes))",
    )
    .gte("starts_at", filter.from)
    .lt("starts_at", filter.to)
    .neq("status", "cancelled");
  if (filter.coachId) q = q.eq("coach_id", filter.coachId);
  const { data, error } = await q.order("starts_at", { ascending: false }).limit(300);
  const rows = ((data ?? []) as unknown as RegisterSession[]).map((s) => ({
    ...s,
    bookings: s.bookings.filter((b) => ["confirmed", "completed", "no_show"].includes(b.status)),
  }));
  return { rows: rows.filter((s) => s.bookings.length > 0), error: error?.message ?? null };
}

// -----------------------------------------------------------------------------
// Coach pay
// -----------------------------------------------------------------------------
export type PayRuleRow = {
  id: string;
  coach_id: string | null;
  programme_id: string | null;
  location_id: string | null;
  rule_type: string;
  amount_myr: number | null;
  percentage: number | null;
  description: string | null;
  priority: number;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  coaches: { display_name: string } | null;
  programmes: Named;
  locations: Named;
};

export async function payRules(coachId?: string) {
  const supabase = await createClient();
  let q = supabase
    .from("coach_pay_rules")
    .select("id, coach_id, programme_id, location_id, rule_type, amount_myr, percentage, description, priority, effective_from, effective_to, is_active, coaches(display_name), programmes(name), locations(name)");
  if (coachId) q = q.or(`coach_id.eq.${coachId},coach_id.is.null`);
  const { data, error } = await q.order("is_active", { ascending: false }).order("priority").order("effective_from", { ascending: false });
  return { rows: (data ?? []) as unknown as PayRuleRow[], error: error?.message ?? null };
}

export type EarningRow = {
  id: string;
  coach_id: string;
  session_id: string;
  booking_id: string | null;
  statement_id: string | null;
  period_month: string;
  basis_myr: number | null;
  amount_myr: number;
  calculation: string | null;
  status: string;
  adjusted_reason: string | null;
  lesson_sessions: { starts_at: string; ends_at: string; programmes: Named; locations: Named } | null;
  bookings: { students: Person } | null;
};
const EARNING_COLS =
  "id, coach_id, session_id, booking_id, statement_id, period_month, basis_myr, amount_myr, calculation, status, adjusted_reason, lesson_sessions(starts_at, ends_at, programmes(name), locations(name)), bookings(students(first_name, last_name))";

export async function earnings(filter: { coachId?: string; month?: string; statementId?: string }) {
  const supabase = await createClient();
  let q = supabase.from("coach_earnings").select(EARNING_COLS).neq("status", "void");
  if (filter.coachId) q = q.eq("coach_id", filter.coachId);
  if (filter.month) q = q.eq("period_month", filter.month);
  if (filter.statementId) q = q.eq("statement_id", filter.statementId);
  const { data, error } = await q.limit(1000);
  const rows = ((data ?? []) as unknown as EarningRow[]).sort((a, b) =>
    (a.lesson_sessions?.starts_at ?? "").localeCompare(b.lesson_sessions?.starts_at ?? ""),
  );
  return { rows, error: error?.message ?? null };
}

export type StatementRow = {
  id: string;
  coach_id: string;
  period_month: string;
  total_myr: number;
  lesson_count: number;
  status: string;
  approved_at: string | null;
  paid_at: string | null;
  notes: string | null;
  coaches: { display_name: string } | null;
};
const STATEMENT_COLS = "id, coach_id, period_month, total_myr, lesson_count, status, approved_at, paid_at, notes, coaches(display_name)";

export async function statements(filter: { coachId?: string; month?: string; id?: string }) {
  const supabase = await createClient();
  let q = supabase.from("coach_statements").select(STATEMENT_COLS);
  if (filter.coachId) q = q.eq("coach_id", filter.coachId);
  if (filter.month) q = q.eq("period_month", filter.month);
  if (filter.id) q = q.eq("id", filter.id);
  const { data, error } = await q.order("period_month", { ascending: false }).limit(200);
  return { rows: (data ?? []) as unknown as StatementRow[], error: error?.message ?? null };
}

export async function coachList() {
  const supabase = await createClient();
  const { data } = await supabase.from("coaches").select("id, display_name, is_active").order("display_name");
  return (data ?? []) as { id: string; display_name: string; is_active: boolean }[];
}

export async function academyName() {
  const supabase = await createClient();
  const { data } = await supabase.from("system_settings").select("value").eq("key", "academy.name").maybeSingle();
  return typeof data?.value === "string" ? data.value : DEFAULT_ACADEMY_NAME;
}
