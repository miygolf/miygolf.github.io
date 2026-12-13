"use server";
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/auth/access";
import { SITE_URL } from "@/lib/env";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export type FeedState = { ok: boolean; url?: string; error?: string } | null;

/** Makes (or replaces) the coach's private calendar link. The link is shown once. */
export async function createCalendarFeedAction(_prev: FeedState, _formData: FormData): Promise<FeedState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can link a calendar." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_calendar_feed");
  if (error || typeof data !== "string") return { ok: false, error: friendlyError(error) };
  revalidatePath("/account");
  return { ok: true, url: `${SITE_URL}/api/calendar/feed/${data}.ics` };
}

/** Turns the link off: calendars that use it stop getting lessons. */
export async function deleteCalendarFeedAction(_formData: FormData): Promise<void> {
  await requireAccess();
  const supabase = await createClient();
  await supabase.rpc("delete_calendar_feed");
  revalidatePath("/account");
}
