import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { DeleteMediaButton } from "@/components/lessons/delete-media-button";
import { MediaGallery, type MediaView } from "@/components/lessons/media-gallery";
import { MediaUploader } from "@/components/lessons/media-uploader";
import { ReportForm } from "@/components/lessons/report-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import type { ViewLabel } from "@/lib/lessons/media";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lesson" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function CoachLessonPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCoach();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("lessons")
    .select("id, client_id, lesson_at, duration_minutes, published_at, technical_observations, strengths, improvement_areas, next_session_goals, client:profiles!lessons_client_id_fkey(full_name), locations(name)")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  const l = data as unknown as { id: string; client_id: string; lesson_at: string; duration_minutes: number | null; published_at: string | null; technical_observations: string | null; strengths: string | null; improvement_areas: string | null; next_session_goals: string | null; client: { full_name: string } | { full_name: string }[] | null; locations: { name: string } | { name: string }[] | null };
  const [notes, media] = await Promise.all([
    supabase.from("lesson_private_notes").select("notes").eq("lesson_id", id).maybeSingle(),
    supabase.from("lesson_media").select("id, kind, view_label, caption, storage_path").eq("lesson_id", id).order("created_at"),
  ]);
  const rows = (media.data ?? []) as { id: string; kind: "video" | "photo"; view_label: ViewLabel; caption: string | null; storage_path: string }[];
  const urls = await signedUrls(supabase, "swing-media", rows.map((m) => m.storage_path));
  const items: MediaView[] = rows.map((m) => ({ id: m.id, kind: m.kind, view: m.view_label, caption: m.caption, url: urls.get(m.storage_path) ?? null }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/coach/lessons" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Lessons</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{one(l.client)?.full_name ?? "Client"}</h1>
          <StatusBadge status={l.published_at ? "published" : "draft"} />
        </div>
        <p className="mt-1 text-muted-foreground">
          {formatDateTime(l.lesson_at)}{l.duration_minutes ? ` · ${l.duration_minutes} min` : ""}{one(l.locations) ? ` · ${one(l.locations)!.name}` : ""} ·{" "}
          <Link href={`/coach/clients/${l.client_id}`} className="font-medium text-primary hover:underline">View client</Link>
        </p>
      </div>
      <Card>
        <CardHeader><CardTitle>Lesson report</CardTitle><CardDescription>Written for the client. Private notes stay with you.</CardDescription></CardHeader>
        <CardContent>
          <ReportForm r={{ lessonId: l.id, technicalObservations: l.technical_observations ?? "", strengths: l.strengths ?? "", improvementAreas: l.improvement_areas ?? "", nextSessionGoals: l.next_session_goals ?? "", privateNotes: (notes.data as { notes: string } | null)?.notes ?? "", published: Boolean(l.published_at) }} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Swing photos and videos</CardTitle><CardDescription>Stored privately. The client sees them only when the report is published.</CardDescription></CardHeader>
        <CardContent className="space-y-6">
          <MediaGallery items={items} actions={(m) => <DeleteMediaButton id={m.id} />} />
          <MediaUploader lessonId={l.id} />
        </CardContent>
      </Card>
    </div>
  );
}
