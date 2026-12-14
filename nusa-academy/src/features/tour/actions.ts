"use server";
import { requireAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { isTourKey } from "./steps";

/** Records that the signed-in person finished or skipped a guided tour, so it is not shown again. */
export async function markTourSeenAction(tour: string): Promise<{ ok: boolean }> {
  if (!isTourKey(tour)) return { ok: false };
  await requireAccess();
  const supabase = await createClient();
  const { error } = await supabase.from("guided_tours_seen").insert({ tour });
  return { ok: !error || error.code === "23505" };
}
