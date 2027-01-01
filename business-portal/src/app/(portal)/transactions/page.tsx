import type { Metadata } from "next";
import { DataTable, PageHead, Pager } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { FormDialog } from "@/components/form/form-dialog";
import { Activity, Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { getLink } from "@/lib/coach/sync";
import { SIZE, activities, activityOptions, customers, db, like, pageOf, paged, payChoices, range, rows as list, type Search } from "@/lib/data";
import { day, period, today } from "@/lib/dates";
import { moneyFields, moneyInitial } from "@/lib/forms";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Transactions" };
const SOURCES: [string, string][] = [["invoice", "Invoices"], ["payment", "Payments"], ["expense", "Expenses"], ["purchase_receipt", "Goods received"], ["credit_note", "Credit notes"], ["owner_drawing", "Owner drawings"], ["owner_capital", "Owner capital"], ["transfer", "Transfers"], ["other_income", "Other income"], ["lesson", "Lessons earned"], ["stock_adjustment", "Stock adjustments"], ["bank_entry", "Bank statement entries"], ["manual", "Manual journals"], ["depreciation", "Depreciation"]];
export default async function Transactions({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("transactions.create", "accounting.view", "payments.record", "coaching.payments"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), d = await db();
  const ledger = can(a, "transactions.create", "accounting.view");
  const [acts, options, pay, cust, income] = await Promise.all([activities(), activityOptions(), payChoices(a), customers(), can(a, "transactions.create") ? list(d.from("accounts").select("id, account_name").eq("report_group", "other_income").eq("is_active", true).order("account_code")) : []]);
  const range_ = sp.p ? period(sp.p, sp.from, sp.to) : null;
  const act = sp.activity ? acts.find((x) => x.code === sp.activity)?.id : null;
  const own = can(a, "transactions.create"), linked = own && a.role === "owner" && !!(await getLink(a.businessId)).link?.session;
  let table;
  if (ledger) {
    let s = d.from("journal_entries").select("id, journal_number, transaction_date, description, source_type, total, status, reversal_of, business_activity_id", { count: "exact" }).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (range_) s = s.gte("transaction_date", range_.from).lte("transaction_date", range_.to);
    if (act) s = s.eq("business_activity_id", act);
    if (sp.source) s = s.eq("source_type", sp.source);
    if (q) s = s.or(`description.ilike.%${q}%,journal_number.ilike.%${q}%,reference.ilike.%${q}%`);
    const { rows, total } = await paged(s);
    table = <><DataTable label="Transactions" rows={rows} id={(r) => r.id} href={(r) => `/transactions/${r.id}`} empty="No transactions found." cols={[{ label: "Number", cell: (r) => r.journal_number, on: "none" }, { label: "Description", cell: (r) => r.description, on: "title" }, { label: "Type", cell: (r) => (r.reversal_of ? "Reversal" : words(r.source_type)), wide: true }, { label: "Date", cell: (r) => day(r.transaction_date) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.business_activity_id)?.code} /> }, { label: "Status", cell: (r) => (r.status === "posted" ? "" : <Status value={r.status} />) }, { label: "Amount", cell: (r) => rm(r.total), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/transactions" /></>;
  } else {
    let s = d.from("payments").select("id, payment_number, payment_date, amount, status, method, activity_id, customers(name), suppliers(name)", { count: "exact" }).order("payment_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (range_) s = s.gte("payment_date", range_.from).lte("payment_date", range_.to);
    if (act) s = s.eq("activity_id", act);
    if (q) s = s.or(`payment_number.ilike.%${q}%,reference.ilike.%${q}%`);
    const { rows, total } = await paged(s);
    table = <><DataTable label="Payments" rows={rows} id={(r) => r.id} href={(r) => `/payments/${r.id}`} empty="No payments yet." cols={[{ label: "Number", cell: (r) => r.payment_number, on: "sub" }, { label: "Who", cell: (r) => r.customers?.name ?? r.suppliers?.name ?? "", on: "title" }, { label: "Date", cell: (r) => day(r.payment_date) }, { label: "Method", cell: (r) => words(r.method) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> }, { label: "Status", cell: (r) => (r.status === "void" ? <Status value="void" /> : "") }, { label: "Amount", cell: (r) => rm(r.amount), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/transactions" /></>;
  }
  return (
    <>
      <PageHead title="Transactions" sub={ledger ? "Everything posted to the accounts" : "Payments you can see"}>
        {can(a, "payments.record", "coaching.payments") && <FormDialog op="receive_payment" title="Payment received" button="Payment received" openOn="payment" description="For an invoice, open that invoice instead. Money recorded here is kept as a deposit until you use it." fields={[{ name: "customer_id", label: "Customer", type: "select", options: cust, required: true }, { name: "activity_id", label: "Activity", type: "select", options: options.filter((o) => o.value !== "GEN" && (can(a, "payments.record") || o.value === "COACH")), required: true }, ...moneyFields(pay, "Into account"), { name: "notes", label: "Notes", type: "textarea" }]} initial={{ ...moneyInitial(pay, today()), activity_id: "COACH" }} />}
        {own && <FormDialog op="record_transaction" title="Owner money, transfer or income" button="Other money" variant="outline" openOn="transaction" draft="transaction" description={linked ? "Paid yourself? Record it in MIY portal under Money > My pay. It comes in here by itself, so do not add it here too." : undefined} initial={{ type: "drawing", date: today(), bank_account_id: pay.accounts[0]?.value ?? "", activity_id: "GEN", account_id: income[0]?.id ?? "" }} fields={[
          { name: "type", label: "What happened?", type: "select", required: true, options: [{ value: "drawing", label: "Owner took money out (drawing)" }, { value: "capital", label: "Owner put money in" }, { value: "transfer", label: "Transfer between accounts" }, { value: "income", label: "Other income" }, { value: "sst_payment", label: "SST paid to Customs" }] },
          { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true }, { name: "date", label: "Date", type: "date", required: true, half: true }, { name: "bank_account_id", label: "Account", type: "select", options: pay.accounts, required: true, hint: "For a transfer: the account the money leaves" },
          { name: "to_bank_account_id", label: "To account", type: "select", options: pay.accounts, required: true, when: ["type", "transfer"], half: true }, { name: "fee", label: "Bank fee (RM)", type: "money", when: ["type", "transfer"], half: true },
          { name: "account_id", label: "Kind of income", type: "select", options: income.map((x) => ({ value: x.id, label: x.account_name })), required: true, when: ["type", "income"] }, { name: "activity_id", label: "Activity", type: "select", options, required: true, when: ["type", "income"] }, { name: "description", label: "Description" }, { name: "reference", label: "Reference" }]} />}
      </PageHead>
      <Filters search="Description or number" period={sp.p ?? "all"} from={sp.from} to={sp.to} selects={[{ name: "activity", label: "Activity", all: "Every activity", options: options.map((o) => [o.value, o.label]) }, ...(ledger ? [{ name: "source", label: "Type", all: "Every type", options: SOURCES }] : [])]} />
      {table}
    </>
  );
}
