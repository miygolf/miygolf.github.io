import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { MediaGallery, type MediaView } from "@/components/lessons/media-gallery";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActiveClient } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import type { ViewLabel } from "@/lib/lessons/media";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lesson" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function MyLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireActiveClient();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  // Another client's lesson, or an unpublished one, simply does not exist for this user (row-level security).
  const { data } = await supabase.from("lessons")
    .select("id, lesson_at, duration_minutes, technical_observations, strengths, improvement_areas, next_session_goals, locations(name)")
    .eq("id", id).eq("client_id", me.id).not("published_at", "is", null).maybeSingle();
  if (!data) notFound();
  const l = data as unknown as { id: string; lesson_at: string; duration_minutes: number | null; technical_observations: string | null; strengths: string | null; improvement_areas: string | null; next_session_goals: string | null; locations: { name: string } | { name: string }[] | null };
  const { data: media } = await supabase.from("lesson_media").select("id, kind, view_label, caption, storage_path").eq("lesson_id", id).order("created_at");
  const rows = (media ?? []) as { id: string; kind: "video" | "photo"; view_label: ViewLabel; caption: string | null; storage_path: string }[];
  const urls = await signedUrls(supabase, "swing-media", rows.map((m) => m.storage_path));
  const items: MediaView[] = rows.map((m) => ({ id: m.id, kind: m.kind, view: m.view_label, caption: m.caption, url: urls.get(m.storage_path) ?? null }));
  const sections = [["Technical observations", l.technical_observations], ["Strengths", l.strengths], ["Areas to improve", l.improvement_areas], ["Next session", l.next_session_goals]] as const;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/app/lessons" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> My lessons</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{formatDateTime(l.lesson_at, { hour: undefined, minute: undefined, weekday: "long" })}</h1>
        <p className="mt-1 text-muted-foreground">{formatDateTime(l.lesson_at, { day: undefined, month: undefined, year: undefined })}{l.duration_minutes ? ` · ${l.duration_minutes} min` : ""}{one(l.locations) ? ` · ${one(l.locations)!.name}` : ""}</p>
      </div>
      {sections.filter(([, v]) => v).map(([title, v]) => (
        <Card key={title}><CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm leading-relaxed">{v}</p></CardContent></Card>
      ))}
      {items.length > 0 && (
        <section aria-labelledby="media" className="space-y-3">
          <h2 id="media" className="text-lg font-semibold">Swing photos and videos</h2>
          <MediaGallery items={items} />
        </section>
      )}
    </div>
  );
}
