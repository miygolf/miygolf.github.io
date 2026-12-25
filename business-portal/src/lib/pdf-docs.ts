import "server-only";
import { PdfPage, fit, pdfDocument, readJpeg, textWidth, wrap, type Jpeg } from "@/lib/pdf";
import { db, one, rows, type Row } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { amount, qty, rm } from "@/lib/money";
import { LOGO_JPEG } from "@/lib/logo-data";
import type { Report } from "@/lib/reports";
import { words } from "@/components/ui/status";

type RGB = [number, number, number];
const GREY: RGB = [0.38, 0.41, 0.46], INK: RGB = [0.07, 0.09, 0.12], SOFT: RGB = [0.95, 0.96, 0.97];
const rgb = (hex: string): RGB => (/^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB : [0.12, 0.36, 0.23]);
const address = (x: Row) => [x.address, [x.postcode, x.city].filter(Boolean).join(" "), x.state].filter(Boolean).join(", ");
/** The uploaded logo, else the MIY Golf logo: every document carries one. */
export async function logo(path: string | null | undefined): Promise<Jpeg | null> {
  const { data } = path ? await (await db()).storage.from("business-files").download(path) : { data: null };
  return (data && readJpeg(Buffer.from(await data.arrayBuffer()))) || readJpeg(Buffer.from(LOGO_JPEG, "base64"));
}

const L = 44, R = 595.28 - 44, BOTTOM = 770;
/** Page after page with a running footer. */
class Doc {
  pages: PdfPage[] = []; p!: PdfPage; y = 0;
  constructor(private foot: string, private top: (d: Doc) => void) { this.next(); }
  next() { this.p = new PdfPage(); this.pages.push(this.p); this.y = 48; if (this.pages.length > 1) this.top(this); }
  room(h: number) { if (this.y + h > BOTTOM) this.next(); }
  para(text: string, x: number, w: number, size = 9, color: RGB = INK, bold = false) { for (const part of text.split("\n")) for (const l of part.trim() ? wrap(part, w, size, bold) : [""]) { this.room(size + 4); this.p.text(x, this.y, l, { size, color, bold }); this.y += size + 4; } }
  finish(title: string) { this.pages.forEach((p, i) => { p.line(L, 800, R, 800); p.text(L, 813, fit(this.foot, 400, 7.5), { size: 7.5, color: GREY }); p.text(R, 813, `Page ${i + 1} of ${this.pages.length}`, { size: 7.5, align: "right", color: GREY }); }); return pdfDocument(this.pages, title); }
}

interface Shape { heading: string; number: string; who: string; facts: [string, string][]; cols: [string, number, "left" | "right"][]; lines: string[][]; totals: [string, string, boolean?][]; notes: [string, string][]; stamp?: string; internal?: string }
const TABLES: Record<string, string> = { invoice: "invoices", credit_note: "credit_notes", payment: "payments", sale: "sales", purchase: "purchases", expense: "expenses" };

