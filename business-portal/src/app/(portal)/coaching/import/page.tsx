import type { Metadata } from "next";
import { PageHead } from "@/components/data/table";
import { ImportPortal } from "@/components/form/import-portal";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { coaches, db, myCoach, one, people, rows } from "@/lib/data";
import { today } from "@/lib/dates";
import { startDay } from "@/lib/miy-portal";
export const metadata: Metadata = { title: "Import from MIY portal" };
export default async function Import() {
  const a = await requireAccess("coaching.manage"), d = await db();
  const [co, mine, here, pk, biz, refs] = await Promise.all([coaches(), myCoach(a.userId), people(), rows(d.from("coaching_packages").select("package_name, price, session_count")), one(d.from("businesses").select("financial_year_start").single()),
    d.from("invoices").select("opening_ref").not("opening_ref", "is", null).neq("status", "void").limit(5000)]);
  // null = this person may not post them, or the database has not had this update yet
  const added = refs.error || !can(a, "journals.approve") ? null : (refs.data as unknown as { opening_ref: string }[]).map((x) => x.opening_ref), now = today();
  return <><PageHead title="Import from MIY portal" sub="Bring your students and package prices here. Adding them posts no money." back={{ href: "/coaching?tab=students", label: "Students" }} />
    <ImportPortal coaches={co} coach={mine} people={here} packages={pk.map((p) => ({ name: p.package_name as string, price: String(p.price), lessons: Number(p.session_count) }))} today={now} start={startDay(now, Number(biz.financial_year_start))} added={added} /></>;
}
