import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarCheck, CreditCard, Mail, Phone, Ticket, Wallet } from "lucide-react";
import { z } from "zod";
import { CoachNotes } from "@/components/clients/coach-notes";
import { AssignDrillForm } from "@/components/drills/assign-drill-form";
import { RemoveAssignmentButton } from "@/components/drills/remove-assignment-button";
import { ProfileForm } from "@/components/clients/profile-form";
import { StatusActions } from "@/components/clients/status-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { requireCoach } from "@/lib/auth/session";
import { updateClientProfile } from "@/lib/clients/actions";
import { LEVEL_LABEL } from "@/lib/clients/schemas";
import { buildTimeline } from "@/lib/clients/timeline";
import { formatDate, formatDateTime, localToday } from "@/lib/datetime";
import { availableCredits, formatMYR } from "@/lib/money";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import type { ClientRow } from "@/types/rows";

export const metadata: Metadata = { title: "Client" };

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCoach();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: client } = await supabase.from("profiles").select("*").eq("id", id).eq("role", "client").maybeSingle<ClientRow>();
  if (!client) notFound();

  const [bookings, lessons, payments, packages, notes, avatar, clientDrills, drillLibrary] = await Promise.all([
    supabase.from("bookings").select("id, starts_at, status, lesson_types(name), locations(name)").eq("client_id", id).order("starts_at", { ascending: false }).limit(200),
    supabase.from("lessons").select("id, lesson_at, published_at").eq("client_id", id).order("lesson_at", { ascending: false }).limit(200),
    supabase.from("payments").select("id, created_at, amount_sen, paid_sen, status, method").eq("client_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("client_packages").select("id, name, purchased_at, expires_at, status, total_credits, reserved_credits, used_credits").eq("client_id", id).order("purchased_at", { ascending: false }),
    supabase.from("client_coach_notes").select("id, note, created_at").eq("client_id", id).order("created_at", { ascending: false }),
    signedUrls(supabase, "avatars", [client.avatar_path]),
    supabase.from("client_drills").select("id, status, due_date, assigned_at, completed_at, client_feedback, drills(title)").eq("client_id", id).order("assigned_at", { ascending: false }).limit(30),
    supabase.from("drills").select("id, title").eq("active", true).order("title").limit(500),
  ]);
  const drillRows = (clientDrills.data ?? []) as unknown as { id: string; status: string; due_date: string | null; assigned_at: string; completed_at: string | null; client_feedback: string | null; drills: { title: string } | { title: string }[] | null }[];

  type BookingRow = { id: string; starts_at: string; status: string; lesson_types: { name: string } | { name: string }[] | null; locations: { name: string } | { name: string }[] | null };
  const bookingRows = (bookings.data ?? []) as BookingRow[];
  const packageRows = (packages.data ?? []) as { id: string; name: string; purchased_at: string; expires_at: string | null; status: string; total_credits: number; reserved_credits: number; used_credits: number }[];
  const paymentRows = (payments.data ?? []) as { id: string; created_at: string; amount_sen: number; paid_sen: number; status: string; method: string }[];
  const now = new Date().toISOString();
  const usablePackages = packageRows.filter((p) => p.status === "active" && (!p.expires_at || p.expires_at > now));

  const stats = {
    completed: bookingRows.filter((b) => b.status === "completed").length,
    upcoming: bookingRows.filter((b) => b.status === "confirmed" && b.starts_at > now).length,
    credits: usablePackages.reduce((sum, p) => sum + availableCredits(p), 0),
    received: paymentRows.filter((p) => p.status !== "refunded").reduce((sum, p) => sum + p.paid_sen, 0),
  };
  const timeline = buildTimeline(
    {
      bookings: bookingRows.map((b) => ({ id: b.id, starts_at: b.starts_at, status: b.status, lesson_type: one(b.lesson_types)?.name ?? null, location: one(b.locations)?.name ?? null })),
      lessons: (lessons.data ?? []) as { id: string; lesson_at: string; published_at: string | null }[],
      payments: paymentRows,
      packages: packageRows,
    },
    formatMYR,
  );
  const loadFailed = [bookings, lessons, payments, packages, notes, clientDrills].some((r) => r.error);

  return (
    <div className="space-y-6">
      <Link href="/coach/clients" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Clients</Link>

      <Card>
        <CardContent className="flex flex-col gap-5 p-5 pt-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pt-6">
          <div className="flex items-center gap-4">
            <UserAvatar name={client.full_name} url={avatar.get(client.avatar_path ?? "")} className="size-16 text-lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{client.full_name}</h1>
                <StatusBadge status={client.status} />
              </div>
              <div className="mt-1 flex flex-col gap-0.5 text-sm text-muted-foreground sm:flex-row sm:gap-4">
                <a href={`mailto:${client.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Mail className="size-3.5" aria-hidden />{client.email}</a>
                {client.phone && <a href={`tel:${client.phone.replace(/[^+0-9]/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" aria-hidden />{client.phone}</a>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {client.experience_level ? LEVEL_LABEL[client.experience_level] : "Level not set"}
                {client.handicap !== null ? ` · Handicap ${client.handicap}` : ""} · Joined {formatDate(client.created_at)}
              </p>
            </div>
          </div>
          <StatusActions clientId={client.id} name={client.full_name} status={client.status} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Lessons completed", value: String(stats.completed), icon: CalendarCheck },
          { label: "Upcoming lessons", value: String(stats.upcoming), icon: Ticket },
          { label: "Credits available", value: String(stats.credits), icon: CreditCard },
          { label: "Received (recorded)", value: formatMYR(stats.received), icon: Wallet },
        ].map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardContent className="p-4 pt-4 sm:p-4 sm:pt-4">
              <Icon className="size-4 text-primary" aria-hidden />
              <p className="mt-2 text-lg font-semibold tabular-nums sm:text-xl">{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {loadFailed && <p role="alert" className="text-sm text-destructive">Some history could not be loaded. Refresh to try again.</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>History</CardTitle><CardDescription>Lessons, bookings, packages and payments, newest first.</CardDescription></CardHeader>
            <CardContent>
              {timeline.length === 0 ? (
                <EmptyState title="Nothing yet">Bookings, lesson reports, packages and payments will appear here.</EmptyState>
              ) : (
                <ol className="relative space-y-4 border-l pl-5">
                  {timeline.map((e) => (
                    <li key={e.key} className="relative">
                      <span aria-hidden className="absolute -left-[26px] top-1.5 size-2.5 rounded-full border-2 border-card bg-primary" />
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{e.title}</span>
                        {e.status && <StatusBadge status={e.status} />}
                      </div>
                      <p className="text-xs text-muted-foreground">{formatDateTime(e.at)}{e.detail ? ` · ${e.detail}` : ""}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Profile</CardTitle><CardDescription>Edit {client.full_name.split(" ")[0]}&apos;s details and goals.</CardDescription></CardHeader>
            <CardContent>
              <ProfileForm
                defaults={{ fullName: client.full_name, phone: client.phone ?? "", experienceLevel: client.experience_level ?? "", handicap: client.handicap?.toString() ?? "", goals: client.goals ?? "" }}
                onSave={updateClientProfile.bind(null, client.id)}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Coaching goals</CardTitle></CardHeader>
            <CardContent>
              {client.goals ? <p className="whitespace-pre-wrap text-sm">{client.goals}</p> : <p className="text-sm text-muted-foreground">No goals recorded yet.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Packages</CardTitle></CardHeader>
            <CardContent>
              {packageRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No packages yet.</p>
              ) : (
                <ul className="space-y-3">
                  {packageRows.map((p) => {
                    const expired = Boolean(p.expires_at && p.expires_at <= now);
                    return (
                      <li key={p.id} className="rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <Link href={`/coach/packages/${p.id}`} className="text-sm font-medium hover:underline">{p.name}</Link>
                          <StatusBadge status={p.status === "cancelled" ? "cancelled" : expired ? "expired" : "active"} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {availableCredits(p)} available · {p.reserved_credits} booked · {p.used_credits} used of {p.total_credits}
                          {p.expires_at ? ` · ${expired ? "expired" : "expires"} ${formatDate(p.expires_at)}` : ""}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              {client.status === "active" && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="secondary"><Link href={`/coach/packages?client=${client.id}`}>Assign package</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link href={`/coach/payments?client=${client.id}#record`}>Record payment</Link></Button>
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Practice drills</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {drillRows.length === 0 ? <p className="text-sm text-muted-foreground">No drills assigned yet.</p> : (
                <ul className="space-y-2">
                  {drillRows.map((r) => (
                    <li key={r.id} className="flex items-start gap-2 rounded-lg border p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{one(r.drills)?.title ?? "Drill"}</p>
                        <p className="text-xs text-muted-foreground">{r.status === "completed" ? `Done ${formatDateTime(r.completed_at!)}` : r.due_date ? `Due ${formatDate(r.due_date)}` : `Assigned ${formatDate(r.assigned_at)}`}</p>
                        {r.client_feedback && <p className="mt-1 whitespace-pre-wrap text-xs">&ldquo;{r.client_feedback}&rdquo;</p>}
                      </div>
                      <StatusBadge status={r.status} />
                      {r.status === "assigned" && <RemoveAssignmentButton id={r.id} />}
                    </li>
                  ))}
                </ul>
              )}
              {client.status === "active" && (drillLibrary.data ?? []).length > 0 && (
                <AssignDrillForm clientId={client.id} drills={((drillLibrary.data ?? []) as { id: string; title: string }[]).map((d) => ({ id: d.id, name: d.title }))} today={localToday()} />
              )}
              {client.status === "active" && (drillLibrary.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Create a drill in the <Link href="/coach/drills/new" className="font-medium text-primary hover:underline">drill library</Link> first.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Private notes</CardTitle></CardHeader>
            <CardContent>
              <CoachNotes clientId={client.id} notes={((notes.data ?? []) as { id: string; note: string; created_at: string }[]).map((n) => ({ id: n.id, note: n.note, createdAt: formatDateTime(n.created_at) }))} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
