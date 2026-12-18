import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Signed URLs live one hour and are generated per request: never stored, never cached publicly. */
export const SIGNED_URL_SECONDS = 3600;

/** Batch-sign private files with the CALLER's client, so storage RLS decides what they may open. */
export async function signedUrls(supabase: SupabaseClient, bucket: string, paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(unique, SIGNED_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}
