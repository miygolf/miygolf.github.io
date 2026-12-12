import type { Metadata } from "next";
import { AuditPage } from "@/features/audit/audit-page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Audit log" };

export default async function Page({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  await requirePortal("admin");
  return <AuditPage searchParams={await searchParams} />;
}
