import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PackageDetailPage } from "@/features/finance/staff-pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Package" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const access = await requireStaffPage("/manager", "packages.manage");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { created } = await searchParams;
  return <PackageDetailPage access={access} base="/manager" id={id} created={created === "1"} />;
}
