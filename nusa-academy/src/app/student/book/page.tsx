import type { Metadata } from "next";
import { BookFlowPage } from "@/features/booking/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Book a lesson" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("student");
  return <BookFlowPage access={access} portal="student" sp={await searchParams} />;
}
