import Link from "next/link";
import { BadgeCheck, CalendarCheck, CheckCircle2, ChevronRight, ClipboardCheck, FileQuestion, GraduationCap, HandCoins, Landmark, Link2, Paperclip, ReceiptText, Repeat, Settings, type LucideIcon } from "lucide-react";
import { can, type Access } from "@/lib/auth/access";
import type { Row } from "@/lib/data";
import { day, monthName, today } from "@/lib/dates";
import { rm } from "@/lib/money";
import { cn } from "@/lib/utils";
import { BillButtons } from "./regular";

interface Item { key: string; icon: LucideIcon; text: string; note?: string; href?: string; now?: boolean; extra?: React.ReactNode }
const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
/** What needs a person today, the urgent things first. Each part is sent by the database only to people who may do it. */
export function ToDo({ a, t, expenses, journals, linked }: { a: Access; t: Row | null; expenses: number; journals: number; linked: boolean }) {
  const list: Item[] = [], set = (t?.setup ?? {}) as Row, bills = (t?.regular ?? []) as Row[], renew = (t?.renew ?? []) as Row[];
  if (t?.link > 0) list.push({ key: "link", icon: Link2, now: true, text: `${n(t!.link, "record", "records")} from MIY portal to check`, note: "They are not in the books until you answer", href: "/coaching/link" });
  if (set.opening) list.push({ key: "opening", icon: Link2, now: true, text: "Bring in your opening balances", note: "Lessons still to give and money still owed from before", href: "/coaching/link" });
  if (t?.overdue?.invoices > 0) list.push({ key: "overdue", icon: HandCoins, now: true, text: `${rm(t!.overdue.total)} is overdue`, note: `${n(t!.overdue.customers, "customer", "customers")}, up to ${n(t!.overdue.days, "day", "days")} late. Send a reminder`, href: "/owed" });
  for (const b of bills.slice(0, 3)) list.push({ key: b.id, icon: Repeat, now: b.due <= today(), text: `${b.name}: ${rm(b.amount)}`, note: `${b.due < today() ? "Was due" : b.due === today() ? "Due today," : "Due"} ${day(b.due)}`, extra: <BillButtons b={b as { id: string; name: string; amount: number; due: string }} /> });
  if (bills.length > 3) list.push({ key: "more-bills", icon: Repeat, text: `${bills.length - 3} more regular bills`, href: "/expenses/regular" });
  if (t?.bills?.n > 0) list.push({ key: "bills", icon: ReceiptText, now: t!.bills.late > 0, text: `Pay ${n(t!.bills.n, "bill", "bills")}: ${rm(t!.bills.total)}`, note: t!.bills.late > 0 ? `${n(t!.bills.late, "is", "are")} already late` : "Due within 7 days", href: can(a, "reports.view") ? "/reports/payables" : "/expenses?status=unpaid" });
  if (expenses > 0) list.push({ key: "approve", icon: BadgeCheck, now: true, text: `${n(expenses, "expense", "expenses")} to approve`, href: "/expenses?status=pending" });
  if (journals > 0) list.push({ key: "journals", icon: BadgeCheck, now: true, text: `${n(journals, "journal", "journals")} to approve`, href: "/accounting?tab=journals" });
  if (t?.lessons > 0) list.push({ key: "lessons", icon: ClipboardCheck, now: true, text: `Mark ${n(t!.lessons, "past lesson", "past lessons")} as done`, note: linked ? "Do this in MIY portal. It arrives here by itself" : "A lesson counts as income when it is marked", href: linked ? "/coaching/link" : "/coaching" });
  if (renew.length) list.push({ key: "renew", icon: GraduationCap, text: `${n(renew.length, "student", "students")} to offer a new package`, note: `${renew.slice(0, 3).map((r) => r.name).join(", ")}${renew.length > 3 ? ` and ${renew.length - 3} more` : ""}`, href: renew.length === 1 ? `/coaching/students/${renew[0]!.id}` : "/coaching?tab=packages" });
  if (t?.quotes > 0) list.push({ key: "quotes", icon: FileQuestion, text: `${n(t!.quotes, "quotation has", "quotations have")} no answer yet`, note: "Ask if they still want it", href: "/sales?status=quotation" });
  if (t?.close) list.push({ key: "close", icon: CalendarCheck, text: `Finish ${monthName(t!.close)}`, note: "A short checklist, then close the month", href: `/month-end?m=${t!.close}` });
  if (t?.bank > 0) list.push({ key: "bank", icon: Landmark, text: `${n(t!.bank, "bank line", "bank lines")} to match`, href: "/banking" });
  if (t?.receipts > 0) list.push({ key: "receipts", icon: Paperclip, text: `${n(t!.receipts, "expense has", "expenses have")} no receipt`, note: "Your tax agent will ask for them", href: "/expenses?status=no_receipt" });
  if (set.bank) list.push({ key: "bank-account", icon: Settings, text: "Add your business bank account", href: "/banking" });
  if (set.pay) list.push({ key: "pay", icon: Settings, text: "Add how customers can pay you", note: "It is printed on invoices and put into reminders", href: "/settings?tab=documents" });
  if (!t && !list.length) return null;
  if (!list.length) return <p className="mb-4 flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 text-sm"><CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />Nothing needs you right now.</p>;
  list.sort((x, y) => Number(!!y.now) - Number(!!x.now)); const now = list.filter((i) => i.now).length, first = list.slice(0, 5), rest = list.slice(5);
  const row = (i: Item) => { const body = <><span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", i.now ? "bg-warn-bg text-warn-fg" : "bg-secondary text-secondary-foreground")}><i.icon className="size-[1.125rem]" aria-hidden /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium [overflow-wrap:anywhere]">{i.text}</span>{i.note && <span className="block text-xs text-muted-foreground">{i.note}</span>}</span></>;
    return <li key={i.key} data-todo={i.key}>{i.href ? <Link href={i.href} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-muted">{body}<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /></Link> : <div className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-2.5">{body}<span className="flex w-full gap-2 pl-12 sm:w-auto sm:pl-0">{i.extra}</span></div>}</li>; };
  return (
    <section aria-label="To do" className="mb-5 overflow-hidden rounded-xl border bg-card">
      <h2 className="flex items-center justify-between border-b px-4 py-2.5 text-sm font-semibold">To do{now > 0 && <span className="text-xs font-medium text-muted-foreground">{now} for today</span>}</h2>
      <ul className="divide-y">{first.map(row)}</ul>
      {rest.length > 0 && <details className="group border-t"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-center text-sm font-medium text-primary group-open:hidden">Show {rest.length} more</summary><ul className="divide-y">{rest.map(row)}</ul></details>}
    </section>
  );
}
