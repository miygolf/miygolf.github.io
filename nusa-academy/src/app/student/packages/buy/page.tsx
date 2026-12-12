import type { Metadata } from "next";
import { BuyPackagePage } from "@/features/finance/family-pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Buy a package" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <BuyPackagePage access={access} portal="student" sp={await searchParams} />;
}
