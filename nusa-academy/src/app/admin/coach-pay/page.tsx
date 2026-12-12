import type { Metadata } from "next";
import { CoachPayPage } from "@/features/finance/work-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Coach pay" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireStaffPage("/admin", "finance.view");
  return <CoachPayPage access={access} base="/admin" sp={await searchParams} />;
}
