import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { StudentCoachingPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Student" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requirePortal("coach");
  if (!access.coach_id) return <Alert tone="warning">Your coach profile is not active. Please contact the academy.</Alert>;
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  return (
    <StudentCoachingPage
      access={access}
      studentId={id}
      mode="coach"
      href={`/coach/students/${id}`}
      back={{ href: "/coach/students", label: "My students" }}
      sp={await searchParams}
    />
  );
}
