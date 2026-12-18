"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/schemas";
import { requireSignedIn } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

const refresh = () => revalidatePath("/", "layout");

/** Marks one of the caller's own notifications as read (row-level security limits it to theirs). */
export async function markRead(input: { id: string }): Promise<ActionResult> {
  await requireSignedIn();
  const p = z.object({ id: z.uuid() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Something went wrong. Please try again." };
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", p.data.id).is("read_at", null);
  if (error) { console.error("[notifications] mark-read failed", { code: error.code }); return { ok: false, error: "Something went wrong. Please try again." }; }
  refresh();
  return { ok: true };
}

export async function markAllRead(): Promise<ActionResult> {
  await requireSignedIn();
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (error) { console.error("[notifications] mark-all failed", { code: error.code }); return { ok: false, error: "Something went wrong. Please try again." }; }
  refresh();
  return { ok: true, message: "All caught up." };
}
