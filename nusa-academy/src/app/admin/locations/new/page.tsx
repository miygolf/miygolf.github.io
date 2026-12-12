import type { Metadata } from "next";
import { NewLocationPage } from "@/features/locations/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Add location" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "locations.manage");
  return <NewLocationPage access={access} base="/admin" />;
}
