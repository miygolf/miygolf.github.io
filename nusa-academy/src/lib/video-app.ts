import "server-only";
import { cache } from "react";
import type { NavItem } from "@/lib/auth/portals";
import { createClient } from "@/lib/supabase/server";
import { VIDEO_APP_URL } from "@/features/settings/constants";

/**
 * The academy's outside video app (Settings → Swing videos), as a menu item.
 * Null unless a valid https link is set. Public setting, read as the signed-in user.
 */
export const videoAppNavItem = cache(async (): Promise<NavItem | null> => {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("system_settings").select("key, value").in("key", ["videos.app_name", "videos.app_url"]);
    const get = (k: string) => {
      const v = data?.find((r) => r.key === k)?.value;
      return typeof v === "string" ? v.trim() : "";
    };
    const url = get("videos.app_url");
    if (!url || !VIDEO_APP_URL.test(url)) return null;
    return { href: url, label: get("videos.app_name") || "Video app", icon: "video", external: true };
  } catch {
    return null;
  }
});
