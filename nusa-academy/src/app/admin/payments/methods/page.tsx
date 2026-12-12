import type { Metadata } from "next";
import { PaymentMethodsPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Payment methods" };

export default async function Page() {
  const access = await requireStaffPage("/admin", "payments.manage");
  return <PaymentMethodsPage access={access} base="/admin" />;
}
