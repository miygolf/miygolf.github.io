import type { Metadata } from "next";
import { PackagesListPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Packages" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "packages.manage");
  return <PackagesListPage access={access} base="/admin" />;
}
