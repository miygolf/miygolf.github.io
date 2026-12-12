import type { Metadata } from "next";
import { CoachesListPage } from "@/features/coaches/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Coaches" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "coaches.view");
  return <CoachesListPage access={access} base="/manager" />;
}
