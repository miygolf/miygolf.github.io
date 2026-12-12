import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StatementPage } from "@/features/finance/work-pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Pay statement" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requirePortal("coach");
  const { id } = await params;
  if (!z.guid().safeParse(id).success || !access.coach_id) notFound();
  return <StatementPage access={access} base="/coach" id={id} back={{ href: "/coach/earnings", label: "Earnings" }} />;
}
