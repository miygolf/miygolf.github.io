import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { BRAND } from "@/lib/brand";
import { createAdminClient } from "@/lib/supabase/admin";

/** Shown only if the academy.name setting cannot be read. */
export const DEFAULT_ACADEMY_NAME = BRAND.defaultName;
export const ACADEMY_NAME_TAG = "academy-name";

/**
 * The academy's display name from Settings (academy.name, a public setting).
 * Read with the server-only client because signed-out pages (login, sign-up,
 * landing) also show it; only this one public value leaves the server.
 * Cached for 5 minutes and refreshed at once when Settings are saved.
 */
const readName = unstable_cache(
  async () => {
    const admin = createAdminClient();
    if (!admin) return DEFAULT_ACADEMY_NAME;
    const { data } = await admin.from("system_settings").select("value").eq("key", "academy.name").maybeSingle();
    const v = typeof data?.value === "string" ? data.value.trim() : "";
    return v || DEFAULT_ACADEMY_NAME;
  },
  ["academy-name"],
  { revalidate: 300, tags: [ACADEMY_NAME_TAG] },
);

export const academyName = cache(async (): Promise<string> => {
  try {
    return await readName();
  } catch {
    return DEFAULT_ACADEMY_NAME;
  }
});

/** "NUSA Golf Academy" → { mark: "NUSA", line: "Golf Academy" }; "Nusa" → { mark: "NUSA", line: "" }. */
export function splitName(name: string): { mark: string; line: string } {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return { mark: first.toUpperCase(), line: rest.join(" ") };
}
