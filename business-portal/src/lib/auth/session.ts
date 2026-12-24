import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { can, type Access, type Role } from "./access";

export const getUserId = cache(async (): Promise<string | null> => {
  if (!isSupabaseConfigured) return null;
  const { data } = await (await createClient()).auth.getClaims(); // checks the token signature
  return data?.claims?.sub ?? null;
});

/** Read fresh from the database on every request, so switching someone off works at once. */
export const getAccess = cache(async (): Promise<Access | null> => {
  const uid = await getUserId();
  if (!uid) return null;
  const db = await createClient();
  const [{ data, error }, { data: me }] = await Promise.all([db.rpc("my_access"), db.from("profiles").select("full_name, email").eq("id", uid).maybeSingle()]);
  if (error) throw new Error(`my_access: ${error.code}`);
  const b = (data as { business_id: string; legal_name: string; trade_name: string | null; logo_path: string | null; role: Role; member_id: string; permissions: string[] }[])[0];
  if (!b) return null;
  return { userId: uid, businessId: b.business_id, name: b.trade_name || b.legal_name, logoPath: b.logo_path, role: b.role, memberId: b.member_id, permissions: b.permissions, fullName: me?.full_name || me?.email || "", email: me?.email ?? "" };
});

/** For pages. With permissions: the person needs at least one of them. */
export async function requireAccess(...any: string[]): Promise<Access> {
  const a = await getAccess();
  if (!a) redirect((await getUserId()) ? "/no-access" : "/login");
  if (any.length && !can(a, ...any)) redirect("/no-access?page=1");
  return a;
}
