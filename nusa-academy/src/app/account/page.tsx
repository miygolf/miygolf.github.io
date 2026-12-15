import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/page-header";
import { requireAccess } from "@/lib/auth/access";
import { PORTALS, portalsForRoles } from "@/lib/auth/portals";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { givePdpaConsent, withdrawConsent } from "./actions";
import { PreferencesForm } from "@/features/notifications/forms";
import { ProfileForm } from "./profile-form";
import { AppOnPhone } from "@/components/pwa/app-on-phone";
import { pushConfigured, vapidPublicKey } from "@/lib/notify/push";
import { BusyCalendarCard, type BusyStatus } from "@/features/calendar-feed/busy";
import { TidyCalCard, type TidyCalBooking, type TidyCalStatus } from "@/features/tidycal/card";
import { refreshTidyCal } from "@/lib/tidycal/sync";
import { CalendarFeedCard } from "@/features/calendar-feed/card";
import { LessonInvitesCard } from "@/features/calendar-feed/lesson-invites";
import { CalendarInvitesCard } from "@/features/calendar-feed/invites";
import { emailConfigured, mailbox, senderAddress } from "@/lib/notify/channels";

export const metadata: Metadata = { title: "My account" };

const CONSENT_LABELS: Record<string, string> = {
  pdpa_processing: "Personal data processing (PDPA)",
  guardian_consent: "Guardian consent for a junior",
  video_recording: "Swing video recording",
  marketing: "Academy news and offers",
};

