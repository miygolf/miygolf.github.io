import type { Metadata } from "next";
import { SchedulePage } from "@/features/booking/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Schedule" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireStaffPage("/manager", "bookings.view_all");
  return <SchedulePage access={access} base="/manager" sp={await searchParams} />;
}
