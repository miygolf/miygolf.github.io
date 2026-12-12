import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UsersPage } from "@/features/users/users-page";
import { can, requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Users" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  const access = await requirePortal("manager");
  if (!can(access, "users.view")) notFound();
  return <UsersPage access={access} searchParams={await searchParams} />;
}
