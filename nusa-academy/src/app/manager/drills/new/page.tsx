import type { Metadata } from "next";
import { DrillEditPage } from "@/features/coaching/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Add a drill" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "drills.manage");
  return <DrillEditPage access={access} base="/manager/drills" />;
}
