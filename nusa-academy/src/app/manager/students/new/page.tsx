import type { Metadata } from "next";
import { NewStudentPage } from "@/features/students/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Add student" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "students.manage");
  return <NewStudentPage access={access} base="/manager" />;
}
