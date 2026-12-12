import type { Metadata } from "next";
import { PaymentsPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Payments" };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const access = await requireStaffPage("/manager", "payments.view");
  const { tab } = await searchParams;
  return <PaymentsPage access={access} base="/manager" tab={tab === "all" ? "all" : "check"} />;
}
