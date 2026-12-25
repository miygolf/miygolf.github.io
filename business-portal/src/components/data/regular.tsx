import { FormDialog } from "@/components/form/form-dialog";
import type { Field, Option } from "@/components/form/fields";
import type { PayChoices } from "@/components/form/payments";
import type { Row } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { rm } from "@/lib/money";
import { EVERY } from "@/lib/plan";

export function billFields(c: { categories: Option[]; activities: Option[]; suppliers: Option[]; pay: PayChoices }, editing = false): Field[] {
  return [
    { name: "name", label: "What is it?", required: true, placeholder: "Range rent, phone, insurance" }, { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true, hint: "The usual amount" }, { name: "every_months", label: "How often?", type: "select", required: true, half: true, options: EVERY.map(([value, label]) => ({ value, label })) },
    { name: "next_due", label: "Next due", type: "date", required: true, half: true }, { name: "ends_on", label: "Last date", type: "date", half: true, hint: "Empty = no end" },
    { name: "category_id", label: "Category", type: "select", options: c.categories, required: true }, { name: "activity_id", label: "Activity", type: "select", options: c.activities, none: "Usual activity for this category" },
    { name: "pay", label: "How is it paid?", type: "select", required: true, options: [{ value: "bank", label: "From a business account" }, { value: "owner", label: "With the owner's own money" }, { value: "later", label: "On credit, paid later" }] },
    { name: "bank_account_id", label: "Account", type: "select", options: c.pay.accounts, required: true, when: ["pay", "bank"], half: true }, { name: "method", label: "Method", type: "select", options: c.pay.methods, required: true, when: ["pay", "bank"], half: true },
    { name: "supplier_id", label: "Supplier", type: "select", options: c.suppliers },
    ...(editing ? [{ name: "is_active", label: "Still running", type: "check" as const }] : []),
  ];
}
/** Record this time's bill, or skip it. Nothing is posted until someone presses Record. */
export function BillButtons({ b }: { b: Pick<Row, "id" | "name" | "amount" | "due"> }) {
  const amount = Number(b.amount).toFixed(2);
  return <><FormDialog op="record_regular_bill" title={b.name} button="Record" size="sm" submit="Record expense" description={`Due ${day(b.due)}, usually ${rm(b.amount)}. This makes one expense.`} fixed={{ id: b.id, due: b.due }} initial={{ amount, date: b.due < today() ? b.due : today() }} fields={[{ name: "amount", label: "Amount (RM)", type: "money", required: true, half: true }, { name: "date", label: "Date", type: "date", required: true, half: true }, { name: "reference", label: "Receipt no." }, { name: "receipt_path", label: "Receipt", type: "photo", upload: "receipt" }]} />
    <FormDialog op="record_regular_bill" title={`Skip ${b.name}?`} button="Skip" size="sm" variant="outline" submit="Skip this time" description={`Nothing is recorded for ${day(b.due)}. The bill comes back on its next date.`} fixed={{ id: b.id, due: b.due, skip: true }} /></>;
}
