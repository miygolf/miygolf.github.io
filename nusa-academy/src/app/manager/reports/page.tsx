import type { Metadata } from "next";
import { ReportsPage } from "@/features/reports/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Reports" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireStaffPage("/manager", "reports.generate");
  return <ReportsPage access={access} base="/manager" sp={await searchParams} />;
}
