import "server-only";
import { friendlyDbError } from "@/lib/domain";
import type { ActionResult } from "@/lib/auth/schemas";

const GENERIC = friendlyDbError(undefined);
type Rpc<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;

/**
 * Runs a database function and turns its outcome into an ActionResult.
 * Our functions raise "code: message"; anything else is logged (without data) and shown generically.
 */
export async function run<T>(where: string, call: Rpc<T>, success: string): Promise<ActionResult<T>> {
  const { data, error } = await call;
  if (error) {
    if (error.code === "42501") return { ok: false, error: "You are not allowed to do that." };
    const friendly = friendlyDbError(error.message);
    // Errors our own functions raise (P0001 / 22023 / P0002) carry a sentence meant for people.
    if (["P0001", "22023", "P0002"].includes(error.code ?? "")) {
      const own = /^[a-z_ ]+: (.+)$/.exec(error.message)?.[1];
      return { ok: false, error: friendly !== GENERIC && /^[a-z_]+:/.test(error.message) ? friendly : (own ?? friendly) };
    }
    console.error(`[bookings] ${where} failed`, { code: error.code });
    return { ok: false, error: friendly };
  }
  return { ok: true, message: success, data: data ?? undefined };
}
