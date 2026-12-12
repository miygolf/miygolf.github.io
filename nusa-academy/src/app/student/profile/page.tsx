import type { Metadata } from "next";
import { FamilyGolfProfilePage } from "@/features/students/family-page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Golf profile" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <FamilyGolfProfilePage access={access} portal="student" sp={await searchParams} />;
}
