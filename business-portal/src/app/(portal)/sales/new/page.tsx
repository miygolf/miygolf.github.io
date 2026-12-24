import type { Metadata } from "next";
import { LinesForm } from "@/components/form/lines-form";
import { PageHead } from "@/components/data/table";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { activityOptions, customers, db, one, payChoices, products, type Search } from "@/lib/data";
import { today } from "@/lib/dates";
export const metadata: Metadata = { title: "New sale" };
export default async function NewSale({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("sales.create"), sp = await searchParams;
  const [c, p, act, pay, s] = await Promise.all([customers(), products(), activityOptions(false), payChoices(a), one((await db()).from("business_settings").select("invoice_due_days, sst_registered").single())]);
  return <><PageHead title="New sale" back={{ href: "/sales", label: "Sales" }} /><LinesForm kind="sale" parties={c} party={sp.customer} products={p} activities={act} pay={pay} canPay={can(a, "payments.record")} canAddParty={can(a, "customers.manage")} today={today()} dueDays={s.invoice_due_days} sst={s.sst_registered} /></>;
}
