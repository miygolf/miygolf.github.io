import type { Metadata } from "next";
import { UsersPage } from "@/features/users/users-page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Users & roles" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  const access = await requirePortal("admin");
  return <UsersPage access={access} searchParams={await searchParams} />;
}
