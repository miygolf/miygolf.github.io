import { NextResponse } from "next/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Liveness + a cheap reachability check of the auth service, for uptime monitors.
 * Returns only yes/no facts: no versions, hostnames, keys or error text.
 */
export async function GET() {
  let auth: "up" | "down" | "unconfigured" = "unconfigured";
  if (isSupabaseConfigured) {
    try {
      const r = await fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(3000), cache: "no-store" });
      auth = r.ok ? "up" : "down";
    } catch {
      auth = "down";
    }
  }
  const ok = auth === "up";
  return NextResponse.json({ ok, auth }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
