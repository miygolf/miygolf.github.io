import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { DrillForm } from "@/components/drills/drill-form";
import { Card, CardContent } from "@/components/ui/card";
import { requireCoach } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New drill" };

export default async function NewDrillPage() {
  await requireCoach();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/coach/drills" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Drills</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">New drill</h1>
        <p className="mt-1 text-muted-foreground">You can add a demo video after saving.</p>
      </div>
      <Card><CardContent className="pt-6"><DrillForm d={{ id: null, title: "", description: "", instructions: "", repetitions: "", durationMinutes: "" }} /></CardContent></Card>
    </div>
  );
}
