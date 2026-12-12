import type { Metadata } from "next";
import { PayPage } from "@/features/finance/family-pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Pay" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <PayPage access={access} portal="student" sp={await searchParams} />;
}
