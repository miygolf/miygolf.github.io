import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileSpreadsheet, FileText } from "lucide-react";
import { Filters } from "@/components/data/filters";
import { ReportSection } from "@/components/data/report-view";
import { PageHead } from "@/components/data/table";
import { DocButtons } from "@/components/form/share";
import { buttonVariants } from "@/components/ui/button";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { activityOptions, db, rows, type Search } from "@/lib/data";
import { REPORTS, buildReport } from "@/lib/reports";
import { period } from "@/lib/dates";
type P = { params: Promise<{ slug: string }>; searchParams: Search };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { slug } = await params; return { title: REPORTS.find((r) => r.slug === slug)?.title ?? "Report" }; }
export default async function ReportPage({ params, searchParams }: P) {
  const a = await requireAccess(), { slug } = await params, sp = await searchParams, def = REPORTS.find((r) => r.slug === slug); if (!def) notFound();
  const r = await buildReport(a, slug, sp); if (!r) notFound();
  const accs = slug === "general-ledger" ? await rows((await db()).from("accounts").select("id, account_code, account_name").order("account_code")) : [];
  const q = new URLSearchParams(Object.entries({ p: sp.p, from: r.from, to: r.to, activity: sp.activity, account: sp.account, by: sp.by, cmp: sp.cmp }).filter((x): x is [string, string] => !!x[1]));
  const url = (f: string) => `/api/export/${slug}?${q}&format=${f}`, p = def.mode === "range" ? period(sp.p ?? "month", sp.from, sp.to).period : undefined;
  return (
    <>
      <PageHead title={r.title} sub={[r.when, r.scope].filter(Boolean).join(" · ")} back={{ href: "/reports", label: "Reports" }}>{can(a, "reports.export") && <><DocButtons url={url("pdf")} file={`${r.title}.pdf`} text={`${r.title}, ${r.when}`} /><a className={buttonVariants({ variant: "outline" })} href={url("xlsx")}><FileSpreadsheet aria-hidden /> Excel</a><a className={buttonVariants({ variant: "outline" })} href={url("csv")}><FileText aria-hidden /> CSV</a></>}</PageHead>
      {(def.mode !== "now" || def.activity) && <Filters key={slug} period={p} from={r.from} to={r.to} asOf={def.mode === "at" ? r.to : undefined} selects={[...(slug === "profit-loss" ? [{ name: "cmp", label: "Compare", all: "No comparison", options: [["before", "Period before"], ["year", "A year ago"]] as [string, string][] }] : []), ...(slug === "general-ledger" ? [{ name: "account", label: "Account", options: accs.map((x) => [x.id, `${x.account_code} ${x.account_name}`] as [string, string]) }] : []), ...(slug === "coaching" ? [{ name: "by", label: "Group by", all: "By month", options: [["coach", "By coach"], ["student", "By student"], ["location", "By location"], ["lesson_type", "By type"]] as [string, string][] }] : []), ...(def.activity ? [{ name: "activity", label: "Activity", all: "All activities", options: (await activityOptions()).map((o) => [o.value, o.label] as [string, string]) }] : [])]} />}
      {r.sections.map((s, i) => <ReportSection key={i} s={s} />)}
      {r.notes.length > 0 && <div className="mt-4 space-y-1 text-xs text-muted-foreground">{r.notes.map((n) => <p key={n}>{n}</p>)}</div>}
    </>
  );
}
