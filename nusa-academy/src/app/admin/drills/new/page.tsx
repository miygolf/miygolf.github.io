import type { Metadata } from "next";
import { DrillEditPage } from "@/features/coaching/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Add a drill" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "drills.manage");
  return <DrillEditPage access={access} base="/admin/drills" />;
}
