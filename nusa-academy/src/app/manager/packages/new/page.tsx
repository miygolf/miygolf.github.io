import type { Metadata } from "next";
import { NewPackagePage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "New package" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "packages.manage");
  return <NewPackagePage access={access} base="/manager" />;
}
