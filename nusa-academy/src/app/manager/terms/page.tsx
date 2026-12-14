import type { Metadata } from "next";
import { TermsSettingsPage } from "@/features/terms/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Terms & Conditions" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "settings.manage");
  return <TermsSettingsPage access={access} base="/manager" />;
}