/** Turns the frozen copy of a document (taken when it was issued) plus its live payment status into an A4 PDF. */
export async function documentPdf(type: string, id: string): Promise<{ bytes: Uint8Array; number: string } | null> {
  const table = TABLES[type]; if (!table) return null;
  const d = await db(), v = (await rows(d.from("document_versions").select("version, document_number, snapshot").eq("document_type", type).eq("document_id", id).order("version", { ascending: false }).limit(1)))[0];
  if (!v) return null;
  const live = await one(d.from(table).select("*").eq("id", id).single()), s = v.snapshot as Row, doc = { ...s.document, ...pickLive(type, live) } as Row, biz = s.business as Row, terms = s.terms as Row, items = (s.items ?? []) as Row[], contact = s.contact as Row | null;
  const accent = rgb(terms.accent), x = shape(type, doc, items, v.document_number, terms);
  if (type === "invoice") { const e = await rows(d.from("einvoice_documents").select("document_uuid, validation_status, confirmed_by_authority, validated_at").eq("invoice_id", id).eq("validation_status", "valid").eq("confirmed_by_authority", true)); x.internal = e[0] ? `Validated e-Invoice. UUID ${e[0].document_uuid}, validated ${day(e[0].validated_at)}.` : "Internal invoice. This is not a validated e-Invoice."; }
  const name = biz.trade_name || biz.legal_name;
  const out = new Doc(`${biz.legal_name}${biz.registration_number ? ` (${biz.registration_number})` : ""}`, (o) => { o.p.text(L, o.y, `${x.heading} ${x.number}`, { size: 9, bold: true }); o.p.text(R, o.y, "continued", { size: 9, align: "right", color: GREY }); o.y += 20; head(o); });
  const widths = x.cols.reduce((t, c) => t + c[1], 0), at = x.cols.map((_, i) => L + (x.cols.slice(0, i).reduce((t, c) => t + c[1], 0) / widths) * (R - L)), w = x.cols.map((c) => (c[1] / widths) * (R - L));
  const head = (o: Doc) => { o.p.rect(L, o.y - 11, R - L, 17, accent); x.cols.forEach((c, i) => o.p.text(c[2] === "right" ? at[i]! + w[i]! - 6 : at[i]! + 6, o.y, c[0], { size: 8.5, bold: true, align: c[2], color: [1, 1, 1] })); o.y += 20; };
  // letterhead
  const img = await logo(biz.logo_path); let tx = L;
  if (img) { const b = out.p.drawImage(img, L, 32, 110, 56); tx = L + b.w + 14; }
  const maxW = R - 190 - tx; let ly = 44;
  out.p.text(tx, ly, fit(name, maxW, 14, true), { size: 14, bold: true }); ly += 14;
  for (const t of [biz.trade_name && biz.trade_name !== biz.legal_name ? `${biz.legal_name}${biz.registration_number ? ` (${biz.registration_number})` : ""}` : biz.registration_number, address(biz), [biz.phone, biz.email].filter(Boolean).join("  "), [biz.tin && `TIN ${biz.tin}`, biz.sst_number && `SST ${biz.sst_number}`].filter(Boolean).join("  ")]) if (t) for (const l of wrap(String(t), maxW, 8.5).slice(0, 2)) { out.p.text(tx, ly, l, { size: 8.5, color: GREY }); ly += 11; }
  out.p.text(R, 46, x.heading, { size: 18, bold: true, align: "right", color: accent }); out.p.text(R, 62, x.number, { size: 11, align: "right", bold: true });
  if (x.stamp) { const sw = textWidth(x.stamp, 10, true) + 18; out.p.rect(R - sw, 71, sw, 18, x.stamp === "VOID" ? [0.7, 0.15, 0.13] : SOFT); out.p.text(R - 9, 83.5, x.stamp, { size: 10, bold: true, align: "right", color: x.stamp === "VOID" ? [1, 1, 1] : INK }); }
  out.y = Math.max(ly, 100) + 4; out.p.line(L, out.y, R, out.y); out.y += 18;
  // party and facts
  const start = out.y;
  if (contact) { out.p.text(L, out.y, x.who, { size: 8, color: GREY }); out.y += 13; out.p.text(L, out.y, fit(contact.name, 260, 11, true), { size: 11, bold: true }); out.y += 13; for (const t of [address(contact), contact.phone, contact.email, contact.tax_identification && `TIN ${contact.tax_identification}`]) if (t) for (const l of wrap(String(t), 260, 9).slice(0, 3)) { out.p.text(L, out.y, l, { size: 9 }); out.y += 12; } }
  let fy = start; for (const [k, t] of x.facts) { out.p.text(380, fy, k, { size: 9, color: GREY }); out.p.text(R, fy, fit(t, 130, 9, true), { size: 9, bold: true, align: "right" }); fy += 14; }
  out.y = Math.max(out.y, fy) + 14;
  // lines
  if (x.lines.length) {
    head(out);
    for (const l of x.lines) {
      const cells = l.map((t, i) => (x.cols[i]![2] === "left" ? wrap(t, w[i]! - 12, 9) : [t])), h = Math.max(...cells.map((c) => c.length)) * 12 + 6; out.room(h);
      cells.forEach((c, i) => c.forEach((t, n) => out.p.text(x.cols[i]![2] === "right" ? at[i]! + w[i]! - 6 : at[i]! + 6, out.y + n * 12, t, { size: 9, align: x.cols[i]![2] }))); out.y += h; out.p.line(L, out.y - 11, R, out.y - 11, 0.4, 0.88);
    }
  }
  out.room(x.totals.length * 16 + 10); out.y += 6;
  for (const [k, t, big] of x.totals) { if (big) { out.p.rect(350, out.y - 12, R - 350, 19, SOFT); } out.p.text(358, out.y, k, { size: big ? 10.5 : 9.5, bold: big, color: big ? INK : GREY }); out.p.text(R - 6, out.y, t, { size: big ? 10.5 : 9.5, bold: big, align: "right" }); out.y += big ? 21 : 15; }
  out.y += 8;
  for (const [k, t] of x.notes) if (t) { out.room(34); out.p.text(L, out.y, k, { size: 8.5, bold: true }); out.y += 12; out.para(t, L, R - L, 9, GREY); out.y += 6; }
  if (x.internal) { out.room(20); out.para(x.internal, L, R - L, 8, GREY); }
  if (terms.invoice_footer && ["invoice", "payment", "sale"].includes(type)) { out.room(20); out.y += 6; out.p.text((L + R) / 2, out.y, fit(terms.invoice_footer, R - L, 9), { size: 9, align: "center", color: GREY }); }
  return { bytes: out.finish(`${x.heading} ${x.number}`), number: x.number };
}
function pickLive(type: string, l: Row): Row {
  if (type === "invoice") return { amount_paid: l.amount_paid, amount_credited: l.amount_credited, balance: l.balance, status: l.status };
  if (type === "expense") return { amount_paid: l.amount_paid, balance: l.balance, payment_status: l.payment_status, approval_status: l.approval_status };
  return { status: l.status };
}
const m2 = (v: unknown) => amount(v as string), pos = (v: unknown) => Number(v) > 0;
function shape(type: string, d: Row, items: Row[], number: string, terms: Row): Shape {
  const itemCols: Shape["cols"] = [["Description", 46, "left"], ["Qty", 9, "right"], ["Price", 15, "right"], ["Discount", 13, "right"], ["Amount (RM)", 17, "right"]];
  const lines = (net: (i: Row) => unknown) => items.map((i) => [String(i.description || i.product_name || ""), qty(i.quantity), m2(i.unit_price ?? i.unit_cost), pos(i.discount) ? m2(i.discount) : "", m2(net(i))]);
  const base = { number, notes: [["Notes", d.notes ?? ""]] as [string, string][], stamp: ["void", "cancelled"].includes(d.status) || d.approval_status === "void" ? "VOID" : undefined };
  const taxed = pos(d.tax_amount), rates = [...new Set(items.filter((i) => pos(i.tax_amount)).map((i) => `${Number(i.tax_rate)}%`))].join(", ");
  if (type === "invoice") return { ...base, heading: d.kind === "debit_note" ? "DEBIT NOTE" : "INVOICE", who: "Bill to", facts: [["Date", day(d.issue_date)], ["Payment due", day(d.due_date)]], cols: itemCols, lines: lines((i) => Number(i.total) - Number(i.tax_amount)), stamp: base.stamp ?? (d.status === "paid" ? "PAID" : undefined),
    totals: [...(pos(d.discount) || taxed ? [["Before tax", m2(Number(d.total) - Number(d.tax_amount))] as [string, string]] : []), ...(taxed ? [[`SST ${rates}`.trim(), m2(d.tax_amount)] as [string, string]] : []), ["Total", rm(d.total), true], ...(pos(d.amount_credited) ? [["Credit notes", `-${m2(d.amount_credited)}`] as [string, string]] : []), ...(pos(d.amount_paid) ? [["Paid", `-${m2(d.amount_paid)}`] as [string, string]] : []), ...(d.status === "void" ? [] : [["Balance due", rm(d.balance), true] as [string, string, boolean]])], notes: [...base.notes, ["How to pay", pos(d.balance) ? terms.payment_instructions ?? "" : ""], ["Terms", terms.invoice_terms ?? ""]] };
  if (type === "credit_note") return { ...base, heading: "CREDIT NOTE", who: "Credit to", facts: [["Date", day(d.issue_date)], ["For invoice", String(d.invoice_number ?? items[0]?.invoice_number ?? "")].filter(Boolean) as [string, string]].filter((f) => f.length === 2 && f[1]) as [string, string][], cols: [["Description", 60, "left"], ["Qty", 12, "right"], ["Amount (RM)", 28, "right"]], lines: items.map((i) => [String(i.description ?? ""), pos(i.quantity) ? qty(i.quantity) : "", m2(i.net)]), totals: [...(taxed ? [["SST", m2(d.tax_amount)] as [string, string]] : []), ["Total credit", rm(d.total), true]], notes: [["Reason", d.reason ?? ""]] };
  if (type === "payment") { const inbound = d.kind === "customer_receipt" || d.kind === "supplier_refund"; return { ...base, heading: d.kind === "customer_receipt" ? "OFFICIAL RECEIPT" : d.kind === "customer_refund" ? "REFUND VOUCHER" : d.kind === "supplier_refund" ? "REFUND RECEIVED" : "PAYMENT VOUCHER", who: inbound ? "Received from" : "Paid to", facts: [["Date", day(d.payment_date)], ["Method", d.method_name ?? words(d.method)], ...(d.reference ? [["Reference", d.reference] as [string, string]] : [])], cols: [["For", 70, "left"], ["Amount (RM)", 30, "right"]], lines: [...items.map((i) => [`${words(i.document_type)} ${i.number ?? ""}`, m2(i.amount)]), ...(pos(d.unallocated_amount) || !items.length ? [[d.kind.endsWith("refund") ? "Refund" : "Deposit, kept for later use", m2(items.length ? d.unallocated_amount : d.amount)]] : [])], totals: [[inbound ? "Total received" : "Total paid", rm(d.amount), true]] }; }
  if (type === "sale") return { ...base, heading: d.status === "quotation" ? "QUOTATION" : "SALES ORDER", who: "Prepared for", facts: [["Date", day(d.sale_date)], ...(d.valid_until ? [["Valid until", day(d.valid_until)] as [string, string]] : [])], cols: itemCols, lines: lines((i) => Number(i.total) - Number(i.tax_amount)), totals: [...(taxed ? [[`SST ${rates}`, m2(d.tax_amount)] as [string, string]] : []), ["Total", rm(d.total), true]] };
  if (type === "purchase") return { ...base, heading: "PURCHASE ORDER", who: "Supplier", facts: [["Date", day(d.purchase_date)], ...(d.supplier_invoice_number ? [["Supplier invoice", d.supplier_invoice_number] as [string, string]] : [])], cols: [["Description", 50, "left"], ["Qty", 12, "right"], ["Cost", 18, "right"], ["Amount (RM)", 20, "right"]], lines: items.map((i) => [[i.product_name ?? i.description, i.serial_number && `S/N ${i.serial_number}`].filter(Boolean).join(" "), qty(i.quantity), m2(i.unit_cost), m2(i.total)]), totals: [...(taxed ? [["Of which supplier tax", m2(d.tax_amount)] as [string, string]] : []), ["Total", rm(d.total), true]] };
  return { ...base, heading: "EXPENSE VOUCHER", who: "Supplier", facts: [["Date", day(d.expense_date)], ["Category", String(d.category ?? "")], ["Status", d.approval_status === "approved" ? words(d.payment_status) : words(d.approval_status)], ...(d.reference ? [["Receipt no.", d.reference] as [string, string]] : [])], cols: [["Description", 70, "left"], ["Amount (RM)", 30, "right"]], lines: [[d.description, m2(d.amount)]], totals: [...(taxed ? [["Of which tax", m2(d.tax_amount)] as [string, string]] : []), ["Total", rm(d.amount), true]], notes: [...base.notes, ["Paid with", d.paid_by_owner ? "The owner's own money" : d.payment_method ? `Business account, ${words(d.payment_method).toLowerCase()}` : "Not paid yet"]] };
}

