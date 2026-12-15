import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/env";
import { icsCalendar, icsStamp, icsText } from "@/lib/ics";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";

// A coach's private calendar feed (Google Calendar → Add calendar → From URL).
// The secret in the link is the only key: Google's servers fetch it without a
// sign-in. The database keeps only its hash, and only the server (service
// role) may read a feed; it returns nothing for an unknown link or a coach who
// is no longer active.
export const dynamic = "force-dynamic";

type FeedRow = {
  session_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  coach_name: string;
  programme: string;
  location: string;
  address: string | null;
  capacity: number;
  students: string | null;
  golfers: number;
};

const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const token = (await ctx.params).token.replace(/\.ics$/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(token)) return notFound();
  const admin = createAdminClient();
  if (!admin) return new NextResponse("Not available", { status: 503 });

  const { data, error } = await admin.rpc("calendar_feed", { p_token: token });
  if (error) return new NextResponse("Try again later", { status: 503, headers: { "Retry-After": "600" } });
  const rows = (data ?? []) as FeedRow[];
  // An unknown link and a coach with no lessons look different on purpose:
  // check that the link exists before serving an empty calendar.
  if (rows.length === 0) {
    const { count } = await admin.from("coach_calendar_feeds").select("coach_id", { count: "exact", head: true }).eq("token_hash", await sha256(token));
    if (!count) return notFound();
  }

  const now = icsStamp(new Date().toISOString());
  const events = rows.map((r) => {
    const who = r.capacity > 1 ? `${r.golfers} golfer${r.golfers === 1 ? "" : "s"}` : (r.students ?? "Student");
    const details = [
      r.capacity > 1 && r.students ? `Golfers: ${r.students}` : null,
      `Open in ${BRAND.short}: ${SITE_URL}/coach/bookings`,
    ].filter(Boolean).join("\n");
    return [
      `UID:${r.session_id}@${BRAND.uidDomain}`,
      `DTSTAMP:${now}`,
      `DTSTART:${icsStamp(r.starts_at)}`,
      `DTEND:${icsStamp(r.ends_at)}`,
      `SUMMARY:${icsText(`${r.programme} · ${who}`)}`,
      `LOCATION:${icsText([r.location, r.address].filter(Boolean).join(", "))}`,
      `DESCRIPTION:${icsText(details)}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
    ];
  });

  const body = icsCalendar(
    [
      `X-WR-CALNAME:${icsText(`${BRAND.short} lessons · ${rows[0]?.coach_name ?? "Coach"}`)}`,
      "X-WR-TIMEZONE:Asia/Kuala_Lumpur",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
    ],
    events,
  );
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${BRAND.fileSlug}-lessons.ics"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
