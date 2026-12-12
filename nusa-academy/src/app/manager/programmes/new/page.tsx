import type { Metadata } from "next";
import { NewProgrammePage } from "@/features/programmes/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Add" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "programmes.manage");
  return <NewProgrammePage access={access} base="/manager" />;
}
