import type { Metadata } from "next";
import { PageHead } from "@/components/data/table";
import { JournalForm } from "@/components/form/journal-form";
import { requireAccess } from "@/lib/auth/session";
import { activityOptions, db, rows } from "@/lib/data";
import { today } from "@/lib/dates";
export const metadata: Metadata = { title: "New journal" };
export default async function NewJournal() {
  await requireAccess("journals.create");
  const [acc, acts] = await Promise.all([rows((await db()).from("accounts").select("id, account_code, account_name").eq("is_active", true).eq("is_control", false).order("account_code")), activityOptions()]);
  return <><PageHead title="New journal" sub="For corrections and year-end entries. Customer, supplier and stock accounts are kept by their own pages." back={{ href: "/accounting?tab=journals", label: "Journals" }} /><JournalForm accounts={acc.map((x) => ({ value: x.id, label: `${x.account_code} ${x.account_name}` }))} activities={acts} today={today()} /></>;
}
