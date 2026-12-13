"use server";
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/auth/access";
import { SITE_URL } from "@/lib/env";
import { friendlyError } from "@/lib/errors";
import { refreshBusyTimes } from "@/lib/calendar/busy-sync";
import { kickOutbox } from "@/lib/notify/outbox";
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

export type InviteState = { ok: boolean; message?: string; error?: string } | null;

/** Turns calendar invitations by email on or off for the signed-in coach. */
export async function setCalendarInvitesAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can get calendar invitations." };
  const on = formData.get("on") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_calendar_invites", { p_on: on });
  if (error) return { ok: false, error: friendlyError(error) };
  kickOutbox();
  revalidatePath("/account");
  return {
    ok: true,
    message: on
      ? "On. Your lessons in the next 30 days are on their way to your email now."
      : "Off. No more invitations will be sent.",
  };
}

export type BusyState = { ok: boolean; message?: string; error?: string } | null;

const busyMessage = (count: number) =>
  count === 0
    ? "Connected. Your calendar has no busy times in the coming weeks right now; anything you add will be blocked here."
    : `Connected. ${count} busy ${count === 1 ? "time" : "times"} in the coming weeks will not be offered for booking.`;

/**
 * Saves the coach's private iCal address and reads it straight away. If it
 * cannot be read, nothing is kept, so a wrong address never sits there unseen.
 */
export async function saveBusyCalendarAction(_prev: BusyState, formData: FormData): Promise<BusyState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can connect a calendar." };
  const url = String(formData.get("url") ?? "").trim();
  if (!url) return { ok: false, error: "Paste your calendar's secret iCal address first." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_busy_calendar", { p_url: url });
  if (error) return { ok: false, error: friendlyError(error) };
  const [result] = await refreshBusyTimes([access.coach_id], { maxAgeMinutes: 0, timeoutMs: 12000 });
  if (!result?.ok) {
    await supabase.rpc("delete_busy_calendar");
    revalidatePath("/account");
    return { ok: false, error: `Could not read that calendar: ${result?.error ?? "the server could not reach it."} Nothing was saved.` };
  }
  revalidatePath("/account");
  return { ok: true, message: busyMessage(result.count) };
}

/** Reads the calendar again now. */
export async function checkBusyCalendarAction(_prev: BusyState, _formData: FormData): Promise<BusyState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can connect a calendar." };
  const [result] = await refreshBusyTimes([access.coach_id], { maxAgeMinutes: 0, timeoutMs: 12000 });
  revalidatePath("/account");
  if (!result) return { ok: false, error: "No calendar is connected." };
  return result.ok ? { ok: true, message: busyMessage(result.count) } : { ok: false, error: result.error };
}

/** Disconnects the calendar: its busy times stop blocking bookings at once. */
export async function removeBusyCalendarAction(_formData: FormData): Promise<void> {
  await requireAccess();
  const supabase = await createClient();
  await supabase.rpc("delete_busy_calendar");
  revalidatePath("/account");
}
