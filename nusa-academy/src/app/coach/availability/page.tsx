import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { AvailabilityPage } from "@/features/booking/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "My availability" };

export default async function Page() {
  const access = await requirePortal("coach");
  if (!access.coach_id) return <Alert tone="warning">Your coach profile is not active. Please contact the academy.</Alert>;
  return <AvailabilityPage access={access} coachId={access.coach_id} />;
}
