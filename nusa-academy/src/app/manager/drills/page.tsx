import type { Metadata } from "next";
import { DrillLibraryPage } from "@/features/coaching/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Drill library" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireStaffPage("/manager", "drills.manage");
  return <DrillLibraryPage access={access} base="/manager/drills" sp={await searchParams} />;
}
