import type { Metadata } from "next";
import { LinesForm } from "@/components/form/lines-form";
import { PageHead } from "@/components/data/table";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, locations, one, payChoices, products, suppliers, type Search } from "@/lib/data";
import { today } from "@/lib/dates";
export const metadata: Metadata = { title: "New purchase" };
export default async function NewPurchase({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("purchases.create"), sp = await searchParams;
  const [c, p, l, pay, s] = await Promise.all([suppliers(), products(), locations(), payChoices(a), one((await db()).from("business_settings").select("invoice_due_days").single())]);
  return <><PageHead title="New purchase" sub="New stock from a supplier, or preloved clubs from a seller" back={{ href: "/purchases", label: "Purchases" }} /><LinesForm kind="purchase" parties={c} party={sp.supplier} products={p} places={l} pay={pay} canPay={can(a, "payments.record")} canAddParty={can(a, "suppliers.manage")} today={today()} dueDays={s.invoice_due_days} sst={false} /></>;
}
