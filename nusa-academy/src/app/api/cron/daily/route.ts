import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { refreshBusyTimes } from "@/lib/calendar/busy-sync";
import { processCalendarInvites } from "@/lib/notify/calendar-invites";
import { processStudentInvites } from "@/lib/notify/student-invites";
import { processOutbox, processStorageDeletions } from "@/lib/notify/outbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { refreshTidyCal } from "@/lib/tidycal/sync";

// Vercel Cron calls this once a day (see vercel.json) with
// "Authorization: Bearer <CRON_SECRET>". Nobody else can run it.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorised(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "SUPABASE_SECRET_KEY is not set on the server" }, { status: 500 });
  }
  const { data: jobs, error } = await admin.rpc("run_daily_jobs");
  if (error) {
    return NextResponse.json({ error: `Daily jobs failed: ${error.message}` }, { status: 500 });
  }
  try {
    const delivery = await processOutbox(50);
    const files = await processStorageDeletions(200);
    const invites = await processCalendarInvites(50);
    const lessonInvites = await processStudentInvites(50);
    const busy = await refreshBusyTimes(null, { maxAgeMinutes: 30, timeoutMs: 15000, limit: 200 });
    const tidycal = await refreshTidyCal(null, { maxAgeMinutes: 30, timeoutMs: 20000, limit: 100 });
    return NextResponse.json({
      ok: true, jobs, delivery, files, invites, lessonInvites,
      busyCalendars: { read: busy.length, failed: busy.filter((b) => !b.ok).length },
      tidycal: { read: tidycal.length, failed: tidycal.filter((t) => !t.ok).length },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, jobs, error: e instanceof Error ? e.message : "Delivery failed" }, { status: 500 });
  }
}
