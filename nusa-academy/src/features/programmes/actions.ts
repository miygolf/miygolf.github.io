"use server";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SITE_TAG } from "@/features/site/tag";
import { requirePermission } from "@/lib/auth/access";
import { echo, failed, invalid, type ActionState } from "@/lib/errors";
import { checked, slugify, staffBase, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { AUDIENCES, CATEGORIES, STAGES } from "./constants";

const PERM = "programmes.manage";
const refresh = () => {
  updateTag(SITE_TAG);
  revalidatePath("/", "layout");
};
const keys = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [string, ...string[]];

const price = z.coerce.number({ error: "Price must be a number" }).min(0, "Price cannot be negative").max(100000, "Price is too high")
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Use at most 2 decimals (sen)");

const programmeSchema = z.object({
  name: z.string({ error: "Enter the programme name" }).min(2, "Enter the programme name").max(120),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Web address may use a–z, 0–9 and dashes only").max(60),
  description: z.string().max(2000).nullable(),
  category: z.enum(keys(CATEGORIES), { error: "Choose a category" }),
  audience: z.enum(keys(AUDIENCES)),
  nusa_focus: z.enum(keys(STAGES)).nullable(),
  default_duration_minutes: z.coerce.number({ error: "Duration must be a number" }).int().min(15, "At least 15 minutes").max(480, "At most 8 hours"),
  max_participants: z.coerce.number({ error: "Enter how many students" }).int().min(1, "At least 1 student").max(50, "At most 50 students"),
  base_price_myr: price.nullable(),
  auto_booking_enabled: z.boolean(),
  is_active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(999),
});

function readProgramme(fd: FormData) {
  const name = text(fd, "name") ?? "";
  return programmeSchema.safeParse({
    name,
    slug: text(fd, "slug") ?? slugify(name),
    description: text(fd, "description"),
    category: text(fd, "category"),
    audience: text(fd, "audience") ?? "all",
    nusa_focus: text(fd, "nusa_focus"),
    default_duration_minutes: text(fd, "default_duration_minutes"),
    max_participants: text(fd, "max_participants"),
    base_price_myr: text(fd, "base_price_myr"),
    auto_booking_enabled: checked(fd, "auto_booking_enabled"),
    is_active: fd.has("is_active_present") ? checked(fd, "is_active") : true,
    sort_order: text(fd, "sort_order") ?? "100",
  });
}

const dupSlug = (fd: FormData): ActionState => ({ ok: false, error: "Another programme already uses this web address.", values: echo(fd) });

export async function createProgrammeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const base = staffBase(fd);
  let id: string;
  try {
    await requirePermission(PERM);
    const parsed = readProgramme(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { data, error } = await supabase.from("programmes").insert(parsed.data).select("id").single();
    if (error) return error.code === "23505" ? dupSlug(fd) : failed(error, fd);
    id = data.id;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${base}/programmes/${id}?created=1`);
}

export async function updateProgrammeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const parsed = readProgramme(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("programmes").update(parsed.data).eq("id", id);
    if (error) return error.code === "23505" ? dupSlug(fd) : failed(error, fd);
    refresh();
    return { ok: true, message: "Programme saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

/** Which locations offer the programme, and the price at each (empty = base price). */
export async function saveProgrammeLocationsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const locationIds = z.array(z.guid()).parse(fd.getAll("location_ids"));
    const rows: { location_id: string; price_myr: number | null }[] = [];
    for (const locId of locationIds) {
      if (!checked(fd, `offer_${locId}`)) continue;
      const raw = text(fd, `price_${locId}`);
      if (raw === null) {
        rows.push({ location_id: locId, price_myr: null });
        continue;
      }
      const p = price.safeParse(raw);
      if (!p.success) return { ok: false, error: `Price: ${p.error.issues[0]?.message}`, values: echo(fd) };
      rows.push({ location_id: locId, price_myr: p.data });
    }
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_programme_locations", { p_programme_id: id, p_rows: rows });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: rows.length ? `Offered at ${rows.length} location${rows.length === 1 ? "" : "s"}.` : "Not offered at any location." };
  } catch (e) {
    return failed(e, fd);
  }
}
