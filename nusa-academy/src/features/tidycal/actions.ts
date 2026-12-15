"use server";
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/auth/access";
import { friendlyError } from "@/lib/errors";
import { refreshTidyCal, type TidyCalResult } from "@/lib/tidycal/sync";
import { createClient } from "@/lib/supabase/server";

export type TidyCalState = { ok: boolean; message?: string; error?: string } | null;

/** What a read did, in words. */
function summary(r: TidyCalResult): string {
  const s = r.summary;
  if (!s) return "TidyCal is connected.";
  const parts = [
    s.booked && `${s.booked} new ${s.booked === 1 ? "lesson" : "lessons"} booked from TidyCal`,
    s.cancelled && `${s.cancelled} cancelled`,
    s.moved && `${s.moved} moved`,
    s.used && `${s.used} finished ${s.used === 1 ? "lesson" : "lessons"} taken off ${s.used === 1 ? "a pack" : "packs"}`,
  ].filter(Boolean);
  const text = parts.length ? `${parts.join(", ")}.` : "Nothing new on TidyCal.";
  return s.needs_you ? `${text} ${s.needs_you} ${s.needs_you === 1 ? "booking needs" : "bookings need"} you: see the list below.` : text;
}

/** Saves the coach's TidyCal API key and reads TidyCal straight away. A key that does not work is not kept. */
export async function saveTidyCalAction(_prev: TidyCalState, formData: FormData): Promise<TidyCalState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can connect TidyCal." };
  const key = String(formData.get("api_key") ?? "").trim();
  if (!key) return { ok: false, error: "Paste your TidyCal API key first." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_tidycal_link", { p_api_key: key });
  if (error) return { ok: false, error: friendlyError(error) };
  const [result] = await refreshTidyCal([access.coach_id], { maxAgeMinutes: 0, timeoutMs: 15000 });
  if (!result?.ok) {
    await supabase.rpc("delete_tidycal_link");
    revalidatePath("/account");
    return { ok: false, error: `Could not read TidyCal with that key: ${result?.error ?? "the server could not reach TidyCal."} Nothing was saved.` };
  }
  revalidatePath("/account");
  return { ok: true, message: "Connected. Check the ticked booking pages below, then save." };
}

/** Which TidyCal pages are pack lessons, and where they are booked here. Reads TidyCal again. */
export async function saveTidyCalOptionsAction(_prev: TidyCalState, formData: FormData): Promise<TidyCalState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can connect TidyCal." };
  const ids = formData
    .getAll("booking_type_ids")
    .map((v) => String(v))
    .filter((v) => /^[0-9]{1,18}$/.test(v));
  const location = String(formData.get("location_id") ?? "") || null;
  const programme = String(formData.get("programme_id") ?? "") || null;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_tidycal_options", {
    p_booking_type_ids: ids,
    p_location_id: location,
    p_programme_id: programme,
    p_auto_complete: formData.get("auto_complete") === "1",
  });
  if (error) return { ok: false, error: friendlyError(error) };
  const [result] = await refreshTidyCal([access.coach_id], { maxAgeMinutes: 0, timeoutMs: 15000 });
  revalidatePath("/account");
  if (!result) return { ok: true, message: "Saved." };
  return result.ok ? { ok: true, message: `Saved. ${summary(result)}` } : { ok: false, error: `Saved, but TidyCal could not be read: ${result.error}` };
}

/** Reads TidyCal again now. */
export async function checkTidyCalAction(_prev: TidyCalState, _formData: FormData): Promise<TidyCalState> {
  const access = await requireAccess();
  if (!access.coach_id) return { ok: false, error: "Only a coach can connect TidyCal." };
  const [result] = await refreshTidyCal([access.coach_id], { maxAgeMinutes: 0, timeoutMs: 15000 });
  revalidatePath("/account");
  if (!result) return { ok: false, error: "TidyCal is not connected." };
  return result.ok ? { ok: true, message: summary(result) } : { ok: false, error: result.error };
}

/** Disconnects TidyCal. Lessons already brought in stay as they are. */
export async function removeTidyCalAction(_formData: FormData): Promise<void> {
  await requireAccess();
  const supabase = await createClient();
  await supabase.rpc("delete_tidycal_link");
  revalidatePath("/account");
}
