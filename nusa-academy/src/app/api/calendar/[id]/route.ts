import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccess } from "@/lib/auth/access";
import { SITE_URL } from "@/lib/env";
import { icsCalendar, icsStamp, icsText } from "@/lib/ics";
import { createClient } from "@/lib/supabase/server";
import { BRAND } from "@/lib/brand";

// "Add to calendar" for one confirmed lesson (.ics). Row Level Security means
// only the student, their guardians, the coach and staff can fetch it.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await getAccess();
  if (!access) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const id = z.guid().safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const { data: b } = await supabase
    .from("bookings")
    .select("id, starts_at, ends_at, status, students(first_name, last_name), coaches(display_name), programmes(name), locations(name, address_line1, city)")
    .eq("id", id.data)
    .maybeSingle();
  if (!b || b.status !== "confirmed") return NextResponse.json({ error: "Not found" }, { status: 404 });

  const one = <T,>(v: unknown) => v as T | null;
  const st = one<{ first_name: string; last_name: string }>(b.students);
  const coach = one<{ display_name: string }>(b.coaches)?.display_name ?? "your coach";
  const prog = one<{ name: string }>(b.programmes)?.name ?? "Golf lesson";
  const loc = one<{ name: string; address_line1: string | null; city: string | null }>(b.locations);
  const where = [loc?.name, loc?.address_line1, loc?.city].filter(Boolean).join(", ");

  const body = icsCalendar(
    [],
    [
      [
        `UID:${b.id}@${BRAND.uidDomain}`,
        `DTSTAMP:${icsStamp(new Date().toISOString())}`,
        `DTSTART:${icsStamp(b.starts_at)}`,
        `DTEND:${icsStamp(b.ends_at)}`,
        `SUMMARY:${icsText(`${prog} · ${st?.first_name ?? ""}`.trim())}`,
        `DESCRIPTION:${icsText(`With ${coach}. Manage this lesson: ${SITE_URL}/`)}`,
        `LOCATION:${icsText(where)}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT2H",
        "ACTION:DISPLAY",
        "DESCRIPTION:Golf lesson in 2 hours",
        "END:VALARM",
      ],
    ],
  );

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="golf-lesson-${b.starts_at.slice(0, 10)}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