export default async function AccountPage() {
  const access = await requireAccess();
  const portals = portalsForRoles(access.roles);
  if (portals.length === 0) redirect("/account/pending");

  const supabase = await createClient();
  if (access.coach_id) await refreshTidyCal([access.coach_id], { maxAgeMinutes: 5, timeoutMs: 5000 });
  const { data: lastTermsRow } = await (await createClient())
    .from("terms_acceptances")
    .select("accepted_at, terms_versions(version)")
    .eq("accepted_by", access.user_id)
    .order("accepted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastTerms = lastTermsRow as unknown as { accepted_at: string; terms_versions: { version: number } | null } | null;
  const [{ data: profile }, { data: consents }, { data: flags }, { data: feed }, { data: invitesOn }, { data: busy }, { data: lessonInvitesOn }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, phone, preferred_language, notify_email, notify_whatsapp").eq("id", access.user_id).single(),
    supabase
      .from("consent_records")
      .select("id, consent_type, policy_version, granted_at, withdrawn_at, student_id")
      .eq("profile_id", access.user_id)
      .order("granted_at", { ascending: false }),
    supabase.from("system_settings").select("key, value").in("key", ["notifications.whatsapp_enabled", "notifications.push_enabled"]),
    access.coach_id ? supabase.rpc("calendar_feed_status") : Promise.resolve({ data: null }),
    access.coach_id ? supabase.rpc("calendar_invites_enabled") : Promise.resolve({ data: false }),
    access.coach_id ? supabase.rpc("busy_calendar_status") : Promise.resolve({ data: null }),
    access.student_id || access.parent_id ? supabase.rpc("my_calendar_invites_enabled") : Promise.resolve({ data: false }),
  ]);
  const busyStatus = (busy as BusyStatus[] | null)?.[0] ?? null;
  const [{ data: tidycal, error: tidycalError }, { data: tidycalRows }, { data: myLocations }, { data: programmeRows }] = access.coach_id
    ? await Promise.all([
        supabase.rpc("tidycal_link_status"),
        supabase.rpc("my_tidycal_bookings", { p_limit: 30 }),
        supabase.from("coach_locations").select("locations(id, name, is_active)").eq("coach_id", access.coach_id),
        supabase.from("programmes").select("id, name").eq("is_active", true).order("sort_order"),
      ])
    : [{ data: null, error: null }, { data: null }, { data: null }, { data: null }];
  const tidycalStatus = (tidycal as TidyCalStatus | null) ?? null;
  // Until the database update for TidyCal is run, the card explains instead of offering a form that cannot work.
  const tidycalReady = !tidycalError;
  const tidycalLocations = ((myLocations ?? []) as unknown as { locations: { id: string; name: string; is_active: boolean } | null }[])
    .map((r) => r.locations)
    .filter((l): l is { id: string; name: string; is_active: boolean } => Boolean(l?.is_active))
    .map((l) => ({ id: l.id, name: l.name }));
  const feedStatus = (feed as { created_at: string; last_fetched_at: string | null }[] | null)?.[0] ?? null;
  const flag = (k: string) => flags?.find((f) => f.key === k)?.value;
  const vapidKey = pushConfigured() && flag("notifications.push_enabled") !== false ? vapidPublicKey() : null;

  return (
    <AppShell access={access} portal={portals[0]!.key}>
      <PageHeader eyebrow="Account" title="My account" description="Your personal details and privacy choices." />
      {!access.has_pdpa_consent && (
        <Alert tone="warning" title="Privacy consent needed" className="mb-6">
          <p>Please confirm you agree to the privacy notice so the academy can process your data.</p>
          <form action={givePdpaConsent} className="mt-3">
            <Button size="sm">I agree to the privacy notice</Button>
          </form>
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Profile" />
            <CardBody>{profile && <ProfileForm profile={profile} />}</CardBody>
          </Card>
          <Card id="app">
            <CardHeader title="App & phone notifications" description="Settings for this device." />
            <CardBody>
              <AppOnPhone vapidKey={vapidKey} />
            </CardBody>
          </Card>
          {(access.student_id || access.parent_id) && (
            <Card id="lesson-calendar">
              <CardHeader title="Lessons in my calendar" description="Your golf lessons in Google Calendar (or any calendar), kept up to date." />
              <CardBody>
                <LessonInvitesCard
                  on={lessonInvitesOn === true}
                  email={profile?.email ?? ""}
                  emailReady={emailConfigured()}
                  sameAsSender={Boolean(profile?.email) && mailbox(profile!.email!) === mailbox(senderAddress())}
                  sender={senderAddress()}
                />
              </CardBody>
            </Card>
          )}
          {access.coach_id && (
            <Card id="calendar">
              <CardHeader title="Google Calendar" description="Your booked lessons in your own calendar." />
              <CardBody className="space-y-6">
                <section aria-labelledby="cal-instant">
                  <h3 id="cal-instant" className="mb-2 text-sm font-semibold">Instant updates by email <span className="font-normal text-slate">· recommended</span></h3>
                  <CalendarInvitesCard
                    on={invitesOn === true}
                    email={profile?.email ?? ""}
                    emailReady={emailConfigured()}
                    sameAsSender={Boolean(profile?.email) && mailbox(profile!.email!) === mailbox(senderAddress())}
                    sender={senderAddress()}
                  />
                </section>
                <section aria-labelledby="cal-link" className="border-t border-mist pt-5">
                  <h3 id="cal-link" className="mb-2 text-sm font-semibold">Calendar link <span className="font-normal text-slate">· updates every few hours</span></h3>
                  <CalendarFeedCard status={feedStatus} />
                </section>
              </CardBody>
            </Card>
          )}
          {access.coach_id && (
            <Card id="busy">
              <CardHeader title="No double booking" description="Times you are busy in your own calendar cannot be booked here." />
              <CardBody>
                <BusyCalendarCard status={busyStatus} />
              </CardBody>
            </Card>
          )}
          {access.coach_id && (
            <Card id="tidycal">
              <CardHeader title="Lesson packs from TidyCal" description="Bookings on your TidyCal pack page come off the client's pack here." />
              <CardBody>
                <TidyCalCard
                  ready={tidycalReady}
                  status={tidycalStatus}
                  bookings={(tidycalRows as TidyCalBooking[] | null) ?? []}
                  locations={tidycalLocations}
                  programmes={(programmeRows as { id: string; name: string }[] | null) ?? []}
                />
              </CardBody>
            </Card>
          )}
          <Card id="notifications">
            <CardHeader title="Notifications" description="How the academy reaches you." />
            <CardBody>
              {profile && (
                <PreferencesForm
                  initial={{ notify_email: profile.notify_email, notify_whatsapp: profile.notify_whatsapp }}
                  whatsappOffered={flag("notifications.whatsapp_enabled") === true}
                  hasPhone={Boolean(profile.phone)}
                />
              )}
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Roles" description="Granted by the academy." />
            <CardBody className="flex flex-wrap gap-2">
              {portals.map((p) => (
                <Badge key={p.key} tone="dark">
                  {PORTALS[p.key].label}
                </Badge>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Privacy & consent" description="PDPA 2010 records." />
            <CardBody className="space-y-3">
              {(consents ?? []).length === 0 && <p className="text-sm text-slate">No consent records yet.</p>}
              {(consents ?? []).map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-3 rounded-xl border border-mist p-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <ShieldCheck className="h-4 w-4 text-slate" aria-hidden="true" />
                      {CONSENT_LABELS[c.consent_type] ?? c.consent_type}
                    </p>
                    <p className="mt-0.5 text-xs text-slate">
                      Given {formatDate(c.granted_at)} · v{c.policy_version}
                      {c.withdrawn_at && ` · withdrawn ${formatDate(c.withdrawn_at)}`}
                    </p>
                  </div>
                  {c.withdrawn_at ? (
                    <Badge>Withdrawn</Badge>
                  ) : c.consent_type === "marketing" || c.consent_type === "video_recording" ? (
                    <ConfirmDialog
                      trigger="Withdraw"
                      title="Withdraw this consent?"
                      description="The academy will stop using your data for this purpose."
                      confirmLabel="Withdraw"
                      confirmVariant="danger"
                      action={withdrawConsent}
                      hidden={{ id: c.id }}
                    />
                  ) : (
                    <Badge tone="success">Active</Badge>
                  )}
                </div>
              ))}
              <div className="flex items-start justify-between gap-3 rounded-xl border border-mist p-3" data-testid="account-terms">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <ShieldCheck className="h-4 w-4 text-slate" aria-hidden="true" />
                    Terms &amp; Conditions
                  </p>
                  <p className="mt-0.5 text-xs text-slate">
                    {lastTerms
                      ? `Last agreed ${formatDate(lastTerms.accepted_at)} · v${lastTerms.terms_versions?.version ?? "?"}`
                      : "Agreed each time you book a lesson or buy a package."}
                  </p>
                </div>
                <div className="flex shrink-0 gap-3 text-sm">
                  <Link href="/terms" className="font-medium underline underline-offset-2">
                    Read
                  </Link>
                  <a href="/terms/pdf" download className="font-medium underline underline-offset-2">
                    PDF
                  </a>
                </div>
              </div>
              <p className="text-xs text-slate">To withdraw consent to data processing or request deletion, contact the academy.</p>
            </CardBody>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
