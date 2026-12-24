import type { Metadata } from "next";
import { DataTable, PageHead } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, rows, rpc } from "@/lib/data";
import { today } from "@/lib/dates";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Banking" };
export default async function Banking() {
  const a = await requireAccess("banking.view"), d = await db();
  const [acc, open] = await Promise.all([rows(d.from("bank_accounts").select("*").order("is_active", { ascending: false }).order("created_at")), rows(d.from("bank_transactions").select("bank_account_id").eq("reconciliation_status", "unmatched"))]);
  const sums = await Promise.all(acc.map((x) => rpc("reconciliation_preview", { p_business: a.businessId, p_bank: x.id, p_end: today() })));
  const bal = (id: string) => sums[acc.findIndex((x) => x.id === id)]?.ledger_balance ?? 0, un = (id: string) => open.filter((x) => x.bank_account_id === id).length;
  const f: Field[] = [{ name: "account_name", label: "Name in this portal", required: true, placeholder: "Maybank business" }, { name: "kind", label: "Type", type: "select", required: true, options: [{ value: "bank", label: "Bank account" }, { value: "ewallet", label: "E-wallet" }, { value: "cash", label: "Cash" }] }, { name: "bank_name", label: "Bank", half: true }, { name: "account_number", label: "Account number", half: true, hint: "Only the last 4 digits are kept" }, { name: "opening_balance", label: "Balance when you start (RM)", type: "money", half: true }, { name: "opening_date", label: "On date", type: "date", half: true }];
  const pay = acc.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.account_name }));
  return (
    <>
      <PageHead title="Banking" sub="Accounts, statements and reconciliation">
        {can(a, "banking.manage") && <FormDialog op="save_bank_account" title="New account" button="Add account" fields={f} initial={{ kind: "bank", opening_date: today() }} fixed={{ is_active: true }} />}
        {can(a, "transactions.create") && pay.length > 1 && <FormDialog op="record_transaction" title="Transfer between accounts" button="Transfer" variant="outline" submit="Transfer" fixed={{ type: "transfer" }} initial={{ date: today(), bank_account_id: pay[0]!.value, to_bank_account_id: pay[1]!.value }} fields={[{ name: "bank_account_id", label: "From", type: "select", options: pay, required: true, half: true }, { name: "to_bank_account_id", label: "To", type: "select", options: pay, required: true, half: true }, { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true }, { name: "fee", label: "Bank fee (RM)", type: "money", half: true }, { name: "date", label: "Date", type: "date", required: true }, { name: "reference", label: "Reference" }]} />}
      </PageHead>
      <DataTable label="Accounts" rows={acc} id={(r) => r.id} href={(r) => `/banking/${r.id}`} cols={[{ label: "Account", cell: (r) => r.account_name, on: "title" }, { label: "Details", cell: (r) => [words(r.kind), r.bank_name, r.account_number_masked].filter(Boolean).join(" · "), on: "sub" }, { label: "Statement", cell: (r) => (un(r.id) ? <Status value="unmatched" label={`${un(r.id)} to match`} /> : !r.is_active ? <Status value="inactive" /> : "") }, { label: "Balance", cell: (r) => rm(bal(r.id)), num: true, on: "value" }]} />
    </>
  );
}
