import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StudentDetailPage } from "@/features/students/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Student" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const access = await requireStaffPage("/admin", "students.view");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { created } = await searchParams;
  return <StudentDetailPage access={access} base="/admin" id={id} created={created === "1"} />;
}
