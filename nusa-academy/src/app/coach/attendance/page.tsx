import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { AttendancePage } from "@/features/finance/work-pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Attendance" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("coach");
  if (!access.coach_id) return <Alert tone="warning">Your coach profile is not active. Please contact the academy.</Alert>;
  return <AttendancePage access={access} base="/coach/attendance" coachId={access.coach_id} sp={await searchParams} />;
}
