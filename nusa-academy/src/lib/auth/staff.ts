import "server-only";
import { notFound } from "next/navigation";
import { can, requirePortal } from "./access";
import type { Access } from "./types";
import type { StaffBase } from "@/lib/forms";

/**
 * Guards a staff page that exists in both the Super Admin and Manager
 * portals. Super Admins hold every permission; managers need the one named.
 */
export async function requireStaffPage(base: StaffBase, permission?: string): Promise<Access> {
  const access = await requirePortal(base === "/admin" ? "admin" : "manager");
  if (permission && !can(access, permission)) notFound();
  return access;
}

export interface StaffPageProps {
  access: Access;
  base: StaffBase;
}
