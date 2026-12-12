import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AuditPage } from "@/features/audit/audit-page";
import { can, requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Audit log" };

export default async function Page({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const access = await requirePortal("manager");
  if (!can(access, "audit.view")) notFound();
  return <AuditPage searchParams={await searchParams} />;
}
