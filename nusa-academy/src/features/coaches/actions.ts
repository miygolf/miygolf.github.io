"use server";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { SITE_TAG } from "@/features/site/tag";
import { requirePermission } from "@/lib/auth/access";
import { failed, invalid, type ActionState } from "@/lib/errors";
import { checked, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { readCoachVideoApp } from "@/features/video-app/schema";

const PERM = "coaches.manage";
const refresh = () => {
  updateTag(SITE_TAG);
  revalidatePath("/", "layout");
};

const coachSchema = z.object({
  display_name: z.string({ error: "Enter the coach's name" }).min(2, "Enter the coach's name").max(80),
  title: z.string().max(80).nullable(),
  bio: z.string().max(2000, "Bio is limited to 2,000 characters").nullable(),
  specialties: z.array(z.string().min(1).max(40)).max(12, "Up to 12 specialties"),
  certifications: z.string().max(1000).nullable(),
  default_lesson_minutes: z.coerce.number({ error: "Lesson length must be a number" }).int().min(15, "At least 15 minutes").max(480),
  auto_booking_enabled: z.boolean(),
  is_active: z.boolean(),
});

export async function updateCoachAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const parsed = coachSchema.safeParse({
      display_name: text(fd, "display_name"),
      title: text(fd, "title"),
      bio: text(fd, "bio"),
      specialties: (text(fd, "specialties") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      certifications: text(fd, "certifications"),
      default_lesson_minutes: text(fd, "default_lesson_minutes"),
      auto_booking_enabled: checked(fd, "auto_booking_enabled"),
      is_active: checked(fd, "is_active"),
    });
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const videoApp = readCoachVideoApp(fd);
    if (!videoApp.success) return invalid(videoApp.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("coaches").update({ ...parsed.data, ...videoApp.data }).eq("id", id);
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Coach saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function addCoachLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const coach_id = z.guid().parse(fd.get("coach_id"));
    const location_id = z.guid({ error: "Choose a location" }).parse(fd.get("location_id"));
    const supabase = await createClient();
    const { count } = await supabase.from("coach_locations").select("*", { count: "exact", head: true }).eq("coach_id", coach_id);
    const { error } = await supabase.from("coach_locations").insert({ coach_id, location_id, is_primary: (count ?? 0) === 0 });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "The coach already works at this location." };
      return failed(error);
    }
    refresh();
    return { ok: true, message: "Location added." };
  } catch (e) {
    return failed(e);
  }
}

export async function removeCoachLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const coach_id = z.guid().parse(fd.get("coach_id"));
    const location_id = z.guid().parse(fd.get("location_id"));
    const supabase = await createClient();
    const { error } = await supabase.from("coach_locations").delete().eq("coach_id", coach_id).eq("location_id", location_id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Location removed." };
  } catch (e) {
    return failed(e);
  }
}

export async function setPrimaryLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const coach_id = z.guid().parse(fd.get("coach_id"));
    const location_id = z.guid().parse(fd.get("location_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_primary_coach_location", { p_coach_id: coach_id, p_location_id: location_id });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Home base updated." };
  } catch (e) {
    return failed(e);
  }
}

export async function saveCoachPricesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const coachId = z.guid().parse(fd.get("coach_id"));
    const supabase = await createClient();
    const keep: { coach_id: string; programme_id: string; price_myr: number }[] = [];
    const drop: string[] = [];
    for (const [key, value] of fd.entries()) {
      if (!key.startsWith("price_")) continue;
      const programmeId = z.guid().parse(key.slice(6));
      const raw = String(value).trim().replace(/^RM\s*/i, "");
      if (raw === "") {
        drop.push(programmeId);
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100000) return { ok: false, message: "Enter prices as numbers, for example 250. Leave blank to use the normal price." };
      keep.push({ coach_id: coachId, programme_id: programmeId, price_myr: Math.round(n * 100) / 100 });
    }
    if (drop.length) {
      const { error } = await supabase.from("coach_prices").delete().eq("coach_id", coachId).in("programme_id", drop);
      if (error) return failed(error, fd);
    }
    if (keep.length) {
      const { error } = await supabase.from("coach_prices").upsert(keep, { onConflict: "coach_id,programme_id" });
      if (error) return failed(error, fd);
    }
    refresh();
    return { ok: true, message: "Prices saved. New bookings use them; lessons already booked keep their price." };
  } catch (e) {
    return failed(e, fd);
  }
}

/** Takes a coach out of the academy: hidden from booking and lists, history kept. */
export async function removeCoachAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { count } = await supabase
      .from("bookings")
      .select("*", { count: "exact", head: true })
      .eq("coach_id", id)
      .in("status", ["requested", "confirmed"])
      .gte("starts_at", new Date().toISOString());
    if ((count ?? 0) > 0) return { ok: false, error: `This coach still has ${count} upcoming lesson${count === 1 ? "" : "s"}. Move or cancel them first.` };
    const { error } = await supabase.from("coaches").update({ is_active: false, auto_booking_enabled: false }).eq("id", id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Coach removed. They no longer appear for booking. Past lessons and records are kept." };
  } catch (e) {
    return failed(e);
  }
}
