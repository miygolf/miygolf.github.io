import type { Metadata } from "next";
import { StudentsListPage } from "@/features/students/pages";
import type { StudentFilters } from "@/features/students/queries";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Students" };

export default async function Page({ searchParams }: { searchParams: Promise<StudentFilters> }) {
  const access = await requireStaffPage("/manager", "students.view");
  return <StudentsListPage access={access} base="/manager" filters={await searchParams} />;
}
