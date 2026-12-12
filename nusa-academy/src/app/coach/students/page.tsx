import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { CoachStudentsPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "My students" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("coach");
  if (!access.coach_id) return <Alert tone="warning">Your coach profile is not active. Please contact the academy.</Alert>;
  return <CoachStudentsPage coachId={access.coach_id} sp={await searchParams} />;
}
