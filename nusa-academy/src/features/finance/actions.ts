"use server";
import { kickOutbox } from "@/lib/notify/outbox";
import { revalidatePath, updateTag } from "next/cache";
import { SITE_TAG } from "@/features/site/tag";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess, requirePermission } from "@/lib/auth/access";
import { echo, failed, invalid, type ActionState } from "@/lib/errors";
import { checked, safePath, staffBase, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { ATTENDANCE, PAY_RULE_TYPES } from "./constants";

const refresh = () => {
  updateTag(SITE_TAG);
  revalidatePath("/", "layout");
  kickOutbox();
};
const keys = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [string, ...string[]];
const fail = (msg: string, fd: FormData): ActionState => ({ ok: false, error: msg, values: echo(fd) });

const money = (label: string) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(0, `${label} cannot be negative`)
    .max(999999, `${label} is too high`)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Use at most 2 decimals (sen)");
const reason = z.string({ error: "Give a short reason" }).trim().min(3, "Give a short reason").max(500);

// =============================================================================
// Package catalogue (packages.manage)
// =============================================================================
const packageSchema = z.object({
  name: z.string({ error: "Enter the package name" }).min(2, "Enter the package name").max(120),
  description: z.string().max(2000).nullable(),
  audience: z.enum(["all", "junior", "adult"]),
  price_myr: money("Price"),
  credits: z.coerce.number({ error: "Enter the number of lessons" }).int("Whole lessons only").min(1, "At least 1 lesson").max(500, "At most 500 lessons"),
  validity_days: z.coerce.number({ error: "Enter how many days it lasts" }).int().min(1, "At least 1 day").max(1095, "At most 3 years"),
  sale_ends_on: z.iso.date().nullable(),
  is_transferable: z.boolean(),
  transfer_rules: z.string().max(1000).nullable(),
  is_active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(999),
  price_per_coach: z.boolean(),
  coach_price_is_total: z.boolean(),
  discount_percent: z.coerce.number({ error: "Enter a discount between 0 and 90" }).min(0, "At least 0").max(90, "At most 90"),
});

function readPackage(fd: FormData) {
  return packageSchema.safeParse({
    name: text(fd, "name") ?? "",
    description: text(fd, "description"),
    audience: text(fd, "audience") ?? "all",
    price_myr: text(fd, "price_myr"),
    credits: text(fd, "credits"),
    validity_days: text(fd, "validity_days"),
    sale_ends_on: text(fd, "sale_ends_on"),
    is_transferable: checked(fd, "is_transferable"),
    transfer_rules: text(fd, "transfer_rules"),
    is_active: fd.has("is_active_present") ? checked(fd, "is_active") : true,
    sort_order: text(fd, "sort_order") ?? "100",
    price_per_coach: checked(fd, "price_per_coach"),
    coach_price_is_total: fd.has("coach_price_is_total_present") ? checked(fd, "coach_price_is_total") : true,
    discount_percent: text(fd, "discount_percent") ?? "0",
  });
}

export async function createPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const base = staffBase(fd);
  let id: string;
  try {
    await requirePermission("packages.manage");
    const parsed = readPackage(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { data, error } = await supabase.from("packages").insert(parsed.data).select("id").single();
    if (error) return failed(error, fd);
    id = data.id;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${base}/packages/${id}?created=1`);
}

export async function updatePackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("packages.manage");
    const id = z.guid().parse(fd.get("id"));
    const parsed = readPackage(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("packages").update(parsed.data).eq("id", id);
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Package saved. Packages already sold keep their price and lessons." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function savePackageScopeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("packages.manage");
    const id = z.guid().parse(fd.get("id"));
    const programmes = z.array(z.guid()).parse(fd.getAll("programme_ids"));
    const locations = z.array(z.guid()).parse(fd.getAll("location_ids"));
    const coaches = z.array(z.guid()).parse(fd.getAll("coach_ids"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_package_scope", { p_package_id: id, p_programme_ids: programmes, p_location_ids: locations, p_coach_ids: coaches });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Saved. New bookings use these rules." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function runExpiryAction(_prev: ActionState, _fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("packages.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("run_package_expiry");
    if (error) return failed(error);
    refresh();
    const n = Number(data ?? 0);
    return { ok: true, message: n ? `${n} package${n === 1 ? "" : "s"} expired.` : "No packages were due to expire." };
  } catch (e) {
    return failed(e);
  }
}

// =============================================================================
// Purchases
// =============================================================================
export async function buyPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const portal = fd.get("portal") === "parent" ? "/parent" : "/student";
  let target: string;
  try {
    await requireAccess();
    const studentId = z.guid().parse(fd.get("student_id"));
    const packageId = z.guid().parse(fd.get("package_id"));
    const supabase = await createClient();
    const terms = fd.get("terms_version_id") ? z.guid().parse(fd.get("terms_version_id")) : null;
    const coachId = fd.get("coach_id") ? z.guid().parse(fd.get("coach_id")) : null;
    const { data, error } = await supabase.rpc("purchase_package", { p_student_id: studentId, p_package_id: packageId, p_terms_version_id: terms, p_coach_id: coachId });
    if (error) return failed(error, fd);
    const { data: pp } = await supabase.from("package_purchases").select("status").eq("id", data as string).maybeSingle();
    target = pp?.status === "active" ? `${portal}/packages?started=1` : `${portal}/packages/pay?purchase=${data}`;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(target);
}

export async function waiveLateFeeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("booking_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("waive_late_fee", { p_booking_id: id, p_reason: text(fd, "reason") ?? "" });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Fee waived." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function cancelPurchaseAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("purchase_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("cancel_purchase", { p_purchase_id: id, p_reason: text(fd, "reason") });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Purchase cancelled." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function sellPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("packages.manage");
    const studentId = z.guid().parse(fd.get("student_id"));
    const packageId = z.guid({ error: "Choose a package" }).safeParse(fd.get("package_id"));
    if (!packageId.success) return { ok: false, error: "Choose a package", fieldErrors: { package_id: "Choose a package" }, values: echo(fd) };
    const rawPrice = text(fd, "price_myr");
    const price = rawPrice === null ? null : money("Price").safeParse(rawPrice);
    if (price && !price.success) return { ok: false, error: price.error.issues[0]!.message, fieldErrors: { price_myr: price.error.issues[0]!.message }, values: echo(fd) };
    const note = text(fd, "note");
    if (note && note.length > 500) return fail("The note is too long (500 characters at most).", fd);
    const supabase = await createClient();
    const { error } = await supabase.rpc("sell_package", {
      p_student_id: studentId,
      p_package_id: packageId.data,
      p_price_myr: price ? price.data : null,
      p_activate: checked(fd, "activate"),
      p_note: note,
      p_coach_id: fd.get("coach_id") ? z.guid().parse(fd.get("coach_id")) : null,
    });
    if (error) return failed(error, fd);
    refresh();
    return {
      ok: true,
      message: checked(fd, "activate") ? "Package sold and started. The unpaid amount shows as outstanding." : "Package sold. It starts when payment is verified.",
    };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function adjustCreditsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("credits.adjust");
    const id = z.guid().parse(fd.get("purchase_id"));
    const credits = z.coerce.number({ error: "Enter a whole number" }).int("Enter a whole number").min(-500).max(500)
      .refine((n) => n !== 0, "Enter a number other than 0").safeParse(text(fd, "credits"));
    if (!credits.success) return { ok: false, error: credits.error.issues[0]!.message, fieldErrors: { credits: credits.error.issues[0]!.message }, values: echo(fd) };
    const why = reason.safeParse(text(fd, "reason") ?? "");
    if (!why.success) return { ok: false, error: why.error.issues[0]!.message, fieldErrors: { reason: why.error.issues[0]!.message }, values: echo(fd) };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("adjust_credits", { p_purchase_id: id, p_credits: credits.data, p_reason: why.data });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: `Saved. ${data} credit${data === 1 ? "" : "s"} left.` };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function extendPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("packages.manage");
    const id = z.guid().parse(fd.get("purchase_id"));
    const day = z.iso.date({ error: "Choose the new last day" }).safeParse(text(fd, "last_day"));
    if (!day.success) return { ok: false, error: "Choose the new last day", fieldErrors: { last_day: "Choose the new last day" }, values: echo(fd) };
    const why = reason.safeParse(text(fd, "reason") ?? "");
    if (!why.success) return { ok: false, error: why.error.issues[0]!.message, fieldErrors: { reason: why.error.issues[0]!.message }, values: echo(fd) };
    const supabase = await createClient();
    const { error } = await supabase.rpc("extend_package", { p_purchase_id: id, p_last_day: day.data, p_reason: why.data });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Expiry extended." };
  } catch (e) {
    return failed(e, fd);
  }
}

// =============================================================================
// Payments
// =============================================================================

/** Payer (proof of a transfer) or staff (record a payment, optionally verify). */
export async function submitPaymentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const done = safePath(fd.get("done"), "/");
  const staff = fd.get("staff") === "1";
  try {
    await requireAccess();
    const purchaseId = text(fd, "purchase_id");
    const bookingId = text(fd, "booking_id");
    const methodId = z.guid({ error: "Choose how you paid" }).safeParse(fd.get("method_id"));
    if (!methodId.success) return { ok: false, error: "Choose how you paid", fieldErrors: { method_id: "Choose how you paid" }, values: echo(fd) };
    const amount = money("Amount").refine((v) => v > 0, "Enter the amount paid").safeParse(text(fd, "amount") ?? "");
    if (!amount.success) return { ok: false, error: amount.error.issues[0]!.message, fieldErrors: { amount: amount.error.issues[0]!.message }, values: echo(fd) };
    const paidOn = text(fd, "paid_on");
    if (paidOn && !z.iso.date().safeParse(paidOn).success) return { ok: false, error: "Choose the payment date", fieldErrors: { paid_on: "Choose the payment date" }, values: echo(fd) };
    const reference = text(fd, "reference");
    const note = text(fd, "note");
    if ((reference?.length ?? 0) > 120 || (note?.length ?? 0) > 500) return fail("Text is too long.", fd);
    const supabase = await createClient();
    const { error } = await supabase.rpc("submit_payment", {
      p_purchase_id: purchaseId ? z.guid().parse(purchaseId) : null,
      p_booking_id: bookingId ? z.guid().parse(bookingId) : null,
      p_method_id: methodId.data,
      p_amount: amount.data,
      p_reference: reference,
      p_receipt_path: text(fd, "receipt_path"),
      p_paid_on: paidOn,
      p_note: note,
      p_verify_now: staff && checked(fd, "verify_now"),
    });
    if (error) return failed(error, fd);
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  if (staff) return { ok: true, message: checked(fd, "verify_now") ? "Payment recorded and verified — receipt issued." : "Payment recorded. It waits for verification." };
  redirect(done);
}

export async function verifyPaymentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("payments.verify");
    const id = z.guid().parse(fd.get("payment_id"));
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("verify_payment", { p_payment_id: id });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: `Verified — receipt ${data} issued.` };
  } catch (e) {
    return failed(e);
  }
}

export async function rejectPaymentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("payments.verify");
    const id = z.guid().parse(fd.get("payment_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("reject_payment", { p_payment_id: id, p_reason: text(fd, "reason") });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Marked as not accepted — the payer has been told why." };
  } catch (e) {
    return failed(e);
  }
}

export async function recordRefundAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("refunds.manage");
    const id = z.guid().parse(fd.get("payment_id"));
    const amount = money("Amount").refine((v) => v > 0, "Enter the refund amount").safeParse(text(fd, "amount") ?? "");
    if (!amount.success) return { ok: false, error: amount.error.issues[0]!.message, fieldErrors: { amount: amount.error.issues[0]!.message }, values: echo(fd) };
    const credits = z.coerce.number().int("Whole credits only").min(0, "Cannot be negative").max(500).safeParse(text(fd, "credits") ?? "0");
    if (!credits.success) return { ok: false, error: credits.error.issues[0]!.message, fieldErrors: { credits: credits.error.issues[0]!.message }, values: echo(fd) };
    const why = reason.safeParse(text(fd, "reason") ?? "");
    if (!why.success) return { ok: false, error: why.error.issues[0]!.message, fieldErrors: { reason: why.error.issues[0]!.message }, values: echo(fd) };
    const method = text(fd, "method_id");
    const supabase = await createClient();
    const { error } = await supabase.rpc("record_refund", {
      p_payment_id: id,
      p_amount: amount.data,
      p_reason: why.data,
      p_credits: credits.data,
      p_method_id: method ? z.guid().parse(method) : null,
      p_reference: text(fd, "reference"),
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Refund recorded." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function savePaymentMethodAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("payments.manage");
    const id = z.guid().parse(fd.get("id"));
    const name = z.string().trim().min(2, "Enter a name").max(80).safeParse(text(fd, "name") ?? "");
    if (!name.success) return { ok: false, error: name.error.issues[0]!.message, fieldErrors: { name: name.error.issues[0]!.message }, values: echo(fd) };
    const instructions = text(fd, "instructions");
    if (instructions && instructions.length > 1000) return fail("Instructions are too long (1000 characters at most).", fd);
    const supabase = await createClient();
    const { error } = await supabase
      .from("payment_methods")
      .update({
        name: name.data,
        instructions,
        requires_reference: checked(fd, "requires_reference"),
        requires_receipt: checked(fd, "requires_receipt"),
        is_active: checked(fd, "is_active"),
      })
      .eq("id", id);
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

// =============================================================================
// Attendance (coach for own lessons, staff with attendance.manage)
// =============================================================================
export async function markAttendanceAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("booking_id"));
    const status = z.enum(keys(ATTENDANCE), { error: "Choose present, late, no-show or excused" }).safeParse(fd.get("status"));
    if (!status.success) return fail("Choose present, late, no-show or excused", fd);
    const notes = text(fd, "notes");
    if (notes && notes.length > 1000) return fail("The note is too long (1000 characters at most).", fd);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("mark_attendance", { p_booking_id: id, p_status: status.data, p_notes: notes });
    if (error) return failed(error, fd);
    refresh();
    const r = (data ?? {}) as { charged?: boolean; credits_left?: number | null };
    const label = ATTENDANCE.find((a) => a.key === status.data)!.label;
    return {
      ok: true,
      message: r.charged
        ? `${label} — 1 credit used${typeof r.credits_left === "number" ? `, ${r.credits_left} left` : ""}.`
        : `${label} — no credit used.`,
    };
  } catch (e) {
    return failed(e, fd);
  }
}

// =============================================================================
// Coach pay (coach_pay.manage)
// =============================================================================
const optionalGuid = (fd: FormData, key: string) => {
  const v = text(fd, key);
  return v ? z.guid().parse(v) : null;
};

export async function savePayRuleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("coach_pay.manage");
    const id = text(fd, "id");
    const type = z.enum(keys(PAY_RULE_TYPES), { error: "Choose how the coach is paid" }).safeParse(fd.get("rule_type"));
    if (!type.success) return { ok: false, error: "Choose how the coach is paid", fieldErrors: { rule_type: "Choose how the coach is paid" }, values: echo(fd) };
    const unit = PAY_RULE_TYPES.find((t) => t.key === type.data)!.unit;
    let amount: number | null = null;
    let percentage: number | null = null;
    if (unit === "amount") {
      const a = money("Amount").safeParse(text(fd, "amount_myr") ?? "");
      if (!a.success) return { ok: false, error: a.error.issues[0]!.message, fieldErrors: { amount_myr: a.error.issues[0]!.message }, values: echo(fd) };
      amount = a.data;
    } else if (unit === "percentage") {
      const p = z.coerce.number({ error: "Enter a percentage" }).min(0, "0 to 100").max(100, "0 to 100").safeParse(text(fd, "percentage") ?? "");
      if (!p.success) return { ok: false, error: p.error.issues[0]!.message, fieldErrors: { percentage: p.error.issues[0]!.message }, values: echo(fd) };
      percentage = p.data;
    }
    const description = text(fd, "description");
    if (type.data === "custom" && !description) return { ok: false, error: "Describe the custom rule", fieldErrors: { description: "Describe the custom rule" }, values: echo(fd) };
    const from = z.iso.date({ error: "Choose the start date" }).safeParse(text(fd, "effective_from"));
    if (!from.success) return { ok: false, error: "Choose the start date", fieldErrors: { effective_from: "Choose the start date" }, values: echo(fd) };
    const to = text(fd, "effective_to");
    if (to && (!z.iso.date().safeParse(to).success || to < from.data)) return { ok: false, error: "The end date must be after the start date", fieldErrors: { effective_to: "The end date must be after the start date" }, values: echo(fd) };
    const priority = z.coerce.number().int().min(1).max(999).safeParse(text(fd, "priority") ?? "100");
    if (!priority.success) return fail("Priority must be 1 to 999", fd);
    const row = {
      coach_id: optionalGuid(fd, "coach_id"),
      programme_id: optionalGuid(fd, "programme_id"),
      location_id: optionalGuid(fd, "location_id"),
      rule_type: type.data,
      amount_myr: amount,
      percentage,
      description: description?.slice(0, 300) ?? null,
      priority: priority.data,
      effective_from: from.data,
      effective_to: to,
      is_active: fd.has("is_active_present") ? checked(fd, "is_active") : true,
    };
    const supabase = await createClient();
    const { error } = id
      ? await supabase.from("coach_pay_rules").update(row).eq("id", z.guid().parse(id))
      : await supabase.from("coach_pay_rules").insert(row);
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: id ? "Rule saved. Recalculate a month to apply it to past lessons." : "Rule added. Recalculate a month to apply it to past lessons." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function generateStatementAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const done = safePath(fd.get("done"), "/admin/coach-pay");
  let id: string;
  try {
    await requirePermission("coach_pay.manage");
    const coachId = z.guid().parse(fd.get("coach_id"));
    const month = z.iso.date().parse(fd.get("month"));
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("generate_coach_statement", { p_coach_id: coachId, p_month: month });
    if (error) return failed(error);
    id = data as string;
  } catch (e) {
    return failed(e);
  }
  refresh();
  redirect(`${done}/statements/${id}`);
}

export async function recalculateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("coach_pay.manage");
    const coachId = z.guid().parse(fd.get("coach_id"));
    const month = z.iso.date().parse(fd.get("month"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("generate_coach_statement", { p_coach_id: coachId, p_month: month });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Recalculated with the current pay rules." };
  } catch (e) {
    return failed(e);
  }
}

export async function adjustEarningAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("coach_pay.manage");
    const id = z.guid().parse(fd.get("earning_id"));
    const amount = money("Amount").safeParse(text(fd, "amount") ?? "");
    if (!amount.success) return { ok: false, error: amount.error.issues[0]!.message, fieldErrors: { amount: amount.error.issues[0]!.message }, values: echo(fd) };
    const why = reason.safeParse(text(fd, "reason") ?? "");
    if (!why.success) return { ok: false, error: why.error.issues[0]!.message, fieldErrors: { reason: why.error.issues[0]!.message }, values: echo(fd) };
    const supabase = await createClient();
    const { error } = await supabase.rpc("adjust_earning", { p_earning_id: id, p_amount: amount.data, p_reason: why.data });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Line changed." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function approveStatementAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("coach_pay.manage");
    const id = z.guid().parse(fd.get("statement_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("approve_coach_statement", { p_statement_id: id });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Statement approved — the coach has been told." };
  } catch (e) {
    return failed(e);
  }
}

export async function markStatementPaidAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("coach_pay.manage");
    const id = z.guid().parse(fd.get("statement_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("mark_statement_paid", { p_statement_id: id, p_note: text(fd, "reason") });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Marked as paid." };
  } catch (e) {
    return failed(e);
  }
}

/** Removes a package that was never sold; one that has been sold is taken off sale instead (history is kept). */
export async function removePackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const base = staffBase(fd);
  try {
    await requirePermission("packages.manage");
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { count } = await supabase.from("package_purchases").select("*", { count: "exact", head: true }).eq("package_id", id);
    if ((count ?? 0) > 0) {
      const { error } = await supabase.from("packages").update({ is_active: false }).eq("id", id);
      if (error) return failed(error, fd);
      refresh();
      return { ok: true, message: "This package was already sold, so it is taken off sale instead of deleted. Students keep their lessons and history." };
    }
    const { error } = await supabase.from("packages").delete().eq("id", id);
    if (error) return failed(error, fd);
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${base}/packages`);
}
