import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccess } from "@/lib/auth/access";
import { SITE_URL } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

// "Add to calendar" for one confirmed lesson (.ics). Row Level Security means
// only the student, their guardians, the coach and staff can fetch it.
export const dynamic = "force-dynamic";

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
// RFC 5545 text: escape \ ; , and new lines; fold long lines at 74 octets.
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 74) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut)) > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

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

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NUSA Golf Academy//Lessons//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${b.id}@nusa-golf-academy`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(b.starts_at)}`,
    `DTEND:${stamp(b.ends_at)}`,
    `SUMMARY:${esc(`${prog} · ${st?.first_name ?? ""}`.trim())}`,
    `DESCRIPTION:${esc(`With ${coach}. Manage this lesson: ${SITE_URL}/`)}`,
    `LOCATION:${esc(where)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Golf lesson in 2 hours",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(fold);

  return new NextResponse(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="golf-lesson-${b.starts_at.slice(0, 10)}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
