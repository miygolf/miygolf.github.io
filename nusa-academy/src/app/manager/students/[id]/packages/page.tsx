import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StudentPackagesPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Student packages" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireStaffPage("/manager", "packages.view");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  return <StudentPackagesPage access={access} base="/manager" studentId={id} />;
}
