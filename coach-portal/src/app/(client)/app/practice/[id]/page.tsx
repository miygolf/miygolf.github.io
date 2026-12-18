import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { CompleteDrillForm } from "@/components/drills/complete-drill-form";
import { SwingPlayer } from "@/components/lessons/swing-player";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireActiveClient } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Drill" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function DrillPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireActiveClient();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("client_drills")
    .select("id, status, due_date, completed_at, client_feedback, coach_note, drills(title, description, instructions, repetitions, duration_minutes, video_path)")
    .eq("id", id).eq("client_id", me.id).maybeSingle();
  if (!data) notFound();
  type Drill = { title: string; description: string | null; instructions: string | null; repetitions: number | null; duration_minutes: number | null; video_path: string | null };
  const r = data as unknown as { id: string; status: string; due_date: string | null; completed_at: string | null; client_feedback: string | null; coach_note: string | null; drills: Drill | Drill[] | null };
  const d = one(r.drills);
  if (!d) notFound();
  const video = await signedUrls(supabase, "drill-media", [d.video_path]);
  const url = d.video_path ? (video.get(d.video_path) ?? null) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/app/practice" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Practice</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{d.title}</h1>
          <StatusBadge status={r.status} />
        </div>
        <p className="mt-1 text-muted-foreground">
          {[d.repetitions ? `${d.repetitions} reps` : null, d.duration_minutes ? `${d.duration_minutes} min` : null, r.due_date && r.status === "assigned" ? `Due ${formatDate(r.due_date)}` : null].filter(Boolean).join(" · ") || "Practice drill"}
        </p>
      </div>
      {d.description && <p className="whitespace-pre-wrap text-sm">{d.description}</p>}
      {r.coach_note && <Alert variant="info"><span><strong className="font-semibold">From your coach: </strong>{r.coach_note}</span></Alert>}
      {url ? <SwingPlayer src={url} label={`${d.title} demo`} /> : d.video_path ? <Alert variant="error">The demo video could not be loaded. Refresh to try again.</Alert> : null}
      {d.instructions && (
        <Card><CardHeader className="pb-2"><CardTitle className="text-base">How to do it</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm leading-relaxed">{d.instructions}</p></CardContent></Card>
      )}
      {r.status === "completed" ? (
        <Card>
          <CardContent className="space-y-1 pt-6">
            <p className="font-medium">Done {r.completed_at ? formatDateTime(r.completed_at) : ""}</p>
            {r.client_feedback ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">Your note: {r.client_feedback}</p> : null}
          </CardContent>
        </Card>
      ) : (
        <Card><CardHeader className="pb-2"><CardTitle className="text-base">Finished this drill?</CardTitle></CardHeader><CardContent><CompleteDrillForm id={r.id} /></CardContent></Card>
      )}
    </div>
  );
}
