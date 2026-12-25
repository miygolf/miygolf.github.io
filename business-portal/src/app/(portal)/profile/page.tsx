import type { Metadata } from "next";
import { LookSetting } from "@/components/shell/look";
import { PageHead } from "@/components/data/table";
import { ProfileForm } from "@/components/form/team";
import { PasswordForm } from "@/components/form/auth-forms";
import { ROLE_NAMES } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, one } from "@/lib/data";
export const metadata: Metadata = { title: "Your profile" };
export default async function Profile() {
  const a = await requireAccess(), me = await one((await db()).from("profiles").select("full_name, phone, email").eq("id", a.userId).single());
  return <div className="max-w-xl"><PageHead title="Your profile" sub={`${me.email} · ${ROLE_NAMES[a.role]}`} /><ProfileForm name={me.full_name ?? ""} phone={me.phone ?? ""} /><section className="mt-7"><h2 className="mb-2.5 text-base font-semibold">How it looks on this device</h2><LookSetting /></section><section className="mt-7"><h2 className="mb-2.5 text-base font-semibold">Change your password</h2><div className="rounded-xl border bg-card p-4"><PasswordForm /></div></section></div>;
}
