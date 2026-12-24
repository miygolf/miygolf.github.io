import type { Metadata } from "next";
import { PasswordForm } from "@/components/form/auth-forms";
import { getUserId } from "@/lib/auth/session";
import { redirect } from "next/navigation";
export const metadata: Metadata = { title: "Choose a password" };
export default async function Reset() {
  if (!(await getUserId())) redirect("/login?error=link");
  return <><h1 className="mb-5 text-xl font-semibold">Choose your password</h1><PasswordForm /></>;
}
