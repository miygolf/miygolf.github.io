import "server-only";
import { getAccess } from "@/lib/auth/session";
import type { Access } from "@/lib/auth/access";
import { allow } from "@/lib/auth/rate-limit";
export async function requireApi(action: string, limit: number): Promise<Access | Response> {
  const a = await getAccess(); if (!a) return new Response("Sign in first", { status: 401 });
  if (!(await allow({ action, limit, windowSeconds: 60, subject: a.userId }))) return new Response("Too many requests. Wait a minute.", { status: 429 });
  return a;
}
