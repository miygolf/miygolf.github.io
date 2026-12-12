import type { Metadata } from "next";
import { DrillEditPage } from "@/features/coaching/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Add a drill" };

export default async function Page() {
  const access = await requirePortal("coach");
  return <DrillEditPage access={access} base="/coach/drills" />;
}
