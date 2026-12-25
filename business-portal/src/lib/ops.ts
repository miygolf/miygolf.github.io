import { z } from "zod";
import { isDate } from "./dates";
import { toSen } from "./money";

/**
 * Every write the browser may ask for: the database function, the exact fields it accepts and whether it needs a
 * one-time key (so a double tap or a retry can never post twice). Unknown fields are dropped. The database checks
 * permission and every business rule again; this layer gives quick, friendly field errors and limits what is sent.
 */
const s = (max = 200) => z.string().trim().max(max, `Use at most ${max} characters`);
const text = (max = 200) => s(max).nullish();
const req = (label: string, max = 200) => s(max).min(1, `${label} is needed`);
const id = z.uuid("Choose from the list");
const optId = z.union([z.literal(""), z.uuid()]).nullish();
const dateReq = z.string().refine(isDate, "Enter a valid date");
const date = z.union([z.literal(""), dateReq]).nullish();
const isMoney = (v: string) => { const n = toSen(v); return n !== null && n >= 0; };
const plain = (v: string) => v.replace(/[,\s]/g, "");
const money = z.string().trim().min(1, "Enter an amount").refine(isMoney, "Enter an amount like 250 or 250.50").transform(plain);
const optMoney = z.string().trim().refine((v) => v === "" || isMoney(v), "Enter an amount like 250 or 250.50").transform(plain).nullish();
const above0 = money.refine((v) => (toSen(v) ?? 0) > 0, "Enter an amount above zero");
const qty = z.string().trim().refine((v) => isMoney(v) && (toSen(v) ?? 0) > 0, "Enter a quantity above zero");
const whole = z.string().trim().regex(/^\d{1,5}$/, "Enter a whole number"), optWhole = whole.or(z.literal(""));
const bool = z.boolean().nullish();
const iso = z.iso.datetime({ offset: true, error: "Enter the date and time" });
const obj = z.object;
const list = <T extends z.ZodType>(t: T, max = 100) => z.array(t).max(max);
const stamp = text(40); // updated_at of the record being edited

const payment = obj({ amount: optMoney, method: text(40), bank_account_id: optId, reference: text() });
const payments = list(payment, 5).nullish();
const saleItem = obj({ product_id: optId, inventory_item_id: optId, location_id: optId, description: text(300), activity_id: text(40), quantity: qty, unit_price: money, discount: optMoney });
const serviceItem = obj({ description: req("Description", 300), quantity: qty, unit_price: money, discount: optMoney });
const contact = { id: optId, updated_at: stamp, name: req("Name", 160), phone: text(25), email: text(254), address: text(300), city: text(80), postcode: text(10), state: text(60), country: text(3), id_type: text(10), id_number: text(40), tax_identification: text(20), sst_number: text(40), notes: text(2000), is_active: bool };

interface Op { fn: string; schema: z.ZodType; key: boolean; ok: string }
const keyed = (fn: string, ok: string, schema: z.ZodType): Op => ({ fn, schema, key: true, ok });
const plainOp = (fn: string, ok: string, schema: z.ZodType): Op => ({ fn, schema, key: false, ok });

