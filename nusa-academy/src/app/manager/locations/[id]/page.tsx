import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { LocationDetailPage } from "@/features/locations/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Location" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const access = await requireStaffPage("/manager", "locations.manage");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { created } = await searchParams;
  return <LocationDetailPage access={access} base="/manager" id={id} created={created === "1"} />;
}