/** Any report as a PDF; wide reports are turned sideways. */
export function reportPdf(r: Report, business: Row, img: Jpeg | null, accent = "#1f5b3a"): Uint8Array {
  const wide = r.sections.some((s) => s.cols.length > 5), pages: PdfPage[] = []; let p!: PdfPage, y = 0;
  const probe = new PdfPage(wide), left = 40, right = probe.width - 40, bottom = probe.height - 52;
  const next = () => { p = new PdfPage(wide); pages.push(p); y = 44; if (pages.length > 1) { p.text(left, y, r.title, { size: 9, bold: true }); p.text(right, y, r.when, { size: 9, align: "right", color: GREY }); y += 20; } };
  next(); if (img) { const w = Math.min(60, (img.width / img.height) * 60); p.drawImage(img, right - w, 26, 60, 60); }
  p.text(left, y, business.legal_name, { size: 10, color: GREY }); y += 20; p.text(left, y, fit(r.title, right - left - 70, 17, true), { size: 17, bold: true }); y += 15; p.text(left, y, fit([r.when, r.scope].filter(Boolean).join("  |  "), right - left, 9.5), { size: 9.5, color: GREY }); y += img ? 28 : 22;
  for (const s of r.sections) {
    const nat = s.cols.map((c, i) => Math.min(c.kind === "text" ? 260 : 110, Math.max(textWidth(c.label, 8.5, true), ...s.rows.map((x) => textWidth(show(x.cells[i] ?? null, c.kind), 9, true))) + 14)), sum = nat.reduce((a, b) => a + b, 0), W = right - left;
    const k = Math.max(0.6, Math.min(1, W / sum)), text = s.cols.map((c) => c.kind === "text"), flex = nat.reduce((t, n, i) => t + (text[i] ? n : 0), 0) || sum; const w = nat.map((n, i) => (flex === sum || sum > W ? (n / sum) * W : text[i] ? n + ((W - sum) * n) / flex : n)) /* too wide: everything gets smaller together, so no figure is cut */, at = w.map((_, i) => left + w.slice(0, i).reduce((a, b) => a + b, 0));
    const num = (i: number) => ["money", "qty", "pct"].includes(s.cols[i]!.kind), put = (i: number, t: string, o: { bold?: boolean; color?: RGB; size?: number }) => p.text(num(i) ? at[i]! + w[i]! - 5 : at[i]! + 5, y, fit(t, w[i]! - 8 * k, (o.size ?? 9) * k, o.bold), { ...o, size: (o.size ?? 9) * k, align: num(i) ? "right" : "left" });
    const head = () => { p.rect(left, y - 11, W, 17, rgb(accent)); s.cols.forEach((c, i) => put(i, c.kind === "money" ? c.label : c.label, { bold: true, color: [1, 1, 1], size: 8.5 })); y += 20; };
    if (y > bottom - 60) next(); if (s.title) { p.text(left, y, s.title, { size: 11, bold: true }); y += 17; } head();
    for (const x of s.rows) { if (y > bottom) { next(); head(); } const b = !!x.level; if (x.level === "total") p.line(left, y - 10.5, right, y - 10.5, 0.6, 0.7); s.cols.forEach((c, i) => put(i, show(x.cells[i] ?? null, c.kind), { bold: b })); y += 15; }
    if (!s.rows.length) { p.text(left + 5, y, "Nothing in this period.", { size: 9, color: GREY }); y += 15; } y += 14;
  }
  for (const n of r.notes) for (const l of wrap(n, right - left, 8.5)) { if (y > bottom) next(); p.text(left, y, l, { size: 8.5, color: GREY }); y += 12; }
  pages.forEach((q, i) => { q.text(left, q.height - 26, `Amounts in RM. Printed ${day(today())}. Prepared from the books of ${business.legal_name}; not audited.`, { size: 7.5, color: GREY }); q.text(right, q.height - 26, `Page ${i + 1} of ${pages.length}`, { size: 7.5, align: "right", color: GREY }); });
  return pdfDocument(pages, r.title);
}
export const show = (v: string | number | null, k: string) => (v === null || v === "" ? "" : k === "money" ? amount(v) : k === "qty" ? qty(v) : k === "pct" ? `${Number(v)}%` : k === "date" ? day(String(v)) : String(v));
