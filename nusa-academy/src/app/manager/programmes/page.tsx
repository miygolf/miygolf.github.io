import type { Metadata } from "next";
import { ProgrammesListPage } from "@/features/programmes/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Programmes" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "programmes.manage");
  return <ProgrammesListPage access={access} base="/manager" />;
}
