import type { Metadata } from "next";
import { MyPackagesPage } from "@/features/finance/family-pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Packages" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <MyPackagesPage access={access} portal="student" sp={await searchParams} />;
}
