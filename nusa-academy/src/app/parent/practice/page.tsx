import type { Metadata } from "next";
import { FamilyPracticePage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Practice" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("parent");
  return <FamilyPracticePage access={access} portal="parent" sp={await searchParams} />;
}
