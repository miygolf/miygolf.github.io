import type { Metadata } from "next";
import { AccessPage } from "@/features/access/access-page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Role permissions" };

export default async function Page() {
  await requirePortal("admin");
  return <AccessPage />;
}
