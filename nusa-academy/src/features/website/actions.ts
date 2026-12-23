"use server";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { SITE_TAG } from "@/features/site/tag";
import { can, requireAccess, requirePermission } from "@/lib/auth/access";
import { friendlyError } from "@/lib/errors";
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
