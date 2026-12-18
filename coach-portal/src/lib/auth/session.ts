import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { COACH_HOME, canAccess, homePathFor, type AccountStatus, type UserRole } from "./routing";

export interface SessionProfile {
  id: string;
  role: UserRole;
  status: AccountStatus;
  fullName: string;
  email: string;
  avatarPath: string | null;
}

/**
 * The signed-in person's profile, read fresh from the database on every
 * request (so suspending someone takes effect immediately).
 * `getClaims` verifies the token signature; the DB row is the authority on role/status.
 */
export const getSessionProfile = cache(async (): Promise<SessionProfile | null> => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;
  const { data } = await supabase.from("profiles").select("id, role, status, full_name, email, avatar_path").eq("id", uid).maybeSingle();
  if (!data) return null;
  return { id: data.id, role: data.role, status: data.status, fullName: data.full_name, email: data.email, avatarPath: data.avatar_path };
});

/** Use in coach layouts/pages/actions. Anyone else is redirected. */
export async function requireCoach(): Promise<SessionProfile> {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  if (!canAccess(profile, "coach")) redirect(homePathFor(profile));
  return profile;
}

/** Use in client layouts/pages/actions. Pending, rejected and suspended clients are redirected. */
export async function requireActiveClient(): Promise<SessionProfile> {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  if (!canAccess(profile, "client")) redirect(homePathFor(profile));
  return profile;
}

/** For pages shown to signed-in people in any state (e.g. pending approval). */
export async function requireSignedIn(): Promise<SessionProfile> {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  return profile;
}

export { COACH_HOME };
