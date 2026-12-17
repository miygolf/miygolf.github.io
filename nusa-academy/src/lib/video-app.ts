import "server-only";
import { cache } from "react";
import { PORTALS, type NavItem, type PortalKey } from "@/lib/auth/portals";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { VIDEO_APP_URL } from "@/features/settings/constants";

/** One link to the outside swing-video app, and the coaches it belongs to (none: the academy's link). */
export type VideoAppLink = { url: string; name: string; coaches: string[] };

const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const valid = (url: string) => Boolean(url) && VIDEO_APP_URL.test(url);

/** The academy-wide link (Settings → Swing videos), or null. Public setting, read as the signed-in user. */
export const academyVideoApp = cache(async (): Promise<{ url: string; name: string } | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("system_settings").select("key, value").in("key", ["videos.app_name", "videos.app_url"]);
  const get = (k: string) => clean(data?.find((r) => r.key === k)?.value);
  const url = get("videos.app_url");
  return valid(url) ? { url, name: get("videos.app_name") || "Video app" } : null;
});

type CoachLink = { id: string; display_name: string; video_app_name: string | null; video_app_url: string | null };

/**
 * The video app links this person should see:
 * - a coach: their own profile link, else the academy's;
 * - a student or parent: the profile link of each coach assigned to them (or their
 *   children), primary coach first, using the academy's link for a coach with none;
 *   with no coach assigned, the academy's link.
 * Links are read as the signed-in user, so row-level security applies.
 */
export const videoAppLinks = cache(async (access: Access, portal: PortalKey): Promise<VideoAppLink[]> => {
  try {
    const supabase = await createClient();
    // The academy's link is read alongside the queries below, not before them.
    const academyP = academyVideoApp();
    academyP.catch(() => {}); // awaited below; a failure still lands in the catch at the end
    const only = (a: Awaited<typeof academyP>) => (a ? [{ ...a, coaches: [] as string[] }] : []);

    if (portal === "coach") {
      if (!access.coach_id) return only(await academyP);
      const [academy, { data }] = await Promise.all([
        academyP,
        supabase.from("coaches").select("display_name, video_app_name, video_app_url").eq("id", access.coach_id).maybeSingle(),
      ]);
      const academyOnly = only(academy);
      const url = clean(data?.video_app_url);
      if (!data || !valid(url)) return academyOnly;
      return [{ url, name: clean(data.video_app_name) || academy?.name || "Video app", coaches: [data.display_name] }];
    }

    let studentIds: string[] = [];
    if (portal === "student" && access.student_id) studentIds = [access.student_id];
    if (portal === "parent" && access.parent_id) {
      const { data } = await supabase.from("parent_students").select("student_id").eq("parent_id", access.parent_id);
      studentIds = (data ?? []).map((r) => r.student_id as string);
    }
    if (studentIds.length === 0) return only(await academyP);

    const [academy, { data }] = await Promise.all([
      academyP,
      supabase
        .from("student_coaches")
        .select("is_primary, coaches(id, display_name, video_app_name, video_app_url, is_active)")
        .in("student_id", studentIds)
        .order("is_primary", { ascending: false }),
    ]);
    const academyOnly = only(academy);
    const coaches = new Map<string, CoachLink>();
    for (const row of (data ?? []) as unknown as { coaches: (CoachLink & { is_active: boolean }) | null }[]) {
      if (row.coaches?.is_active && !coaches.has(row.coaches.id)) coaches.set(row.coaches.id, row.coaches);
    }
    if (coaches.size === 0) return academyOnly;

    // One entry per link: two coaches on the academy's link share it.
    const links = new Map<string, VideoAppLink>();
    for (const c of coaches.values()) {
      const own = clean(c.video_app_url);
      const link = valid(own) ? { url: own, name: clean(c.video_app_name) || academy?.name || "Video app" } : academy;
      if (!link) continue;
      const entry = links.get(link.url) ?? { ...link, coaches: [] };
      entry.coaches.push(c.display_name);
      links.set(link.url, entry);
    }
    return [...links.values()];
  } catch {
    return [];
  }
});

/** The menu tab: straight to the app when there is one link, else a page listing them. Null: no tab. */
export async function videoAppNavItem(access: Access, portal: PortalKey): Promise<NavItem | null> {
  const links = await videoAppLinks(access, portal);
  if (links.length === 0) return null;
  if (links.length === 1) return { href: links[0]!.url, label: links[0]!.name, icon: "video", external: true };
  const names = new Set(links.map((l) => l.name));
  return { href: `${PORTALS[portal].basePath}/video-app`, label: names.size === 1 ? [...names][0]! : "Video apps", icon: "video" };
}
