import type { Metadata } from "next";
import { AttendancePage } from "@/features/finance/work-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Attendance" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireStaffPage("/manager", "attendance.manage");
  return <AttendancePage access={access} base="/manager/attendance" sp={await searchParams} />;
}
