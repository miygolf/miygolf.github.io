import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudentCoachingPage } from "@/features/coaching/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Coaching record" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireStaffPage("/manager", "coaching.view_all");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  return (
    <StudentCoachingPage
      access={access}
      studentId={id}
      mode="staff"
      href={`/manager/students/${id}/coaching`}
      back={{ href: `/manager/students/${id}`, label: "Student profile" }}
      sp={await searchParams}
    />
  );
}
