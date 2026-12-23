"use server";
import { revalidatePath, updateTag } from "next/cache";
import { SITE_TAG } from "@/features/site/tag";
import { ACADEMY_NAME_TAG } from "@/lib/academy";
import { requirePermission } from "@/lib/auth/access";
import { echo, friendlyError, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { LIMITS, LOCKED, OPTIONAL_TEXT, VIDEO_APP_URL, websiteValue } from "./constants";

/**
 * Saves one group of settings. Each value keeps its type (the database
 * refuses a type change); numbers are range-checked here as well.
 */
export async function saveSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("settings.manage");
    const keys = fd.getAll("keys").filter((k): k is string => typeof k === "string" && /^[a-z][a-z0-9_.]{1,60}$/.test(k));
    const supabase = await createClient();
    const { data: current, error: readError } = await supabase.from("system_settings").select("key, value").in("key", keys);
    if (readError) return { ok: false, error: friendlyError(readError) };

    const changes: { key: string; value: unknown }[] = [];
    for (const row of current ?? []) {
      if (LOCKED.has(row.key)) continue;
      const raw = fd.get(`v_${row.key}`);
      let value: unknown;
      if (typeof row.value === "boolean") {
        value = raw === "on";
      } else if (typeof row.value === "number") {
        const n = Number(raw);
        if (raw === null || raw === "" || !Number.isFinite(n)) return { ok: false, error: `${row.key}: enter a number.`, values: echo(fd) };
        const [min, max] = LIMITS[row.key] ?? [0, 1_000_000];
        if (n < min || n > max) return { ok: false, error: `${row.key}: must be between ${min} and ${max}.`, values: echo(fd) };
        value = n;
      } else {
        const t = typeof raw === "string" ? raw.trim() : "";
        const optional = OPTIONAL_TEXT[row.key];
        if (optional) {
          if (t.length > optional.max) return { ok: false, error: `${row.key}: up to ${optional.max} characters.`, values: echo(fd) };
        } else if (!t || t.length > 120) {
          return { ok: false, error: `${row.key}: enter a value (up to 120 characters).`, values: echo(fd) };
        }
        if (row.key === "videos.app_url" && t && !VIDEO_APP_URL.test(t)) {
          return { ok: false, error: "Video app link: enter a full https:// address, for example https://app.coachnow.io", values: echo(fd) };
        }
        if (row.key.startsWith("website.") && t) {
          const r = websiteValue(row.key, t);
          if ("error" in r) return { ok: false, error: r.error, values: echo(fd) };
          value = r.value;
        } else {
          value = t;
        }
      }
      if (JSON.stringify(value) !== JSON.stringify(row.value)) changes.push({ key: row.key, value });
    }
    if (changes.length === 0) return { ok: true, message: "No changes." };
    for (const c of changes) {
      const { error } = await supabase.from("system_settings").update({ value: c.value }).eq("key", c.key);
      if (error) return { ok: false, error: `${c.key}: ${friendlyError(error)}`, values: echo(fd) };
    }
    if (changes.some((c) => c.key === "academy.name")) updateTag(ACADEMY_NAME_TAG);
    updateTag(SITE_TAG);
    revalidatePath("/", "layout");
    return { ok: true, message: `Saved ${changes.length} setting${changes.length === 1 ? "" : "s"}.` };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
