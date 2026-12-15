import "server-only";
import { DEFAULT_ACADEMY_NAME } from "@/lib/academy";
import { createHash } from "node:crypto";
import { SITE_URL } from "@/lib/env";
import { icsCalendar, icsStamp, icsText } from "@/lib/ics";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, mailbox, senderAddress, sendCalendarEmail } from "./channels";
import { BRAND } from "@/lib/brand";

/**
 * Coach calendar invitations by email. The database queues every lesson that
 * changed for a coach who turned invitations on; this sends an invitation
 * (REQUEST) when the lesson is new or different, or a cancellation (CANCEL)
 * when it is gone or moved to another coach. Gmail then adds, moves or removes
 * the event in Google Calendar by itself, usually within a minute.
 */

type Claimed = {
  session_id: string;
  changes: number;
  attempts: number;
  coach_id: string;
  coach_name: string;
  email: string | null;
  invites_on: boolean;
  active: boolean;
  starts_at: string;
  ends_at: string;
  programme: string;
  location: string;
  address: string | null;
  timezone: string;
  capacity: number;
  students: string | null;
  golfers: number;
  sent_coach_id: string | null;
  sent_email: string | null;
  sent_sequence: number | null;
  sent_state: "active" | "cancelled" | null;
  sent_fingerprint: string | null;
};

export type InviteRun = { claimed: number; sent: number; failed: number };

const uid = (sessionId: string) => `${sessionId}.invite@${BRAND.uidDomain}`;

function describe(r: Claimed) {
  const who = r.capacity > 1 ? `${r.golfers} golfer${r.golfers === 1 ? "" : "s"}` : (r.students ?? "Student");
  const summary = `${r.programme} · ${who}`;
  const where = [r.location, r.address].filter(Boolean).join(", ");
  const details = [r.capacity > 1 && r.students ? `Golfers: ${r.students}` : null, `Open in ${BRAND.short}: ${SITE_URL}/coach/bookings`]
    .filter(Boolean)
    .join("\n");
  const fingerprint = createHash("sha256").update(JSON.stringify([r.starts_at, r.ends_at, summary, where, details])).digest("hex").slice(0, 32);
  return { summary, where, details, fingerprint };
}

function when(r: Claimed) {
  const tz = r.timezone || "Asia/Kuala_Lumpur";
  const day = new Intl.DateTimeFormat("en-MY", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(r.starts_at));
  const t = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return `${day}, ${t(r.starts_at)}–${t(r.ends_at)}`;
}

function invite(r: Claimed, method: "REQUEST" | "CANCEL", sequence: number, attendee: string, academy: string) {
  const d = describe(r);
  const organiser = senderAddress();
  return icsCalendar(
    [],
    [
      [
        `UID:${uid(r.session_id)}`,
        `SEQUENCE:${sequence}`,
        `DTSTAMP:${icsStamp(new Date().toISOString())}`,
        `DTSTART:${icsStamp(r.starts_at)}`,
        `DTEND:${icsStamp(r.ends_at)}`,
        `SUMMARY:${icsText(d.summary)}`,
        `LOCATION:${icsText(d.where)}`,
        `DESCRIPTION:${icsText(d.details)}`,
        `ORGANIZER;CN=${icsText(academy)}:mailto:${organiser}`,
        `ATTENDEE;CN=${icsText(r.coach_name)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${attendee}`,
        `STATUS:${method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
        "TRANSP:OPAQUE",
      ],
    ],
    method,
  );
}

export async function processCalendarInvites(limit = 25): Promise<InviteRun | null> {
  const admin = createAdminClient();
  if (!admin || !emailConfigured()) return null;
  const run: InviteRun = { claimed: 0, sent: 0, failed: 0 };
  const { data: setting } = await admin.from("system_settings").select("value").eq("key", "academy.name").maybeSingle();
  const academy = typeof setting?.value === "string" ? setting.value : DEFAULT_ACADEMY_NAME;

  for (let round = 0; round < 4; round++) {
    const { data, error } = await admin.rpc("claim_calendar_invites", { p_limit: limit });
    if (error) throw new Error(`Could not read the calendar invitation queue: ${error.message}`);
    const rows = (data ?? []) as Claimed[];
    run.claimed += rows.length;

    for (const r of rows) {
      const d = describe(r);
      // Never to the academy's own mailbox: Google ignores invitations from yourself.
      const target = r.invites_on && r.active && r.email && mailbox(r.email) !== mailbox(senderAddress()) ? r.email.toLowerCase() : null;
      const wasActive = r.sent_state === "active" && r.sent_email;
      let sequence = r.sent_sequence ?? -1;
      let record: { coach: string; email: string; state: "active" | "cancelled"; fingerprint: string | null; sequence: number } | null = null;
      try {
        // Gone, or now someone else's: remove it from the calendar that has it.
        if (wasActive && (!target || target !== r.sent_email || r.coach_id !== r.sent_coach_id)) {
          sequence++;
          await sendCalendarEmail(r.sent_email!, {
            method: "CANCEL",
            subject: `Cancelled: ${d.summary} — ${when(r)}`,
            title: `Lesson cancelled: ${d.summary}`,
            body: `${when(r)} at ${r.location}. It has been removed from your calendar.`,
            link: "/coach/bookings",
            recipientName: r.coach_name,
            academy,
            ics: invite(r, "CANCEL", sequence, r.sent_email!, academy),
          });
          run.sent++;
          record = { coach: r.sent_coach_id!, email: r.sent_email!, state: "cancelled", fingerprint: null, sequence };
        }
        // New or changed: (re)send the invitation.
        const unchanged = wasActive && target === r.sent_email && r.coach_id === r.sent_coach_id && d.fingerprint === r.sent_fingerprint;
        if (target && !unchanged) {
          sequence++;
          const isNew = !wasActive || target !== r.sent_email || r.coach_id !== r.sent_coach_id;
          await sendCalendarEmail(target, {
            method: "REQUEST",
            subject: `${isNew ? "Lesson" : "Updated"}: ${d.summary} — ${when(r)}`,
            title: `${isNew ? "New lesson" : "Lesson updated"}: ${d.summary}`,
            body: `${when(r)} at ${r.location}. This adds it to your calendar.`,
            link: "/coach/bookings",
            recipientName: r.coach_name,
            academy,
            ics: invite(r, "REQUEST", sequence, target, academy),
          });
          run.sent++;
          record = { coach: r.coach_id, email: target, state: "active", fingerprint: d.fingerprint, sequence };
        }
        await admin.rpc("finish_calendar_invite", {
          p_session_id: r.session_id,
          p_changes: r.changes,
          p_coach_id: record?.coach ?? null,
          p_email: record?.email ?? null,
          p_sequence: record?.sequence ?? null,
          p_state: record?.state ?? null,
          p_fingerprint: record?.fingerprint ?? null,
        });
      } catch (e) {
        run.failed++;
        const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
        // Whatever went out before the failure is remembered (the queue entry stays).
        if (record) {
          await admin.rpc("finish_calendar_invite", {
            p_session_id: r.session_id, p_changes: -1, p_coach_id: record.coach, p_email: record.email,
            p_sequence: record.sequence, p_state: record.state, p_fingerprint: record.fingerprint,
          });
        }
        await admin.rpc("fail_calendar_invite", { p_session_id: r.session_id, p_error: msg });
      }
    }
    if (rows.length < limit) break;
  }
  return run;
}
