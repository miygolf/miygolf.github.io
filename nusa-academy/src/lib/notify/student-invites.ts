import "server-only";
import { DEFAULT_ACADEMY_NAME } from "@/lib/academy";
import { createHash } from "node:crypto";
import { SITE_URL } from "@/lib/env";
import { icsCalendar, icsStamp, icsText } from "@/lib/ics";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, mailbox, senderAddress, sendCalendarEmail } from "./channels";
import { BRAND } from "@/lib/brand";

/**
 * Lesson invitations for students and parents. The database queues every
 * booking that changed; this emails each person who should have the lesson in
 * their calendar an invitation (REQUEST), and a cancellation (CANCEL) to anyone
 * whose calendar has it but should no longer (cancelled, moved, turned off).
 * Gmail adds, moves or removes the event in Google Calendar by itself.
 */

type Recipient = { profile_id: string; email: string; name: string | null; role: "student" | "parent"; off: boolean };
type Sent = { profile_id: string; email: string; sequence: number; state: "active" | "cancelled"; fingerprint: string | null };
type Claimed = {
  booking_id: string;
  changes: number;
  attempts: number;
  active: boolean;
  starts_at: string;
  ends_at: string;
  programme: string;
  location: string;
  address: string | null;
  timezone: string;
  coach_name: string;
  student_name: string;
  recipients: Recipient[];
  sent: Sent[];
};
type Record_ = { profile_id: string; email: string; sequence: number; state: "active" | "cancelled"; fingerprint: string | null };

export type StudentInviteRun = { claimed: number; sent: number; failed: number };

const uid = (bookingId: string) => `${bookingId}.lesson@${BRAND.uidDomain}`;

function describe(r: Claimed, role: Recipient["role"]) {
  const summary = role === "parent" ? `${r.student_name}'s golf lesson · ${r.programme}` : `Golf lesson · ${r.programme}`;
  const where = [r.location, r.address].filter(Boolean).join(", ");
  const link = role === "parent" ? "/parent/bookings" : "/student/bookings";
  const details = [`Coach: ${r.coach_name}`, `Change or cancel: ${SITE_URL}${link}`].join("\n");
  const fingerprint = createHash("sha256").update(JSON.stringify([r.starts_at, r.ends_at, summary, where, details])).digest("hex").slice(0, 32);
  return { summary, where, details, link, fingerprint };
}

function when(r: Claimed) {
  const tz = r.timezone || "Asia/Kuala_Lumpur";
  const day = new Intl.DateTimeFormat("en-MY", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(r.starts_at));
  const t = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return `${day}, ${t(r.starts_at)}–${t(r.ends_at)}`;
}

function invite(r: Claimed, role: Recipient["role"], method: "REQUEST" | "CANCEL", sequence: number, attendee: string, name: string, academy: string) {
  const d = describe(r, role);
  return icsCalendar(
    [],
    [
      [
        `UID:${uid(r.booking_id)}`,
        `SEQUENCE:${sequence}`,
        `DTSTAMP:${icsStamp(new Date().toISOString())}`,
        `DTSTART:${icsStamp(r.starts_at)}`,
        `DTEND:${icsStamp(r.ends_at)}`,
        `SUMMARY:${icsText(d.summary)}`,
        `LOCATION:${icsText(d.where)}`,
        `DESCRIPTION:${icsText(d.details)}`,
        `ORGANIZER;CN=${icsText(academy)}:mailto:${senderAddress()}`,
        `ATTENDEE;CN=${icsText(name)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${attendee}`,
        `STATUS:${method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
        "TRANSP:OPAQUE",
        ...(method === "REQUEST"
          ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(d.summary)}`, "TRIGGER:-PT2H", "END:VALARM"]
          : []),
      ],
    ],
    method,
  );
}

/** One record per person: the last thing sent to them. */
const latest = (records: Record_[]) => [...new Map(records.map((x) => [x.profile_id, x])).values()];