export const OPS = {
  // accounting
  create_journal: keyed("create_journal", "Journal saved", obj({ date: dateReq, description: req("Description", 300), reference: text(), activity_id: req("Activity", 40), lines: list(obj({ account_id: id, activity_id: text(40), description: text(300), debit: optMoney, credit: optMoney })).min(2, "Add at least two lines") })),
  decide_journal: keyed("decide_journal", "Done", obj({ id, approve: z.boolean() })),
  save_account: plainOp("save_account", "Account saved", obj({ id: optId, account_code: req("Code", 10), account_name: req("Name", 120), description: text(300), is_active: bool, report_group: text(40), parent_account_id: optId })),
  set_period_status: plainOp("set_period_status", "Period updated", obj({ month: dateReq, close: z.boolean(), reason: text(300) })),
  reverse_transaction: keyed("reverse_transaction", "Reversed. The original is kept.", obj({ journal_id: id, reason: req("Reason", 300), date })),
  record_transaction: keyed("record_transaction", "Recorded", obj({ type: z.enum(["drawing", "capital", "income", "transfer", "sst_payment"]), amount: above0, date, bank_account_id: id, to_bank_account_id: optId, fee: optMoney, account_id: optId, activity_id: text(40), description: text(300), reference: text() })),
  // customers, suppliers, money in and out
  save_customer: plainOp("save_customer", "Customer saved", obj(contact)),
  save_supplier: plainOp("save_supplier", "Supplier saved", obj({ ...contact, supplier_type: text(20), contact_name: text(160), products_supplied: text(500) })),
  receive_payment: keyed("receive_payment", "Payment recorded", obj({ customer_id: id, date, amount: above0, method: req("Method", 40), bank_account_id: id, reference: text(), notes: text(2000), activity_id: text(40), allocations: list(obj({ invoice_id: id, amount: optMoney })).nullish() })),
  pay_supplier: keyed("pay_supplier", "Payment recorded", obj({ supplier_id: optId, date, amount: above0, method: req("Method", 40), bank_account_id: id, reference: text(), notes: text(2000), activity_id: text(40), allocations: list(obj({ document_type: z.enum(["purchase", "expense"]), document_id: id, amount: optMoney })).nullish() })),
  apply_credit: keyed("apply_credit", "Credit used", obj({ source_type: z.enum(["payment", "credit_note", "purchase_return"]), source_id: id, document_type: z.enum(["invoice", "purchase", "expense"]), document_id: id, amount: above0, date })),
  record_refund: keyed("record_refund", "Refund recorded", obj({ source_type: z.enum(["payment", "credit_note", "purchase_return"]), source_id: id, amount: above0, date, bank_account_id: id, method: req("Method", 40), reference: text(), notes: text(2000) })),
  create_coaching_invoice: keyed("create_coaching_invoice", "Invoice created", obj({ customer_id: id, date, due_date: date, discount: optMoney, notes: text(2000), items: list(serviceItem).min(1, "Add at least one line"), payments })),
  create_debit_note: keyed("create_debit_note", "Debit note created", obj({ invoice_id: id, date, reason: req("Reason", 300), amount: above0, notes: text(2000) })),
  create_credit_note: keyed("create_credit_note", "Credit note created", obj({ invoice_id: id, date, reason: req("Reason", 300), restock: bool, items: list(obj({ invoice_item_id: id, quantity: qty.nullish(), amount: above0.nullish() })).min(1, "Choose at least one line") })),
  // coaching
  save_coach: plainOp("save_coach", "Coach saved", obj({ id: optId, profile_id: optId, display_name: req("Name", 120), phone: text(25), is_active: bool })),
  save_package: plainOp("save_package", "Package saved", obj({ id: optId, package_name: req("Name", 120), lesson_type: req("Type", 20), session_count: whole, price: money, duration_minutes: whole, validity_days: optWhole, is_active: bool })),
  save_coaching_location: plainOp("save_coaching_location", "Location saved", obj({ id: optId, name: req("Name", 120), is_active: bool })),
  add_opening_lessons: keyed("add_opening_lessons", "Opening balances added", obj({ date: dateReq, saved_on: dateReq, items: list(obj({ customer_id: id, ref: req("Record", 120), kind: z.enum(["lessons", "owed"]), name: req("Name", 200), bought: date, expires: date, lesson_type: text(20), left: optWhole.nullish(), value: optMoney, paid: optMoney, owed: optMoney }), 200).min(1, "Choose what to add") })),
  save_student: plainOp("save_student", "Student saved", obj({ id: optId, updated_at: stamp, customer_id: optId, name: text(160), phone: text(25), email: text(254), coach_id: optId, registration_date: date, handicap: text(10), notes: text(4000), is_active: bool })),
  sell_package: keyed("sell_package", "Package sold", obj({ student_id: id, package_id: id, coach_id: optId, date, due_date: date, price: optMoney, discount: optMoney, notes: text(2000), renewed_from: optId, payments })),
  create_lesson: keyed("create_lesson", "Lesson saved", obj({ student_ids: list(id, 20).min(1, "Choose at least one student"), coach_id: id, use_package: bool, enrolment_id: optId, lesson_type: req("Type", 20), lesson_at: iso, duration: whole.nullish(), location: text(120), fee: optMoney, notes: text(4000), completed: bool, payments })),
  update_lesson: keyed("update_lesson", "Lesson updated", obj({ session_id: id, action: z.enum(["complete", "cancel", "no_show", "reschedule", "reopen", "notes"]), charge: bool, date, new_at: iso.nullish(), reason: text(300), notes: text(4000), location: text(120), payments })),
  end_package: keyed("end_package", "Package closed", obj({ enrolment_id: id, mode: z.enum(["expire", "refund"]), date, reason: req("Reason", 300), refund_amount: optMoney })),
  // inventory
  save_product: plainOp("save_product", "Product saved", obj({ id: optId, updated_at: stamp, classification: z.enum(["new", "preloved", "refurbished"]), sku: text(40), category_id: id, track_individually: bool, product_name: req("Name", 160), brand: text(80), model: text(80), description: text(2000), selling_price: optMoney, minimum_stock: optMoney, supplier_id: optId, classification_code: text(10), is_active: bool })),
  save_inventory_setup: plainOp("save_inventory_setup", "Saved", obj({ id: optId, what: z.enum(["location", "category"]), name: req("Name", 120), is_default: bool, is_active: bool })),
  save_item: plainOp("save_item", "Item saved", obj({ id, updated_at: stamp, status: text(30), serial_number: text(80), condition: text(20), listing_price: optMoney, seller_name: text(160), inspection_notes: text(2000) })),
  adjust_stock: keyed("adjust_stock", "Stock updated", obj({ kind: z.enum(["opening", "in", "out", "write_off"]), product_id: id, item_id: optId, location_id: optId, quantity: qty, unit_cost: optMoney, reason: text(300), date, serial_number: text(80), condition: text(20), seller_name: text(160), listing_price: optMoney })),
  transfer_stock: keyed("transfer_stock", "Stock moved", obj({ product_id: id, item_id: optId, from_location_id: id, to_location_id: id, quantity: qty, date, reason: text(300) })),
  record_stock_count: keyed("record_stock_count", "Count saved", obj({ location_id: id, date, notes: text(2000), items: list(obj({ product_id: id, counted: z.string().trim().refine((v) => v === "" || isMoney(v), "Enter the counted quantity") }), 1000) })),
  // sales, purchases, expenses
  create_sale: keyed("create_sale", "Sale saved", obj({ stage: z.enum(["quotation", "order", "invoice"]), customer_id: optId, date, due_date: date, valid_until: date, discount: optMoney, notes: text(2000), items: list(saleItem).min(1, "Add at least one line"), payments })),
  update_sale: keyed("update_sale", "Sale updated", obj({ sale_id: id, action: z.enum(["order", "invoice", "cancel"]), date, due_date: date, payments })),
  create_purchase: keyed("create_purchase", "Purchase saved", obj({ supplier_id: id, supplier_invoice_number: text(80), date, due_date: date, notes: text(2000), receive_now: bool, location_id: optId, payments, items: list(obj({ product_id: id, description: text(300), quantity: qty, unit_cost: money, tax_amount: optMoney, serial_number: text(80), condition: text(20), seller_name: text(160), listing_price: optMoney })).min(1, "Add at least one line") })),
  update_purchase: keyed("update_purchase", "Purchase updated", obj({ purchase_id: id, action: z.enum(["receive", "close", "cancel"]), date, location_id: optId, items: list(obj({ purchase_item_id: id, quantity: optMoney })).nullish(), payments })),
  return_purchase: keyed("return_purchase", "Return recorded", obj({ purchase_id: id, date, reason: req("Reason", 300), items: list(obj({ purchase_item_id: id, inventory_item_id: optId, quantity: qty, location_id: optId })).min(1) })),
  create_expense: keyed("create_expense", "Expense saved", obj({ date, category_id: id, activity_id: text(40), supplier_id: optId, description: req("Description", 300), amount: above0, tax_amount: optMoney, pay: z.enum(["bank", "owner", "later"]), bank_account_id: optId, method: text(40), due_date: date, reference: text(), notes: text(2000), receipt_path: text(300), inventory_item_id: optId, item_cost_kind: text(20) })),
  // bills that come back, reminders and plans
  save_regular_bill: plainOp("save_regular_bill", "Regular bill saved", obj({ id: optId, name: req("Name", 160), category_id: id, activity_id: text(40), supplier_id: optId, amount: above0, every_months: z.enum(["1", "2", "3", "6", "12"]), next_due: dateReq, ends_on: date, pay: z.enum(["bank", "owner", "later"]), bank_account_id: optId, method: text(40), is_active: bool })),
  record_regular_bill: keyed("record_regular_bill", "Done", obj({ id, due: dateReq, date, amount: above0.nullish(), reference: text(), receipt_path: text(300), skip: bool })),
  log_reminder: plainOp("log_reminder", "Marked as reminded", obj({ customer_id: id, amount: optMoney })),
  save_targets: plainOp("save_targets", "Targets saved", obj({ items: list(obj({ kind: z.enum(["revenue", "expense"]), ref: id, amount: optMoney }), 200) })),
  save_plan: plainOp("save_plan", "Saved", obj({ tax_reserve_percent: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage like 10"), reserve_months: z.string().trim().regex(/^\d{1,2}(\.\d)?$/, "Enter a number of months like 1 or 1.5") })),
  decide_expense: keyed("decide_expense", "Done", obj({ id, approve: z.boolean(), reason: text(300) })),
  // banking
  save_bank_account: plainOp("save_bank_account", "Account saved", obj({ id: optId, account_name: req("Name", 80), kind: text(20), bank_name: text(80), account_number: text(40), is_active: bool, opening_balance: optMoney, overdrawn: bool, opening_date: date })),
  import_statement: keyed("import_statement", "Statement imported", obj({ bank_account_id: id, file_name: text(200), rows: list(obj({ date: dateReq, description: text(300), debit: optMoney, credit: optMoney, reference: text() }), 5000).min(1, "No lines found in the file") })),
  match_bank: plainOp("match_bank", "Matched", obj({ bank_transaction_id: id, line_ids: list(id, 50).min(1, "Choose an entry") })),
  set_bank_line: plainOp("set_bank_line", "Updated", obj({ bank_transaction_id: id, action: z.enum(["unmatch", "ignore", "restore"]) })),
  record_bank_line: keyed("record_bank_line", "Recorded and matched", obj({ bank_transaction_id: id, account_id: id, activity_id: req("Activity", 40), description: text(300) })),
  complete_reconciliation: keyed("complete_reconciliation", "Reconciliation completed", obj({ bank_account_id: id, period_start: dateReq, period_end: dateReq, statement_balance: z.string().trim().refine((v) => toSen(v) !== null, "Enter the closing balance").transform(plain) })),
  reopen_reconciliation: plainOp("reopen_reconciliation", "Reopened", obj({ id })),
  // assets, tax, e-Invoice
  add_asset: keyed("add_asset", "Asset saved", obj({ name: req("Name", 160), account: z.enum(["equipment", "fixed_assets"]), activity_id: req("Activity", 40), supplier_id: optId, date, cost: above0, residual_value: optMoney, useful_life_months: whole, pay: z.enum(["bank", "owner"]), bank_account_id: optId, serial_number: text(80), capital_allowance_note: text(500), notes: text(2000) })),
  run_depreciation: keyed("run_depreciation", "Depreciation recorded", obj({ month: dateReq })),
  dispose_asset: keyed("dispose_asset", "Disposal recorded", obj({ id, date, proceeds: optMoney, bank_account_id: optId })),
  save_tax_code: plainOp("save_tax_code", "Tax code saved", obj({ id: optId, code: text(20), description: req("Description"), tax_type: text(20), rate: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage").nullish(), effective_from: date, effective_to: date, is_active: bool })),
  save_tax_rule: plainOp("save_tax_rule", "Rule saved", obj({ id: optId, applies_to: text(20), category_id: optId, tax_code: text(20), effective_from: date, effective_to: date, verified_note: text(500) })),
  save_compliance_rule: plainOp("save_compliance_rule", "Rule saved", obj({ id: optId, authority: text(10), rule_key: text(60), title: text(200), value: text(500), effective_from: date, effective_to: date, source_url: text(500), checked_on: date })),
  prepare_einvoice: keyed("prepare_einvoice", "e-Invoice record prepared", obj({ kind: z.enum(["invoice", "credit_note", "refund_note", "self_billed_invoice", "consolidated"]), id: optId, invoice_ids: list(id, 1000).nullish() })),
  update_einvoice: plainOp("update_einvoice", "Record updated", obj({ id, action: z.enum(["submitted", "rejected", "cancelled"]), submission_reference: text(100), document_uuid: text(100), reason: text(300) })),
  // people and settings
  update_member: plainOp("update_member", "Access updated", obj({ member_id: id, role: text(20), status: text(20), permissions: z.record(z.string().max(40), z.boolean().nullable()).nullish() })),
  save_business: plainOp("save_business", "Business details saved", obj({ legal_name: req("Legal name"), trade_name: text(), registration_number: text(40), tin: text(20), sst_number: text(40), msic_code: text(10), address: text(300), city: text(80), postcode: text(10), state: text(60), phone: text(25), email: text(254), logo_path: text(300) })),
  save_settings: plainOp("save_settings", "Settings saved", obj({ sst_registered: bool, coaching_recognition: text(20), costing_method: text(20), capitalise_refurbishment: bool, expense_approval_required: bool, invoice_terms: text(2000), invoice_footer: text(500), payment_instructions: text(1000), invoice_due_days: text(4), document_accent: text(10), bank_match_days: text(3), retention_years: text(3), financial_year_start: text(2), prefixes: z.record(z.string().max(30), s(8)).nullish() })),
  save_list_item: plainOp("save_list_item", "Saved", obj({ id: optId, what: z.enum(["payment_method", "expense_category", "activity"]), name: req("Name", 120), account_id: optId, group_name: text(20), tax_treatment: text(20), description: text(300), is_active: bool })),
  register_document: plainOp("register_document", "File saved", obj({ document_type: req("Type", 20), file_path: req("File", 300), file_name: text(200), mime_type: text(100), size_bytes: text(12), reference_type: text(40), reference_id: optId })),
} satisfies Record<string, Op>;

export type OpName = keyof typeof OPS;

/** First message per field; nested fields as "items.0.quantity". */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues) out[i.path.join(".") || "_"] ??= i.message;
  return out;
}
