import type { Metadata } from "next";
import { LinesForm } from "@/components/form/lines-form";
import { PageHead } from "@/components/data/table";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { customers, db, one, payChoices, type Search } from "@/lib/data";
import { today } from "@/lib/dates";
export const metadata: Metadata = { title: "Coaching invoice" };
export default async function NewInvoice({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("sales.create", "coaching.manage"), sp = await searchParams;
  const [c, pay, s] = await Promise.all([customers(), payChoices(a), one((await db()).from("business_settings").select("invoice_due_days, sst_registered").single())]);
  return <><PageHead title="Coaching invoice" sub="For a programme, clinic or other service that is earned now. Lesson packages are sold from the student's page, so unused lessons are not counted as income." back={{ href: "/invoices", label: "Invoices" }} /><LinesForm kind="service" parties={c} party={sp.customer} pay={pay} canPay={can(a, "payments.record", "coaching.payments")} canAddParty={can(a, "customers.manage")} today={today()} dueDays={s.invoice_due_days} sst={s.sst_registered} /></>;
}
