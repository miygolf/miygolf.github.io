import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";
/** For an uptime monitor: is the app running and can it reach its database? No details are given. */
export async function GET() {
  const admin = createAdminClient();
  const ok = admin ? !(await admin.from("permissions").select("id", { head: true, count: "exact" }).abortSignal(AbortSignal.timeout(5000))).error : false;
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
