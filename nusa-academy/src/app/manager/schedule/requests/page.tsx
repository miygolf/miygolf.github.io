import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StaffRequestsPage } from "@/features/booking/pages";
import { can } from "@/lib/auth/access";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Booking requests" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "bookings.view_all");
  if (!can(access, "bookings.approve") && !can(access, "bookings.manage")) notFound();
  return <StaffRequestsPage access={access} base="/manager" />;
}
