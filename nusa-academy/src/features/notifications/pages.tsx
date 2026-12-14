import { CheckCircle2, CircleAlert, Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import type { StaffPageProps } from "@/lib/auth/staff";
import { emailConfigured, whatsappConfigured } from "@/lib/notify/channels";
import { pushConfigured } from "@/lib/notify/push";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { audienceLabel } from "./constants";
import { AnnouncementForm, ProcessNow, RetryDelivery, RunDailyJobs, TestEmail } from "./forms";

type Overview = {
  email_enabled: boolean;
  whatsapp_enabled: boolean;
  push_enabled?: boolean;
  push_devices?: number;
  counts: Record<string, number>;
  due: number;
  problems: { id: string; channel: string; status: string; attempts: number; error: string | null; at: string; title: string; recipient: string }[];
};

function Check({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  const Icon = ok ? CheckCircle2 : CircleAlert;
  return (
    <li className="flex items-start gap-2.5">
      <Icon className={ok ? "mt-0.5 h-4 w-4 shrink-0 text-success" : "mt-0.5 h-4 w-4 shrink-0 text-warning"} aria-hidden="true" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-slate">{hint}</span>}
      </span>
    </li>
  );
}

export async function MessagesPage(_props: StaffPageProps) {
  const supabase = await createClient();
  const [{ data: overview, error }, { data: history }, { data: locations }] = await Promise.all([
    supabase.rpc("outbox_overview"),
    supabase.from("announcements").select("id, title, audience, recipients, send_external, created_at, location:locations(name), sender:profiles!announcements_sent_by_fkey(full_name)").order("created_at", { ascending: false }).limit(20),
    supabase.from("locations").select("id, name").eq("is_active", true).order("name"),
  ]);
  const o = (overview ?? { email_enabled: false, whatsapp_enabled: false, counts: {}, due: 0, problems: [] }) as Overview;
  const count = (k: string) => o.counts[k] ?? 0;
  const serverKey = Boolean(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
  const cron = (process.env.CRON_SECRET ?? "").length >= 16;
  const smtp = emailConfigured();
  const wa = whatsappConfigured();
  const push = pushConfigured();
  const CHANNEL = { email: "Email", whatsapp: "WhatsApp", push: "Phone" } as Record<string, string>;

  return (
    <>
      <PageHeader eyebrow="Communication" title="Messages" description="Announcements to the academy, and how email, WhatsApp and phone delivery is doing." />
      {error && <p className="mb-4 text-sm text-danger">Could not load the delivery status.</p>}
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card>
            <CardHeader title="New announcement" description="Appears under everyone's bell; email, WhatsApp and phone copies go to people who allow them." />
            <CardBody>
              <AnnouncementForm locations={locations ?? []} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Sent announcements" />
            {(history ?? []).length === 0 ? (
              <CardBody>
                <EmptyState icon={Megaphone} title="No announcements yet" />
              </CardBody>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Announcement</TH>
                    <TH>To</TH>
                    <TH className="text-right">People</TH>
                  </tr>
                </THead>
                <tbody>
                  {(history ?? []).map((a) => {
                    const loc = (a.location as unknown as { name: string } | null)?.name;
                    const by = (a.sender as unknown as { full_name: string } | null)?.full_name;
                    return (
                      <TR key={a.id}>
                        <TD>
                          <p className="font-medium">{a.title}</p>
                          <p className="text-xs text-slate">
                            {formatDateTime(a.created_at, { weekday: "short" })}
                            {by && ` · ${by}`}
                            {!a.send_external && " · in app only"}
                          </p>
                        </TD>
                        <TD className="text-sm">
                          {audienceLabel(a.audience)}
                          {loc && <span className="block text-xs text-slate">{loc}</span>}
                        </TD>
                        <TD className="text-right tabular-nums">{a.recipients}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Delivery set-up" description="Server settings live in Vercel; the switches in Settings → Notifications." />
            <CardBody className="space-y-5">
              <ul className="space-y-3 text-sm">
                <Check ok={serverKey} label="Server key" hint={serverKey ? "The server can send queued messages." : "Add SUPABASE_SECRET_KEY in Vercel."} />
                <Check ok={cron} label="Daily job" hint={cron ? "Runs every evening at 8 pm: reminders, expiry warnings, delivery." : "Add CRON_SECRET in Vercel (any long random text)."} />
                <Check
                  ok={smtp && o.email_enabled}
                  label="Email"
                  hint={!smtp ? "Add the SMTP settings in Vercel." : o.email_enabled ? "Working when the test email arrives." : "Switched off in Settings."}
                />
                <Check
                  ok={wa && o.whatsapp_enabled}
                  label="WhatsApp"
                  hint={!wa ? "Optional: needs a WhatsApp Cloud API number and approved template." : o.whatsapp_enabled ? "On." : "Switched off in Settings."}
                />
                <Check
                  ok={push && o.push_enabled !== false}
                  label="Phone notifications"
                  hint={
                    !push
                      ? "Optional: add the VAPID keys in Vercel."
                      : o.push_enabled === false
                        ? "Switched off in Settings."
                        : `On. ${o.push_devices ?? 0} device${o.push_devices === 1 ? "" : "s"} turned it on (Account → App & phone notifications).`
                  }
                />
              </ul>
              <div className="flex flex-wrap gap-3">
                <TestEmail />
                <RunDailyJobs />
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Last 30 days" description={`${o.due} waiting to send now.`} action={<ProcessNow />} />
            <Table>
              <THead>
                <tr>
                  <TH>Channel</TH>
                  <TH className="text-right">Sent</TH>
                  <TH className="text-right">Waiting</TH>
                  <TH className="text-right">Failed</TH>
                  <TH className="text-right">Skipped</TH>
                </tr>
              </THead>
              <tbody>
                {(["email", "whatsapp", "push"] as const).map((ch) => (
                  <TR key={ch} data-testid={`delivery-${ch}`}>
                    <TD>{CHANNEL[ch]}</TD>
                    <TD className="text-right tabular-nums">{count(`${ch}.sent`)}</TD>
                    <TD className="text-right tabular-nums">{count(`${ch}.pending`)}</TD>
                    <TD className="text-right tabular-nums">{count(`${ch}.failed`)}</TD>
                    <TD className="text-right tabular-nums">{count(`${ch}.skipped`)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </Card>
          {o.problems.length > 0 && (
            <Card>
              <CardHeader title="Problems" description="Failed messages are retried 5 times. Skipped ones could not be sent at all." />
              <ul className="divide-y divide-mist">
                {o.problems.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {p.recipient || "Someone"} · {CHANNEL[p.channel] ?? p.channel}{" "}
                        <Badge tone={p.status === "failed" ? "danger" : p.status === "skipped" ? "neutral" : "warning"}>
                          {p.status === "pending" ? `retrying (${p.attempts})` : p.status}
                        </Badge>
                      </p>
                      <p className="truncate text-xs text-slate">{p.title}</p>
                      {p.error && <p className="text-xs text-danger">{p.error}</p>}
                    </div>
                    {p.status !== "pending" && <RetryDelivery id={p.id} />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
