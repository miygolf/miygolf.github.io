import type { Metadata } from "next";
import { PageHead } from "@/components/data/table";
import { ImportPortal } from "@/components/form/import-portal";
import { requireAccess } from "@/lib/auth/session";
import { coaches, db, myCoach, people, rows } from "@/lib/data";
import { today } from "@/lib/dates";
export const metadata: Metadata = { title: "Import from MIY portal" };
export default async function Import() {
  const a = await requireAccess("coaching.manage"), d = await db();
  const [co, mine, here, pk] = await Promise.all([coaches(), myCoach(a.userId), people(), rows(d.from("coaching_packages").select("package_name, price, session_count"))]);
  return <><PageHead title="Import from MIY portal" sub="Bring your students and package prices here. No money is posted." back={{ href: "/coaching?tab=students", label: "Students" }} />
    <ImportPortal coaches={co} coach={mine} people={here} packages={pk.map((p) => ({ name: p.package_name as string, price: String(p.price), lessons: Number(p.session_count) }))} today={today()} /></>;
}
