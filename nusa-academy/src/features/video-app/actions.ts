"use server";
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/auth/access";
import { failed, invalid, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { readCoachVideoApp } from "./schema";

/** A coach saves (or clears) their own video app profile link. */
export async function saveMyVideoAppAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const access = await requireAccess();
    if (!access.coach_id) return { ok: false, error: "Only coaches have a video app profile here." };
    const parsed = readCoachVideoApp(fd);
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { error } = await supabase.from("coaches").update(parsed.data).eq("id", access.coach_id);
    if (error) return failed(error, fd);
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: parsed.data.video_app_url ? "Saved. Your students now see a tab to your profile." : "Removed. Your students see the academy's link, if there is one.",
    };
  } catch (e) {
    return failed(e, fd);
  }
}
