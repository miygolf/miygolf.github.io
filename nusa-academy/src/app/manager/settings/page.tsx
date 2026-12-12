import type { Metadata } from "next";
import { SettingsPage } from "@/features/settings/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Settings" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "settings.manage");
  return <SettingsPage access={access} base="/manager" />;
}
