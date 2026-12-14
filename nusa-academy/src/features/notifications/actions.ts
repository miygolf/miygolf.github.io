"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { can, requireAccess } from "@/lib/auth/access";
import { echo, failed, invalid, type ActionState } from "@/lib/errors";
import { checked, safePath, text } from "@/lib/forms";
import { emailConfigured, NotSetUp, sendEmail } from "@/lib/notify/channels";
import { kickOutbox, processOutbox } from "@/lib/notify/outbox";
import { sendPush } from "@/lib/notify/push";
import { academyName } from "@/lib/academy";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AUDIENCE_KEYS } from "./constants";

const refresh = () => revalidatePath("/", "layout");
const id = z.guid();

// ---------------------------------------------------------------------------
// Own notifications (RLS: only the recipient sees, marks or deletes them)
// ---------------------------------------------------------------------------
export async function openNotification(formData: FormData): Promise<void> {
  const access = await requireAccess();
  const nid = id.safeParse(formData.get("id"));
  if (!nid.success) redirect("/notifications");
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", nid.data)
    .eq("recipient_id", access.user_id)
    .select("link")
    .maybeSingle();
  refresh();
  redirect(safePath(data?.link ?? null, "/notifications"));
}

export async function markReadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const access = await requireAccess();
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("recipient_id", access.user_id).is("read_at", null);
  const nid = text(formData, "id");
  if (nid) {
    const parsed = id.safeParse(nid);
    if (!parsed.success) return { ok: false, error: "Unknown notification." };
    q = q.eq("id", parsed.data);
  }
  const { error } = await q;
  if (error) return failed(error);
  refresh();
  return { ok: true, message: nid ? "Marked as read." : "All caught up." };
}

export async function deleteNotificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const access = await requireAccess();
  const parsed = id.safeParse(formData.get("id"));
  if (!parsed.success) return { ok: false, error: "Unknown notification." };
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").delete().eq("id", parsed.data).eq("recipient_id", access.user_id);
  if (error) return failed(error);
  refresh();
  return { ok: true, message: "Removed." };
}

export async function savePreferencesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const access = await requireAccess();
  const supabase = await createClient();
  const notify_whatsapp = checked(formData, "notify_whatsapp");
  if (notify_whatsapp) {
    const { data: me } = await supabase.from("profiles").select("phone").eq("id", access.user_id).single();
    if (!me?.phone) return { ok: false, error: "Add your mobile number in Profile first, then turn WhatsApp on.", values: echo(formData) };
  }
  const { error } = await supabase
    .from("profiles")
    .update({ notify_email: checked(formData, "notify_email"), notify_whatsapp })
    .eq("id", access.user_id);
  if (error) return failed(error, formData);
  refresh();
  return { ok: true, message: "Notification choices saved." };
}

// ---------------------------------------------------------------------------
// Staff: announcements and delivery (notifications.send)
// ---------------------------------------------------------------------------
async function staff() {
  const access = await requireAccess();
  if (!can(access, "notifications.send")) throw new Error("You do not have permission to do this.");
  return access;
}

const announcementSchema = z.object({
  title: z.string().trim().min(2, "Give it a title (at least 2 letters).").max(160, "Keep the title under 160 characters."),
  body: z.string().trim().min(1, "Write the message.").max(1000, "Keep the message under 1,000 characters."),
  audience: z.enum(AUDIENCE_KEYS, "Choose who should get this announcement."),
  link: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === "" || (/^\/[A-Za-z0-9/_?=&.%-]*$/.test(v) && !v.startsWith("//")), "The link must be a page in this app, starting with /."),
  location_id: z.union([z.literal(""), z.guid()]),
});

export async function sendAnnouncementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await staff();
  const parsed = announcementSchema.safeParse({
    title: formData.get("title") ?? "",
    body: formData.get("body") ?? "",
    audience: formData.get("audience") ?? "",
    link: formData.get("link") ?? "",
    location_id: formData.get("location_id") ?? "",
  });
  if (!parsed.success) return invalid(parsed.error.issues, formData);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_announcement", {
    p_title: d.title,
    p_body: d.body,
    p_audience: d.audience,
    p_link: d.link || null,
    p_location_id: d.location_id || null,
    p_send_external: checked(formData, "send_external"),
  });
  if (error) return failed(error, formData);
  refresh();
  kickOutbox();
  const n = Number(data ?? 0);
  return { ok: true, message: n === 0 ? "Sent, but nobody matched that audience." : `Sent to ${n} ${n === 1 ? "person" : "people"}.` };
}

export async function retryDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await staff();
  const parsed = id.safeParse(formData.get("id"));
  if (!parsed.success) return { ok: false, error: "Unknown message." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("retry_outbox", { p_id: parsed.data });
  if (error) return failed(error);
  refresh();
  kickOutbox();
  return { ok: true, message: "Queued again." };
}

export async function processNowAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  await staff();
  try {
    const run = await processOutbox();
    if (!run) return { ok: false, error: "SUPABASE_SECRET_KEY is not set on the server, so messages cannot be sent yet." };
    refresh();
    return {
      ok: true,
      message: run.claimed === 0 ? "Nothing was waiting." : `Sent ${run.sent}, failed ${run.failed}, skipped ${run.skipped}.`,
    };
  } catch (e) {
    return failed(e);
  }
}

export async function runDailyJobsAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  await staff();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_run_daily_jobs");
  if (error) return failed(error);
  refresh();
  kickOutbox();
  const r = (data ?? {}) as Record<string, number>;
  return {
    ok: true,
    message: `Done: ${r.lesson_reminders ?? 0} lesson reminders, ${r.expiry_warnings ?? 0} expiry warnings, ${r.expired_packages ?? 0} packages expired.`,
  };
}

export async function testEmailAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const access = await staff();
  if (!emailConfigured()) return { ok: false, error: "Email is not set up on the server yet (SMTP_HOST, SMTP_USER, SMTP_PASS)." };
  if (!access.email) return { ok: false, error: "Your account has no email address." };
  try {
    await sendEmail(access.email, {
      title: "Test email from the academy app",
      body: "If you can read this, email notifications are working.",
      link: "/notifications",
      recipientName: access.full_name,
      academy: await academyName(),
    });
    return { ok: true, message: `Test email sent to ${access.email}.` };
  } catch (e) {
    return { ok: false, error: e instanceof NotSetUp ? e.message : `Sending failed: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}` };
  }
}

/** Sends a test notification to the caller's own phones (Account page). */
export async function testPushAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const access = await requireAccess();
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "The server key SUPABASE_SECRET_KEY is not set on the server." };
  try {
    await sendPush(admin, access.user_id, {
      title: "Test notification",
      body: "Notifications are working on this device.",
      link: "/account",
      recipientName: access.full_name,
      academy: await academyName(),
      tag: "test",
    });
    return { ok: true, message: "Sent. It should appear in a few seconds." };
  } catch (e) {
    return { ok: false, error: e instanceof NotSetUp ? e.message : `Sending failed: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}` };
  }
}
