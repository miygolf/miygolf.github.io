import type { Metadata } from "next";
import { WebsitePage } from "@/features/website/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Website" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "settings.manage");
  return <WebsitePage access={access} base="/manager" />;
}
