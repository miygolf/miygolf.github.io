import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { SetupForm } from "@/components/form/auth-forms";
import { createAdminClient } from "@/lib/supabase/admin";
export const metadata: Metadata = { title: "First-time set-up" };
export const dynamic = "force-dynamic";
export default async function Setup() {
  const admin = process.env.SETUP_CODE ? createAdminClient() : null;
  if (admin) { const { count } = await admin.from("businesses").select("id", { count: "exact", head: true }); if (count) redirect("/login"); }
  return <><h1 className="text-xl font-semibold">Set up your business</h1><p className="mb-5 mt-1 text-sm text-muted-foreground">Done once. It creates the owner login, the chart of accounts and the standard coaching packages.</p>{admin ? <SetupForm /> : <Alert>Set-up is switched off. Add SETUP_CODE and SUPABASE_SECRET_KEY on the server, then open this page again.</Alert>}</>;
}
