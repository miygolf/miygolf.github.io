import type { Metadata } from "next";
import { AccessPage } from "@/features/access/access-page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Role permissions" };

export default async function Page() {
  const access = await requirePortal("admin");
  return <AccessPage owner={access.roles.includes("owner")} />;
}
