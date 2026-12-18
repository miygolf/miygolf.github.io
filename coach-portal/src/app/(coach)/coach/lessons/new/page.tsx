import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { NewLessonForm } from "@/components/lessons/new-lesson-form";
import { requireCoach } from "@/lib/auth/session";
import { localToday } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New lesson record" };

export default async function NewLessonPage() {
  await requireCoach();
  const supabase = await createClient();
  const [clients, locations] = await Promise.all([
    supabase.from("profiles").select("id, full_name").eq("role", "client").eq("status", "active").order("full_name").limit(500),
    supabase.from("locations").select("id, name").order("name"),
  ]);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/coach/lessons" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Lessons</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">New lesson record</h1>
      </div>
      <NewLessonForm clients={((clients.data ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }))} locations={(locations.data ?? []) as { id: string; name: string }[]} today={localToday()} />
    </div>
  );
}
