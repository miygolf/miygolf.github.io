import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// Fallback when the service-role key is not configured (local development).
// Per-instance only, so production should set SUPABASE_SECRET_KEY to use the
// database-backed limiter, which is shared by every serverless instance.
const memory = new Map<string, { count: number; resetAt: number }>();

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

export interface Limit {
  /** Logical action name, e.g. "login". */
  action: string;
  limit: number;
  windowSeconds: number;
  /** Extra discriminator (e.g. the email being targeted). Hashed, never stored raw. */
  subject?: string;
}

/** Returns true when the request may proceed. Fails open only if the limiter itself is unavailable. */
export async function allow({ action, limit, windowSeconds, subject }: Limit): Promise<boolean> {
  const ip = await clientIp();
  const key = `${action}:${createHash("sha256").update(`${ip}|${subject ?? ""}`).digest("hex").slice(0, 32)}`;

  const admin = createAdminClient();
  if (admin) {
    const { data, error } = await admin.rpc("check_rate_limit", { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
    if (!error && typeof data === "boolean") return data;
    console.error("rate-limit rpc failed", error?.code);
  }

  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}
