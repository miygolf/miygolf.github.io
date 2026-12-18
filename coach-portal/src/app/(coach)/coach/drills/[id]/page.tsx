import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { AssignDrillForm } from "@/components/drills/assign-drill-form";
import { DrillForm } from "@/components/drills/drill-form";
import { DrillStateButtons } from "@/components/drills/drill-state-buttons";
import { DrillVideoUploader } from "@/components/drills/drill-video";
import { RemoveAssignmentButton } from "@/components/drills/remove-assignment-button";
import { SwingPlayer } from "@/components/lessons/swing-player";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { formatDate, localToday } from "@/lib/datetime";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Drill" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function CoachDrillPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCoach();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("drills").select("id, title, description, instructions, repetitions, duration_minutes, video_path, active").eq("id", id).maybeSingle();
  if (!data) notFound();
  const d = data as { id: string; title: string; description: string | null; instructions: string | null; repetitions: number | null; duration_minutes: number | null; video_path: string | null; active: boolean };
  const [assigned, clients, video] = await Promise.all([
    supabase.from("client_drills").select("id, status, due_date, assigned_at, client_id, client:profiles!client_drills_client_id_fkey(full_name)").eq("drill_id", id).order("assigned_at", { ascending: false }).limit(50),
    supabase.from("profiles").select("id, full_name").eq("role", "client").eq("status", "active").order("full_name").limit(500),
    signedUrls(supabase, "drill-media", [d.video_path]),
  ]);
  const rows = (assigned.data ?? []) as unknown as { id: string; status: string; due_date: string | null; assigned_at: string; client_id: string; client: { full_name: string } | { full_name: string }[] | null }[];
  const videoUrl = d.video_path ? (video.get(d.video_path) ?? null) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/coach/drills" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Drills</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{d.title}</h1>
          {!d.active && <Badge variant="neutral">Archived</Badge>}
        </div>
      </div>
      <Card>
        <CardHeader><CardTitle>Details</CardTitle><CardDescription>What the client reads on their practice screen.</CardDescription></CardHeader>
        <CardContent className="space-y-6">
          <DrillForm d={{ id: d.id, title: d.title, description: d.description ?? "", instructions: d.instructions ?? "", repetitions: d.repetitions?.toString() ?? "", durationMinutes: d.duration_minutes?.toString() ?? "" }} />
          <DrillStateButtons id={d.id} active={d.active} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Demo video</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {videoUrl ? <SwingPlayer src={videoUrl} label={`${d.title} demo`} /> : d.video_path ? <p className="text-sm text-muted-foreground">The video could not be loaded. Refresh to try again.</p> : <p className="text-sm text-muted-foreground">No demo video yet.</p>}
          <DrillVideoUploader drillId={d.id} hasVideo={Boolean(d.video_path)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Assign to a client</CardTitle>{!d.active && <CardDescription>Restore this drill to assign it again.</CardDescription>}</CardHeader>
        <CardContent className="space-y-6">
          {d.active && <AssignDrillForm drillId={d.id} clients={((clients.data ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }))} today={localToday()} />}
          {rows.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <Link href={`/coach/clients/${r.client_id}`} className="truncate text-sm font-medium hover:underline">{one(r.client)?.full_name ?? "Client"}</Link>
                    <p className="text-xs text-muted-foreground">{r.due_date ? `Due ${formatDate(r.due_date)}` : `Assigned ${formatDate(r.assigned_at)}`}</p>
                  </div>
                  <StatusBadge status={r.status} />
                  {r.status === "assigned" && <RemoveAssignmentButton id={r.id} />}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
