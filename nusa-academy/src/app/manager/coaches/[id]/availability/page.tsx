import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AvailabilityPage } from "@/features/booking/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Coach availability" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireStaffPage("/manager", "coaches.view");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  return <AvailabilityPage access={access} coachId={id} back={{ href: `/manager/coaches/${id}`, label: "Coach" }} />;
}
