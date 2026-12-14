"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/access";
import { echo, friendlyError, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

/** Publishes the edited terms as a new version (earlier versions are kept). */
export async function publishTermsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("settings.manage");
    const body = typeof fd.get("body") === "string" ? (fd.get("body") as string) : "";
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("publish_terms", { p_body: body });
    if (error) return { ok: false, error: friendlyError(error), values: echo(fd) };
    revalidatePath("/", "layout");
    return { ok: true, message: `Version ${data} published. New bookings and purchases now ask for it.` };
  } catch (e) {
    return { ok: false, error: friendlyError(e), values: echo(fd) };
  }
}
