import "server-only";
import { DEFAULT_ACADEMY_NAME } from "@/lib/academy";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { NotSetUp, sendEmail, sendWhatsApp } from "./channels";
import { sendPush } from "./push";
import { processStudentInvites } from "./student-invites";
import { processCalendarInvites } from "./calendar-invites";

type Claimed = {
  id: string;
  channel: "email" | "whatsapp" | "push";
  attempts: number;
  recipient_id: string;
  recipient_name: string | null;
  email: string | null;
  phone: string | null;
  title: string;
  body: string | null;
  link: string | null;
};

export type OutboxRun = { claimed: number; sent: number; failed: number; skipped: number };

// Never store a secret in last_error: keep the first line, cut long text.
const reason = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).split("\n")[0]!.replace(/(pass(word)?|token)=\S+/gi, "$1=…").slice(0, 300);

/**
 * Sends what is due in the delivery queue. Uses the service role (server
 * only); without SUPABASE_SECRET_KEY it does nothing and returns null.
 */
export async function processOutbox(limit = 25): Promise<OutboxRun | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const run: OutboxRun = { claimed: 0, sent: 0, failed: 0, skipped: 0 };

  const { data: setting } = await admin.from("system_settings").select("value").eq("key", "academy.name").maybeSingle();
  const academy = typeof setting?.value === "string" ? setting.value : DEFAULT_ACADEMY_NAME;

  for (let round = 0; round < 4; round++) {
    const { data, error } = await admin.rpc("claim_outbox", { p_limit: limit });
    if (error) throw new Error(`Could not read the delivery queue: ${error.message}`);
    const rows = (data ?? []) as Claimed[];
    run.claimed += rows.length;
    for (const row of rows) {
      const msg = { title: row.title, body: row.body, link: row.link, recipientName: row.recipient_name, academy };
      let result: "sent" | "failed" | "skipped" = "sent";
      let err: string | null = null;
      try {
        if (row.channel === "email" && row.email) await sendEmail(row.email, msg);
        else if (row.channel === "whatsapp" && row.phone) await sendWhatsApp(row.phone, msg);
        else if (row.channel === "push") await sendPush(admin, row.recipient_id, { ...msg, tag: row.id });
        else throw new NotSetUp("No address for this channel");
      } catch (e) {
        result = e instanceof NotSetUp ? "skipped" : "failed";
        err = reason(e);
      }
      await admin.rpc("finish_outbox", { p_id: row.id, p_result: result, p_error: err });
      run[result]++;
    }
    if (rows.length < limit) break;
  }
  return run;
}

export type CleanupRun = { claimed: number; removed: number; failed: number };

/**
 * Removes files queued for deletion (deleted swing videos, anonymised
 * students). Files can only be removed through the Storage API.
 */
export async function processStorageDeletions(limit = 100): Promise<CleanupRun | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const run: CleanupRun = { claimed: 0, removed: 0, failed: 0 };
  const { data, error } = await admin.rpc("claim_storage_deletions", { p_limit: limit });
  if (error) throw new Error(`Could not read the file clean-up queue: ${error.message}`);
  const rows = (data ?? []) as { id: string; bucket: string; path: string }[];
  run.claimed = rows.length;
  const byBucket = new Map<string, typeof rows>();
  for (const r of rows) byBucket.set(r.bucket, [...(byBucket.get(r.bucket) ?? []), r]);
  for (const [bucket, list] of byBucket) {
    const { error: e } = await admin.storage.from(bucket).remove(list.map((r) => r.path));
    for (const r of list) {
      await admin.rpc("finish_storage_deletion", { p_id: r.id, p_ok: !e, p_error: e ? reason(e) : null });
      run[e ? "failed" : "removed"]++;
    }
  }
  return run;
}

/** After the response is sent, deliver anything a change just queued. */
export function kickOutbox(opts: { files?: boolean } = {}) {
  if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  after(async () => {
    // Each queue on its own, so a problem in one never holds up the others.
    for (const [name, job] of [
      ["outbox", () => processOutbox()],
      ["calendar invites", () => processCalendarInvites()],
      ["lesson invites", () => processStudentInvites()],
      ...(opts.files ? ([["files", () => processStorageDeletions()]] as const) : []),
    ] as const) {
      try {
        await job();
      } catch (e) {
        console.error(`[${name}]`, reason(e));
      }
    }
  });
}
