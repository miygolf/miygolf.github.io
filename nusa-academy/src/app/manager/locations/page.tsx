import type { Metadata } from "next";
import { LocationsListPage } from "@/features/locations/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Locations" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "locations.manage");
  return <LocationsListPage access={access} base="/manager" />;
}
