import type { Metadata } from "next";
import { StaffNewBookingPage } from "@/features/booking/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "New booking" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaffPage("/manager", "bookings.manage");
  return <StaffNewBookingPage base="/manager" sp={await searchParams} />;
}
