import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PaymentDetailPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Payment" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireStaffPage("/manager", "payments.view");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  return <PaymentDetailPage access={access} base="/manager" id={id} />;
}
