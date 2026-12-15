"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/auth/access";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export async function setRolePermission(role: string, permission: string, granted: boolean): Promise<{ ok: boolean; error?: string }> {
  const access = await requireAccess();
  if (!access.roles.includes("super_admin") && !access.roles.includes("owner")) {
    return { ok: false, error: "Only a Super Admin or the Owner can change permissions." };
  }
  const parsed = z
    .object({ role: z.enum(["manager", "coach", "student", "parent"]), permission: z.string().regex(/^[a-z_]+\.[a-z_]+$/), granted: z.boolean() })
    .safeParse({ role, permission, granted });
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_role_permission", {
    p_role_key: parsed.data.role,
    p_permission_key: parsed.data.permission,
    p_granted: parsed.data.granted,
  });
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/admin/access");
  return { ok: true };
}
