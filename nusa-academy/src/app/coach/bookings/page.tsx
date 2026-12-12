import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { CoachBookingsPage } from "@/features/booking/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Bookings" };

export default async function Page() {
  const access = await requirePortal("coach");
  if (!access.coach_id) return <Alert tone="warning">Your coach profile is not active. Please contact the academy.</Alert>;
  return <CoachBookingsPage access={access} />;
}
