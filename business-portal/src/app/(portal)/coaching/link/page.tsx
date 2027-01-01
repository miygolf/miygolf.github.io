import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHead, Section, Stat } from "@/components/data/table";
import { CheckItem, ConnectForm, Disconnect, SetupForm, UpdateNow, type Check } from "@/components/coach/link";
import { Alert } from "@/components/ui/alert";
import { requireAccess } from "@/lib/auth/session";
import { EXPENSES, WAYS } from "@/lib/coach/plan";
import { getLink } from "@/lib/coach/sync";
import { coaches, db, expenseCategories, rows } from "@/lib/data";
import { dateTime, day, today } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
export const metadata: Metadata = { title: "MIY portal link" };
export default async function CoachLink() {
  const a = await requireAccess("coaching.manage"); if (a.role !== "owner") redirect("/no-access?page=1");
  const { link, ready } = await getLink(a.businessId), head = <PageHead title="MIY portal link" sub="What you enter in MIY portal comes in here by itself: students, packages, lessons given, payments, expenses and what you pay yourself. Business costs of Nusa Planner (ticked, or toll, range fee, golf balls, equipment, green fee, fuel) come in too; one that is also in MIY portal comes in once. Nothing is changed in MIY portal or Planner." back={{ href: "/coaching", label: "Coaching" }} />;
  if (!ready) return <>{head}<Alert>The database needs its latest update first. Then the link can be made here.</Alert></>;
  if (!link?.session) return <>{head}{link && <Alert className="mb-4">{link.error ?? "The link is off. Sign in to start it again. Nothing is entered twice."}</Alert>}<ConnectForm email={link?.email} /></>;
  const admin = createAdminClient()!, [co, banks, cats, open, done] = await Promise.all([coaches(), rows((await db()).from("bank_accounts").select("id, account_name, kind").eq("is_active", true).order("account_name")), expenseCategories(),
    rows(admin.from("coach_units").select("unit, kind, label, message, state, data").eq("business_id", a.businessId).neq("state", "ok").order("updated_at").limit(200)), admin.from("coach_records").select("ref", { head: true, count: "exact" }).eq("business_id", a.businessId).neq("kind", "student").neq("kind", "size")]);
  const first = !link.expense_from, bank = banks.filter((b) => b.kind !== "cash"), cash = banks.find((b) => b.kind === "cash")?.id ?? "", main = bank.length === 1 ? (bank[0]!.id as string) : "";
  const now = first ? { coach_id: link.coach_id ?? "", expense_from: main, accounts: Object.fromEntries(WAYS.map((w) => [w, w === "Cash" ? cash : w === "Other" ? "" : main])), categories: Object.fromEntries(EXPENSES.map(([n, to]) => [n, cats.find((c) => c.label === to)?.value ?? ""])) } : { coach_id: link.coach_id ?? "", expense_from: link.expense_from, accounts: link.accounts, categories: link.categories };
  const checks = open.map((x) => ({ unit: x.unit, kind: x.kind, label: x.label, message: x.message, like: x.data?.like_id ? x.data.like : undefined, state: x.state })) as (Check & { state: string })[], ask = checks.filter((x) => x.state === "issue"), out = checks.filter((x) => x.state === "ignored"), began = today() >= link.start_date;
  const form = <SetupForm key={String(first)} first={first} coaches={co} banks={banks.map((b) => ({ value: b.id, label: b.account_name }))} cats={cats} ways={[...WAYS]} types={EXPENSES.map(([n]) => n)} now={now} />;
  if (first) return <>{head}<Alert variant="success" className="mb-4">Linked to {link.email}. Check these choices, then save.</Alert>{form}</>;
  return <>{head}
    {link.error && <Alert variant="error" className="mb-4">{link.error}</Alert>}
    {!began && <Alert className="mb-4">Your books here start on {day(link.start_date)}. Until then only students come in. Lessons, payments and expenses follow from that day.</Alert>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3"><Stat label="Records brought in" value={done.count ?? 0} /><Stat label="Please check" value={ask.length} tone={ask.length ? "bad" : undefined} /><Stat label="Still marked booked" value={link.late} note={link.late ? "Past lessons. Mark them as done in MIY portal" : undefined} /></div>
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2"><UpdateNow /><p className="text-sm text-muted-foreground">Last update: {link.ran_at ? dateTime(link.ran_at) : "not yet"}</p></div>
    {link.held > 0 && <Section title="Many changes at once"><Alert className="mb-3">{link.held} records that are already posted here were changed or deleted in MIY portal. Nothing was changed yet. If that is right, go on.</Alert><UpdateNow held={link.held} /></Section>}
    {ask.length > 0 && <Section title={`Please check (${ask.length})`}><ul className="divide-y rounded-xl border bg-card">{ask.map((c) => <CheckItem key={c.unit} c={c} />)}</ul></Section>}
    <Section title="Set-up"><details><summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">Coach, accounts and categories</summary><div className="mt-2">{form}</div></details></Section>
    {out.length > 0 && <Section title={`Left out (${out.length})`}><ul className="divide-y rounded-xl border bg-card">{out.map((c) => <CheckItem key={c.unit} c={c} left />)}</ul></Section>}
    <Section title="Sign-in"><p className="mb-3 text-sm text-muted-foreground">Signed in to MIY portal as {link.email}. Only you, the owner, can see this page.</p><Disconnect /></Section>
  </>;
}
