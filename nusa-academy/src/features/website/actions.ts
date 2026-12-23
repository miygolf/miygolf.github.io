"use server";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { SITE_TAG } from "@/features/site/tag";
import { can, requireAccess, requirePermission } from "@/lib/auth/access";
import { friendlyError, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: boolean; error?: string };

const refresh = () => {
  updateTag(SITE_TAG);
  revalidatePath("/", "layout");
};

/** Shows or hides one coach, programme, package or location on the public website. */
export async function setWebsiteVisibilityAction(kind: string, id: string, shown: boolean): Promise<Result> {
  try {
    await requirePermission("settings.manage");
    const q = z.object({ kind: z.enum(["coaches", "programmes", "packages", "locations"]), id: z.guid(), shown: z.boolean() }).safeParse({ kind, id, shown });
    if (!q.success) return { ok: false, error: "Invalid request." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_website_visibility", { p_kind: q.data.kind, p_id: q.data.id, p_shown: q.data.shown });
    if (error) return { ok: false, error: friendlyError(error) };
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/** Saves a coach's photo (already cropped and shrunk to a JPEG on the phone), or removes it when no file is sent. */
export async function setCoachPhotoAction(fd: FormData): Promise<Result> {
  try {
    const access = await requireAccess();
    if (!can(access, "coaches.manage") && !can(access, "settings.manage")) return { ok: false, error: "You do not have permission to do this." };
    const coachId = z.guid().parse(fd.get("coach_id")).toLowerCase();
    const file = fd.get("photo");
    const supabase = await createClient();
    let path: string | null = null;
    if (file !== null) {
      if (!(file instanceof File) || file.size === 0 || file.size > 900_000) return { ok: false, error: "That photo could not be used. Please choose another one." };
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { ok: false, error: "That photo could not be used. Please choose another one." };
      path = `${coachId}/${crypto.randomUUID()}.jpg`;
      const up = await supabase.storage.from("coach-photos").upload(path, bytes, { contentType: "image/jpeg" });
      if (up.error) return { ok: false, error: "The photo could not be saved. Please try again." };
    }
    const { data: old, error } = await supabase.rpc("set_coach_photo", { p_coach_id: coachId, p_path: path });
    if (error) {
      if (path) await supabase.storage.from("coach-photos").remove([path]);
      return { ok: false, error: friendlyError(error) };
    }
    if (typeof old === "string" && old !== path) await supabase.storage.from("coach-photos").remove([old]);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/** Saves the academy's own answers. A question left without an answer is dropped, so it does not show. */
export async function saveWebsiteAnswersAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("settings.manage");
    const qs = fd.getAll("q").map((v) => String(v).trim());
    const as = fd.getAll("a").map((v) => String(v).replace(/\r\n/g, "\n").trim());
    const rows = as.map((a, i) => ({ q: qs[i] ?? "", a })).filter((r) => r.a !== "").slice(0, 20);
    if (rows.some((r) => !r.q)) return { ok: false, error: "One answer has no question. Write the question above it." };
    if (rows.some((r) => r.q.length > 160 || r.a.length > 1000)) return { ok: false, error: "Keep each question under 160 letters and each answer under 1,000." };
    const supabase = await createClient();
    const { error } = await supabase.from("website_content").upsert({ key: "faq", value: rows, updated_at: new Date().toISOString() });
    if (error) return { ok: false, error: friendlyError(error) };
    refresh();
    return { ok: true, message: rows.length === 0 ? "Saved. No answers show on the website." : `Saved. ${rows.length} answer${rows.length === 1 ? "" : "s"} on the website.` };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/** Saves the picture at the top of the home page (already cut and shrunk on the phone), or goes back to the drawing when no file is sent. */
export async function setHomePhotoAction(fd: FormData): Promise<Result> {
  try {
    await requirePermission("settings.manage");
    const file = fd.get("photo");
    const supabase = await createClient();
    const { data: before } = await supabase.from("website_content").select("value").eq("key", "home_photo").maybeSingle();
    let path: string | null = null;
    if (file !== null) {
      const bytes = file instanceof File && file.size > 0 && file.size <= 900_000 ? new Uint8Array(await file.arrayBuffer()) : null;
      if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return { ok: false, error: "That photo could not be used. Please choose another one." };
      path = `home/${crypto.randomUUID()}.jpg`;
      const up = await supabase.storage.from("website").upload(path, bytes, { contentType: "image/jpeg" });
      if (up.error) return { ok: false, error: "The photo could not be saved. Please try again." };
    }
    const { error } = path
      ? await supabase.from("website_content").upsert({ key: "home_photo", value: path, updated_at: new Date().toISOString() })
      : await supabase.from("website_content").delete().eq("key", "home_photo");
    if (error) {
      if (path) await supabase.storage.from("website").remove([path]);
      return { ok: false, error: friendlyError(error) };
    }
    if (typeof before?.value === "string" && before.value !== path) await supabase.storage.from("website").remove([before.value]);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
