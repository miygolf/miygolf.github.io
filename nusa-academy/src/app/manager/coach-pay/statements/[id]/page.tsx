import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StatementPage } from "@/features/finance/work-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Pay statement" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireStaffPage("/manager", "finance.view");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  return <StatementPage access={access} base="/manager" id={id} back={{ href: "/manager/coach-pay", label: "Coach pay" }} />;
}