export async function processStudentInvites(limit = 25): Promise<StudentInviteRun | null> {
  const admin = createAdminClient();
  if (!admin || !emailConfigured()) return null;
  const run: StudentInviteRun = { claimed: 0, sent: 0, failed: 0 };
  const { data: setting } = await admin.from("system_settings").select("value").eq("key", "academy.name").maybeSingle();
  const academy = typeof setting?.value === "string" ? setting.value : DEFAULT_ACADEMY_NAME;
  const self = mailbox(senderAddress());

  for (let round = 0; round < 4; round++) {
    const { data, error } = await admin.rpc("claim_student_invites", { p_limit: limit });
    if (error) throw new Error(`Could not read the lesson invitation queue: ${error.message}`);
    const rows = (data ?? []) as Claimed[];
    run.claimed += rows.length;

    for (const r of rows) {
      const records: Record_[] = [];
      // Never to the academy's own mailbox: Google ignores invitations from yourself.
      const targets = r.active ? r.recipients.filter((p) => !p.off && p.email && mailbox(p.email) !== self) : [];
      const sentBy = new Map(r.sent.map((s) => [s.profile_id, s]));
      try {
        // Calendars that have it but should not any more (or under another address): remove it.
        for (const s of r.sent) {
          if (s.state !== "active") continue;
          // Turned invitations off: send them nothing at all.
          if (r.recipients.some((p) => p.profile_id === s.profile_id && p.off)) continue;
          const t = targets.find((p) => p.profile_id === s.profile_id);
          if (t && t.email === s.email) continue;
          const role = r.recipients.find((p) => p.profile_id === s.profile_id)?.role ?? "student";
          const sequence = s.sequence + 1;
          const d = describe(r, role);
          await sendCalendarEmail(s.email, {
            method: "CANCEL",
            subject: `Cancelled: ${d.summary} — ${when(r)}`,
            title: `Lesson cancelled: ${d.summary}`,
            body: `${when(r)} at ${r.location}. It has been removed from your calendar.`,
            link: d.link,
            recipientName: r.recipients.find((p) => p.profile_id === s.profile_id)?.name ?? null,
            academy,
            ics: invite(r, role, "CANCEL", sequence, s.email, "", academy),
          });
          run.sent++;
          records.push({ profile_id: s.profile_id, email: s.email, sequence, state: "cancelled", fingerprint: null });
          sentBy.set(s.profile_id, { ...s, sequence, state: "cancelled" });
        }
        // New or changed: (re)send the invitation.
        for (const t of targets) {
          const d = describe(r, t.role);
          const prev = sentBy.get(t.profile_id);
          if (prev?.state === "active" && prev.email === t.email && prev.fingerprint === d.fingerprint) continue;
          const isNew = !(prev?.state === "active" && prev.email === t.email);
          const sequence = (prev?.sequence ?? -1) + 1;
          await sendCalendarEmail(t.email, {
            method: "REQUEST",
            subject: `${isNew ? "Booked" : "Updated"}: ${d.summary} — ${when(r)}`,
            title: `${isNew ? "Lesson booked" : "Lesson updated"}: ${d.summary}`,
            body: `${when(r)} at ${r.location} with ${r.coach_name}. This adds it to your calendar.`,
            link: d.link,
            recipientName: t.name,
            academy,
            ics: invite(r, t.role, "REQUEST", sequence, t.email, t.name ?? "", academy),
          });
          run.sent++;
          records.push({ profile_id: t.profile_id, email: t.email, sequence, state: "active", fingerprint: d.fingerprint });
        }
        await admin.rpc("finish_student_invite", { p_booking_id: r.booking_id, p_changes: r.changes, p_records: latest(records) });
      } catch (e) {
        run.failed++;
        const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
        // Whatever went out before the failure is remembered (the queue entry stays).
        if (records.length) await admin.rpc("finish_student_invite", { p_booking_id: r.booking_id, p_changes: -1, p_records: latest(records) });
        await admin.rpc("fail_student_invite", { p_booking_id: r.booking_id, p_error: msg });
      }
    }
    if (rows.length < limit) break;
  }
  return run;
}
