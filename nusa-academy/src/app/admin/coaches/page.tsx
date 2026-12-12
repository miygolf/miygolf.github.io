import type { Metadata } from "next";
import { CoachesListPage } from "@/features/coaches/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Coaches" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "coaches.view");
  return <CoachesListPage access={access} base="/admin" />;
}
