import type { Metadata } from "next";
import { DrillLibraryPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Drill library" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("coach");
  return <DrillLibraryPage access={access} base="/coach/drills" sp={await searchParams} />;
}
