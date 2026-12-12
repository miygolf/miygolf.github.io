import type { Metadata } from "next";
import { FamilyProgressPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Progress" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <FamilyProgressPage access={access} portal="student" sp={await searchParams} />;
}
