import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHead, Section } from "@/components/data/table";
import { requireAccess } from "@/lib/auth/session";
import { reportsFor } from "@/lib/reports";
export const metadata: Metadata = { title: "Reports" };
export default async function Reports() {
  const a = await requireAccess("reports.view", "coaching.view", "inventory.view", "tax.view"), list = reportsFor(a);
  return <><PageHead title="Reports" sub="Worked out from posted transactions each time you open them" />{[...new Set(list.map((r) => r.group))].map((g) => <Section key={g} title={g} className="first-of-type:mt-0"><ul className="divide-y overflow-hidden rounded-xl border bg-card">{list.filter((r) => r.group === g).map((r) => <li key={r.slug}><Link href={`/reports/${r.slug}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-muted"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{r.title}</span><span className="block text-xs text-muted-foreground">{r.about}</span></span><ChevronRight className="size-4 text-muted-foreground" aria-hidden /></Link></li>)}</ul></Section>)}</>;
}
