"use server";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SITE_TAG } from "@/features/site/tag";
import { requirePermission } from "@/lib/auth/access";
import { echo, failed, invalid, type ActionState } from "@/lib/errors";
import { checked, slugify, staffBase, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { FACILITY_TYPES, WEEKDAYS } from "./constants";

const PERM = "locations.manage";
const refresh = () => {
  updateTag(SITE_TAG);
  revalidatePath("/", "layout");
};

const optional = <T extends z.ZodType>(schema: T) => schema.nullable();

const locationSchema = z.object({
  name: z.string().min(2, "Enter the location name").max(120),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Web address may use a–z, 0–9 and dashes only").max(60),
  description: optional(z.string().max(2000)),
  address_line1: z.string({ error: "Enter the address" }).min(3, "Enter the address").max(200),
  address_line2: optional(z.string().max(200)),
  postcode: optional(z.string().regex(/^[0-9]{5}$/, "Postcode must be 5 digits")),
  city: z.string({ error: "Enter the city" }).min(2, "Enter the city").max(80),
  state: z.string({ error: "Choose a state" }).min(2, "Choose a state").max(80),
  phone: optional(z.string().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number")),
  email: optional(z.email("Enter a valid email address").max(200)),
  whatsapp: optional(z.string().regex(/^\+?[0-9]{8,15}$/, "WhatsApp number: digits only, e.g. 60123456789")),
  latitude: optional(z.coerce.number().min(-90).max(90)),
  longitude: optional(z.coerce.number().min(-180).max(180)),
  max_concurrent_sessions: optional(z.coerce.number().int().min(1, "Capacity must be at least 1").max(100)),
  auto_booking_enabled: z.boolean(),
});

function readLocation(fd: FormData) {
  const name = text(fd, "name") ?? "";
  return locationSchema.safeParse({
    name,
    slug: text(fd, "slug") ?? slugify(name),
    description: text(fd, "description"),
    address_line1: text(fd, "address_line1"),
    address_line2: text(fd, "address_line2"),
    postcode: text(fd, "postcode"),
    city: text(fd, "city"),
    state: text(fd, "state"),
    phone: text(fd, "phone"),
    email: text(fd, "email"),
    whatsapp: text(fd, "whatsapp")?.replace(/[\s-]/g, "") ?? null,
    latitude: text(fd, "latitude"),
    longitude: text(fd, "longitude"),
    max_concurrent_sessions: text(fd, "max_concurrent_sessions"),
    auto_booking_enabled: checked(fd, "auto_booking_enabled"),
  });
}

export async function createLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const base = staffBase(fd);
  let id: string;
  try {
    await requirePermission(PERM);
    const parsed = readLocation(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { data, error } = await supabase.from("locations").insert(parsed.data).select("id").single();
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Another location already uses this web address.", values: echo(fd) };
      return failed(error, fd);
    }
    id = data.id;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${base}/locations/${id}?created=1`);
}

export async function updateLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const parsed = readLocation(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("locations").update(parsed.data).eq("id", id);
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Another location already uses this web address.", values: echo(fd) };
      return failed(error, fd);
    }
    refresh();
    return { ok: true, message: "Location saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function setLocationActiveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const active = fd.get("active") === "true";
    const supabase = await createClient();
    const { error } = await supabase.from("locations").update({ is_active: active }).eq("id", id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: active ? "Location reopened." : "Location closed." };
  } catch (e) {
    return failed(e);
  }
}

const time = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM times");

/** Weekly hours: per day an "open" box and up to two time ranges (e.g. a lunch break). */
export async function saveHoursAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const hours: { weekday: number; opens_at: string; closes_at: string }[] = [];
    for (const { day, label } of WEEKDAYS) {
      if (!checked(fd, `d${day}_open`)) continue;
      for (const n of [1, 2]) {
        const s = text(fd, `d${day}_s${n}`);
        const e = text(fd, `d${day}_e${n}`);
        if (!s && !e) continue;
        if (!s || !e || !time.safeParse(s).success || !time.safeParse(e).success) {
          return { ok: false, error: `${label}: enter both an opening and a closing time.`, values: echo(fd) };
        }
        if (e <= s) return { ok: false, error: `${label}: closing time must be after opening time.`, values: echo(fd) };
        hours.push({ weekday: day, opens_at: s, closes_at: e });
      }
      if (!hours.some((h) => h.weekday === day)) {
        return { ok: false, error: `${label} is marked open — add its hours or untick it.`, values: echo(fd) };
      }
    }
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_location_hours", { p_location_id: id, p_hours: hours });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Opening hours saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

const closureSchema = z
  .object({
    starts_on: z.iso.date("Choose the first closed day"),
    ends_on: z.iso.date("Choose the last closed day"),
    reason: z.string().max(200).nullable(),
  })
  .refine((v) => v.ends_on >= v.starts_on, { message: "The last day cannot be before the first day", path: ["ends_on"] });

export async function addClosureAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const location_id = z.guid().parse(fd.get("location_id"));
    const parsed = closureSchema.safeParse({
      starts_on: text(fd, "starts_on"),
      ends_on: text(fd, "ends_on") ?? text(fd, "starts_on"),
      reason: text(fd, "reason"),
    });
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("location_closures").insert({ location_id, ...parsed.data });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Closure added." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function deleteClosureAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { error } = await supabase.from("location_closures").delete().eq("id", id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Closure removed." };
  } catch (e) {
    return failed(e);
  }
}

const facilitySchema = z.object({
  name: z.string({ error: "Enter a facility name" }).min(1, "Enter a facility name").max(80),
  facility_type: z.enum(FACILITY_TYPES.map((f) => f.key) as [string, ...string[]], { error: "Choose a type" }),
  capacity: z.coerce.number({ error: "Capacity must be a number" }).int().min(1, "Capacity must be at least 1").max(200),
  is_bookable: z.boolean(),
  is_active: z.boolean(),
  notes: z.string().max(500).nullable(),
});

function readFacility(fd: FormData) {
  return facilitySchema.safeParse({
    name: text(fd, "name"),
    facility_type: text(fd, "facility_type"),
    capacity: text(fd, "capacity") ?? "1",
    is_bookable: checked(fd, "is_bookable"),
    is_active: fd.has("is_active_present") ? checked(fd, "is_active") : true,
    notes: text(fd, "notes"),
  });
}

export async function addFacilityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const location_id = z.guid().parse(fd.get("location_id"));
    const parsed = readFacility(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("location_facilities").insert({ location_id, ...parsed.data });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "This location already has a facility with that name.", values: echo(fd) };
      return failed(error, fd);
    }
    refresh();
    return { ok: true, message: "Facility added." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function updateFacilityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const parsed = readFacility(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("location_facilities").update(parsed.data).eq("id", id);
    if (error) {
      if (error.code === "23505") return { ok: false, error: "This location already has a facility with that name.", values: echo(fd) };
      return failed(error, fd);
    }
    refresh();
    return { ok: true, message: "Facility saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function deleteFacilityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { error } = await supabase.from("location_facilities").delete().eq("id", id);
    if (error) {
      if (error.code === "23503") return { ok: false, error: "This facility has lessons on record. Switch it off instead of deleting it." };
      return failed(error);
    }
    refresh();
    return { ok: true, message: "Facility deleted." };
  } catch (e) {
    return failed(e);
  }
}
