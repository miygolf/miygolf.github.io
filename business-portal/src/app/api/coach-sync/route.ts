import { SITE_URL } from "@/lib/env";
import { allow } from "@/lib/auth/rate-limit";
import { getAccess } from "@/lib/auth/session";
import { runSync } from "@/lib/coach/sync";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Brings in what changed in the MIY coach portal. Owner only. It is a route and not an action, so that it never holds up a form. */
export async function POST(req: Request) {
  const from = req.headers.get("origin"), host = req.headers.get("host");
  if (!from || (new URL(from).host !== host && from !== SITE_URL)) return Response.json({ error: "Not allowed" }, { status: 403 });
  const a = await getAccess(); if (!a || a.role !== "owner") return Response.json({ error: "Not allowed" }, { status: 403 });
  if (!(await allow({ action: "coach-sync", limit: 40, windowSeconds: 600, subject: a.userId }))) return Response.json({ state: "busy" });
  const v = (await req.json().catch(() => ({}))) as { force?: boolean; all?: boolean };
  return Response.json(await runSync(a, { force: v.force === true, all: v.all === true }));
}
