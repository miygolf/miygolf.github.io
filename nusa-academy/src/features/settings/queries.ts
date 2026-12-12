import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface SettingRow {
  key: string;
  value: unknown;
  description: string | null;
  is_public: boolean;
  updated_at: string;
  profiles: { full_name: string } | null;
}

export async function listSettings() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("system_settings")
    .select("key, value, description, is_public, updated_at, profiles!system_settings_updated_by_fkey(full_name)")
    .order("key");
  return { rows: (data ?? []) as unknown as SettingRow[], error: error?.message ?? null };
}
