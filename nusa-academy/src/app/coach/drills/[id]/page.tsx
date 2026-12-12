import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DrillEditPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Drill" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const access = await requirePortal("coach");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  return <DrillEditPage access={access} base="/coach/drills" id={id} />;
}
