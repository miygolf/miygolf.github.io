"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can } from "@/lib/auth/access";
import { allow } from "@/lib/auth/rate-limit";
import { getAccess, getUserId } from "@/lib/auth/session";
import { db, people, rows } from "@/lib/data";
import { friendly } from "@/lib/errors";
import { cleanPhone, match, normal, phoneKey, sameName } from "@/lib/miy-portal";
import { OPS } from "@/lib/ops";
import type { Result } from "@/lib/result";

const input = z.object({
  coach_id: z.union([z.literal(""), z.uuid()]),
  // same: how many people with this name the screen showed. More of them now = this one was added in the meantime.
  students: z.array(z.object({ name: z.string().max(160), phone: z.string().max(60), since: z.string().max(10), notes: z.string().max(3500), same: z.number().int().min(0).max(1000) })).max(40),
  packages: z.array(z.object({ name: z.string().max(120), type: z.string().max(20), lessons: z.number().int(), price: z.string().max(20), days: z.number().int().nullable() })).max(40),
});
export interface Imported { added: number; packages: number; skipped: { name: string; why: string }[] }

/**
 * Adds students and package prices from a MIY portal backup (read on the phone, see lib/miy-portal.ts). It uses the same
 * database functions as the forms, so permissions and rules are checked there again. No money is posted. Sending the same
 * list twice, for example after a lost connection, adds nobody twice.
 */
export async function importPortal(raw: unknown): Promise<Result<Imported>> {
  const uid = await getUserId(); if (!uid) return { ok: false, error: "Your session has ended. Sign in again." };
  const a = await getAccess(); if (!a) return { ok: false, error: "Your access has been switched off. Ask the owner." };
  if (!can(a, "coaching.manage")) return { ok: false, error: "You do not have permission to do this." };
  const parsed = input.safeParse(raw); if (!parsed.success) return { ok: false, error: "This list cannot be read. Choose the file again." };
  if (!(await allow({ action: "write", limit: 120, windowSeconds: 60, subject: uid }))) return { ok: false, error: "Too many changes in a short time. Wait a minute and try again." };
  const { coach_id, students, packages } = parsed.data, d = await db(), out: Imported = { added: 0, packages: 0, skipped: [] };
  const save = async (op: "save_student" | "save_package", p: unknown) => {
    const x = OPS[op].schema.safeParse(p); if (!x.success) return { error: x.error.issues[0]?.message ?? "Check the details." };
    const { data, error } = await d.rpc(op, { p_business: a.businessId, p: x.data }); return error ? { error: friendly(error, op) } : { id: data as string };
  };

  if (students.length) {
    const here = await people();
    for (const s of students) {
      const phone = cleanPhone(s.phone), m = match({ name: s.name, phone }, here), skip = (why: string) => out.skipped.push({ name: s.name, why });
      if (m.kind === "student" || sameName(s.name, here) > s.same) { skip("is already here"); continue; }
      const link = m.kind === "customer" ? m.person : null, taken = !link && phone ? here.find((p) => p.phone_key === phoneKey(phone)) : undefined;
      const notes = [taken && `Uses the same phone as ${taken.name}: ${phone}`, s.notes].filter(Boolean).join("\n");
      const r = await save("save_student", { customer_id: link?.id ?? "", name: s.name, phone: taken ? "" : phone, coach_id, registration_date: s.since, notes, is_active: true });
      if (r.error) { skip(r.error); continue; }
      out.added++; if (link) link.student = true; else here.push({ id: r.id!, name: s.name, phone_key: taken ? null : phoneKey(phone), student: true });
    }
  }
  if (packages.length) {
    const names = new Set((await rows(d.from("coaching_packages").select("package_name"))).map((x) => normal(x.package_name)));
    for (const p of packages) {
      if (names.has(normal(p.name))) { out.skipped.push({ name: p.name, why: "is already here" }); continue; }
      const r = await save("save_package", { package_name: p.name, lesson_type: p.type, session_count: String(p.lessons), price: p.price, duration_minutes: "60", validity_days: p.days ? String(p.days) : "", is_active: true });
      if (r.error) out.skipped.push({ name: p.name, why: r.error }); else { out.packages++; names.add(normal(p.name)); }
    }
  }
  revalidatePath("/", "layout");
  return { ok: true, data: out };
}
