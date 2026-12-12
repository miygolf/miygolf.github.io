import type { Metadata } from "next";
import { PayRulesPage } from "@/features/finance/work-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Pay rules" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "finance.view");
  return <PayRulesPage access={access} base="/admin" />;
}
