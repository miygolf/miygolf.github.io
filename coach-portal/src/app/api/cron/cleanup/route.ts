import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_PER_RUN = 500;
const GRACE_HOURS = 24;

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false; // an unset or weak secret disables the job rather than leaving it open
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Daily housekeeping (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`).
 * Deletes private files that were uploaded but never attached to a lesson, drill or profile
 * (abandoned or rejected uploads) once they are more than a day old.
 */
export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ ok: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });

  const { data, error } = await admin.rpc("orphan_storage_objects", { p_older_than_hours: GRACE_HOURS, p_limit: MAX_PER_RUN });
  if (error) { console.error("[cron] orphan lookup failed", { code: error.code }); return NextResponse.json({ ok: false }, { status: 500 }); }

  const byBucket = new Map<string, string[]>();
  for (const row of (data ?? []) as { bucket_id: string; name: string }[]) byBucket.set(row.bucket_id, [...(byBucket.get(row.bucket_id) ?? []), row.name]);
  let removed = 0, failed = 0;
  for (const [bucket, names] of byBucket) {
    for (let i = 0; i < names.length; i += 100) {
      const chunk = names.slice(i, i + 100);
      const r = await admin.storage.from(bucket).remove(chunk);
      if (r.error) { failed += chunk.length; console.error("[cron] remove failed", { bucket }); } else removed += chunk.length;
    }
  }
  return NextResponse.json({ ok: failed === 0, removed, failed }, { headers: { "Cache-Control": "no-store" } });
}
