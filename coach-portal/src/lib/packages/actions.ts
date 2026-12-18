"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireCoach } from "@/lib/auth/session";
import { run } from "@/lib/bookings/rpc";
import { zonedToUtc } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import {
  adjustSchema, assignSchema, cancelPackageSchema, packageSchema, paymentSchema, refundSchema, settleSchema,
  type AdjustInput, type AssignInput, type PackageInput, type PaymentInput, type SettleInput,
} from "./schemas";

const FAIL: ActionResult = { ok: false, error: "Something went wrong. Please try again." };
const invalid = (e: z.ZodError): ActionResult => ({ ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(e) });
const log = (where: string, e: { code?: string } | null) => console.error(`[packages] ${where} failed`, { code: e?.code });
function refresh() {
  for (const p of ["/coach/packages", "/coach/payments", "/coach/dashboard", "/coach/clients", "/app/packages", "/app/payments", "/app/dashboard", "/app/bookings/new"]) revalidatePath(p);
  revalidatePath("/coach/packages/[id]", "page");
}
const fin = <T,>(r: ActionResult<T>): ActionResult => (r.ok ? { ok: true, message: r.message } : r);

// ------------------------------------------------------------ catalogue
export async function savePackage(packageId: string | null, input: PackageInput): Promise<ActionResult> {
  await requireCoach();
  const p = packageSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const row = { name: p.data.name, description: p.data.description, price_sen: p.data.price, total_credits: p.data.totalCredits, validity_days: p.data.validityDays };
  const { error } = packageId && z.uuid().safeParse(packageId).success
    ? await supabase.from("packages").update(row).eq("id", packageId)
    : await supabase.from("packages").insert(row);
  if (error) { log("save", error); return FAIL; }
  refresh();
  return { ok: true, message: packageId ? "Package updated. Packages already sold keep their original terms." : "Package added." };
}

export async function setPackageActive(packageId: string, active: boolean): Promise<ActionResult> {
  await requireCoach();
  if (!z.uuid().safeParse(packageId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("packages").update({ active }).eq("id", packageId);
  if (error) { log("active", error); return FAIL; }
  refresh();
  return { ok: true, message: active ? "Package can be sold again." : "Package hidden. Existing sold packages are unaffected." };
}

// ------------------------------------------------------------ sold packages (credits)
export async function assignPackage(input: AssignInput): Promise<ActionResult<{ id: string }>> {
  await requireCoach();
  const p = assignSchema.safeParse(input);
  if (!p.success) return invalid(p.error) as ActionResult<{ id: string }>;
  const supabase = await createClient();
  const when = p.data.purchasedAt ? zonedToUtc(p.data.purchasedAt, "00:00").toISOString() : new Date().toISOString();
  const r = await run<{ id: string }>("assign", supabase.rpc("assign_package", { p_client: p.data.clientId, p_package: p.data.packageId, p_purchased_at: when }), "Package assigned and credits granted.");
  if (r.ok) refresh();
  return r;
}

export async function adjustCredits(input: AdjustInput): Promise<ActionResult> {
  await requireCoach();
  const p = adjustSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const r = await run("adjust", supabase.rpc("adjust_credits", { p_client_package: p.data.clientPackageId, p_delta: p.data.delta, p_reason: p.data.reason }), "Credits adjusted and written to the ledger.");
  if (r.ok) refresh();
  return fin(r);
}

export async function cancelPackage(input: { clientPackageId: string; reason?: string }): Promise<ActionResult> {
  await requireCoach();
  const p = cancelPackageSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const r = await run("cancel-package", supabase.rpc("cancel_client_package", { p_client_package: p.data.clientPackageId, p_reason: p.data.reason }), "Package cancelled.");
  if (r.ok) refresh();
  return fin(r);
}

// ------------------------------------------------------------ payments (manual records)
export async function recordPayment(input: PaymentInput): Promise<ActionResult> {
  await requireCoach();
  const p = paymentSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const r = await run("record-payment", supabase.rpc("record_payment", {
    p_client: p.data.clientId, p_amount_sen: p.data.amount, p_paid_sen: p.data.received, p_method: p.data.method, p_paid_at: p.data.paidAt,
    p_reference: p.data.reference, p_notes: p.data.notes, p_client_package: p.data.clientPackageId, p_booking: p.data.bookingId,
  }), "Payment recorded.");
  if (r.ok) refresh();
  return fin(r);
}

export async function settlePayment(input: SettleInput): Promise<ActionResult> {
  await requireCoach();
  const p = settleSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const r = await run("settle", supabase.rpc("settle_payment", { p_payment: p.data.paymentId, p_additional_sen: p.data.additional, p_paid_at: p.data.paidAt }), "Amount added to the payment.");
  if (r.ok) refresh();
  return fin(r);
}

export async function refundPayment(input: { paymentId: string; note?: string }): Promise<ActionResult> {
  await requireCoach();
  const p = refundSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const r = await run("refund", supabase.rpc("refund_payment", { p_payment: p.data.paymentId, p_note: p.data.note }), "Payment marked as refunded.");
  if (r.ok) refresh();
  return fin(r);
}
