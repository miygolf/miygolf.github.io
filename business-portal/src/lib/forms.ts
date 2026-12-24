// Field lists used on more than one page.
import type { Field, Option, Values } from "@/components/form/fields";
import type { PayChoices } from "@/components/form/payments";
import type { Row } from "@/lib/data";

const STATES = ["Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang", "Sabah", "Sarawak", "Selangor", "Terengganu", "Kuala Lumpur", "Labuan", "Putrajaya"].map((s) => ({ value: s, label: s }));
export const stateOptions = STATES;
export function contactFields(supplier = false): Field[] {
  return [
    { name: "name", label: "Name", required: true },
    ...(supplier ? [{ name: "supplier_type", label: "Type", type: "select", required: true, options: [{ value: "company", label: "Company" }, { value: "individual", label: "Individual seller" }] } as Field, { name: "contact_name", label: "Contact person" }] : []),
    { name: "phone", label: "Phone", type: "tel", half: true }, { name: "email", label: "Email", type: "email", half: true },
    { name: "address", label: "Address" }, { name: "city", label: "City", half: true }, { name: "postcode", label: "Postcode", half: true }, { name: "state", label: "State", type: "select", options: STATES },
    { name: "id_type", label: "ID type (for e-Invoice)", type: "select", options: [["NRIC", "NRIC"], ["BRN", "Business registration"], ["PASSPORT", "Passport"], ["ARMY", "Army ID"]].map(([value, label]) => ({ value: value!, label: label! })), half: true }, { name: "id_number", label: "ID number", half: true, hint: "Only if they want an e-Invoice" },
    { name: "tax_identification", label: "Tax number (TIN)", half: true }, { name: "sst_number", label: "SST number", half: true },
    ...(supplier ? [{ name: "products_supplied", label: "What they supply" }] : []),
    { name: "notes", label: "Notes", type: "textarea" as const }, { name: "is_active", label: "Active", type: "check" as const },
  ];
}
/** A database row as starting values for a form. */
export function initialFrom(row: Row, fields: Field[]): Values {
  return Object.fromEntries(fields.map((f) => { const v = row[f.name]; return [f.name, f.type === "check" ? !!v : v === null || v === undefined ? "" : f.type === "money" ? Number(v).toFixed(2) : f.type === "qty" || f.type === "int" ? String(Number(v)) : String(v)]; }));
}
export const moneyFields = (pay: PayChoices, into: string): Field[] => [
  { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true }, { name: "date", label: "Date", type: "date", required: true, half: true },
  { name: "method", label: "Method", type: "select", options: pay.methods, required: true, half: true }, { name: "bank_account_id", label: into, type: "select", options: pay.accounts, required: true, half: true }, { name: "reference", label: "Reference" },
];
export const moneyInitial = (pay: PayChoices, today: string, amount = ""): Values => ({ amount, date: today, method: pay.methods[0]?.value ?? "", bank_account_id: pay.accounts[0]?.value ?? "" });

export function expenseFields(c: { categories: Option[]; activities: Option[]; suppliers: Option[]; items: Option[]; pay: PayChoices }): Field[] {
  return [
    { name: "receipt_path", label: "Receipt", type: "photo", upload: "receipt" },
    { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true, hint: "Including tax" }, { name: "date", label: "Date", type: "date", required: true, half: true },
    { name: "description", label: "What was it for?", required: true }, { name: "category_id", label: "Category", type: "select", options: c.categories, required: true },
    { name: "activity_id", label: "Activity", type: "select", options: c.activities, none: "Usual activity for this category" },
    { name: "pay", label: "How was it paid?", type: "select", required: true, options: [{ value: "bank", label: "From a business account" }, { value: "owner", label: "With the owner's own money" }, { value: "later", label: "Not paid yet" }] },
    { name: "bank_account_id", label: "Account", type: "select", options: c.pay.accounts, required: true, when: ["pay", "bank"], half: true }, { name: "method", label: "Method", type: "select", options: c.pay.methods, required: true, when: ["pay", "bank"], half: true },
    { name: "due_date", label: "Payment due", type: "date", when: ["pay", "later"] },
    { name: "supplier_id", label: "Supplier", type: "select", options: c.suppliers }, { name: "tax_amount", label: "Of which tax (RM)", type: "money", half: true }, { name: "reference", label: "Receipt no.", half: true },
    ...(c.items.length ? [{ name: "inventory_item_id", label: "For a preloved item in stock", type: "select", options: c.items, hint: "Repair or refurbishment is added to the cost of that piece" } as Field] : []),
    { name: "notes", label: "Notes", type: "textarea" },
  ];
}
export const refundable = (pay: PayChoices, today: string, left: string) => ({ fields: moneyFields(pay, "Account"), initial: moneyInitial(pay, today, left) });
