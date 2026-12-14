import "server-only";
import { PdfPage, fit } from "@/lib/pdf";
import { formatDate, formatDateTime, formatMYR } from "@/lib/utils";
import { monthLabel } from "./constants";
import type { EarningRow, PaymentRow, StatementRow } from "./queries";
import { personName } from "./queries";

const INK: [number, number, number] = [0.07, 0.09, 0.12];
const SLATE: [number, number, number] = [0.36, 0.38, 0.41];
const M = 56; // page margin

function header(page: PdfPage, academy: string, title: string, sub: string) {
  page.rect(0, 0, page.width, 96, [0.07, 0.09, 0.12]);
  page.text(M, 46, academy.toUpperCase(), { size: 15, bold: true, color: [1, 1, 1] });
  page.text(page.width - M, 46, title, { size: 15, bold: true, align: "right", color: [1, 1, 1] });
  page.text(page.width - M, 66, sub, { size: 9, align: "right", color: [0.75, 0.77, 0.8] });
}

function footer(page: PdfPage, note: string) {
  page.line(M, page.height - 70, page.width - M, page.height - 70);
  page.text(M, page.height - 54, fit(note, page.width - 2 * M, 8), { size: 8, color: SLATE });
  page.text(M, page.height - 42, `Generated ${formatDateTime(new Date(), { year: "numeric" })}`, { size: 8, color: SLATE });
}

function row(page: PdfPage, y: number, label: string, value: string) {
  page.text(M, y, label, { size: 10, color: SLATE });
  page.text(M + 130, y, fit(value, page.width - 2 * M - 130, 10), { size: 10 });
}

export function receiptPdf(p: PaymentRow, academy: string): Uint8Array {
  const page = new PdfPage();
  header(page, academy, "OFFICIAL RECEIPT", p.receipt_number ?? "");
  let y = 140;
  page.text(M, y, "Received from", { size: 9, color: SLATE });
  page.text(M, y + 18, personName(p.students), { size: 14, bold: true });
  page.text(page.width - M, y, "Date", { size: 9, color: SLATE, align: "right" });
  page.text(page.width - M, y + 18, p.verified_at ? formatDate(p.verified_at) : "—", { size: 12, bold: true, align: "right" });

  y = 210;
  page.rect(M, y, page.width - 2 * M, 28, [0.95, 0.96, 0.97]);
  page.text(M + 12, y + 18, "Description", { size: 9, bold: true, color: SLATE });
  page.text(page.width - M - 12, y + 18, "Amount (MYR)", { size: 9, bold: true, color: SLATE, align: "right" });
  y += 52;
  const what = p.package_purchases
    ? `Lesson package: ${p.package_purchases.package_name}`
    : p.bookings
      ? `${p.bookings.late_fee_percent ? `Late cancellation fee (${p.bookings.late_fee_percent}%) for lesson` : "Lesson"}: ${p.bookings.programmes?.name ?? ""} on ${formatDateTime(p.bookings.starts_at, { year: "numeric" })}`
      : "Payment";
  page.text(M + 12, y, fit(what, page.width - 2 * M - 150, 11), { size: 11 });
  page.text(page.width - M - 12, y, formatMYR(p.amount_myr), { size: 11, align: "right" });
  y += 22;
  page.line(M, y, page.width - M, y);
  y += 26;
  page.text(page.width - M - 150, y, "Total paid", { size: 11, bold: true });
  page.text(page.width - M - 12, y, formatMYR(p.amount_myr), { size: 13, bold: true, align: "right" });

  y += 50;
  row(page, y, "Receipt number", p.receipt_number ?? "—");
  row(page, (y += 20), "Payment method", p.payment_methods?.name ?? "—");
  row(page, (y += 20), "Reference", p.reference ?? "—");
  row(page, (y += 20), "Paid on", p.paid_at ? formatDate(p.paid_at) : "—");
  row(page, (y += 20), "Verified", p.verified_at ? formatDateTime(p.verified_at, { year: "numeric" }) : "—");

  const refunded = p.refunds.filter((r) => r.status === "processed").reduce((s, r) => s + Number(r.amount_myr), 0);
  if (refunded > 0) {
    y += 36;
    page.rect(M, y - 16, page.width - 2 * M, 30, [0.93, 0.96, 1]);
    page.text(M + 12, y + 3, `Refunded: ${formatMYR(refunded)} (${p.status === "refunded" ? "in full" : "in part"})`, { size: 10, bold: true, color: INK });
  }
  footer(page, "This receipt was issued electronically after the academy verified the payment. No signature is required.");
  return page.toBytes(`Receipt ${p.receipt_number ?? ""}`);
}

export function statementPdf(st: StatementRow, lines: EarningRow[], academy: string): Uint8Array {
  const page = new PdfPage();
  header(page, academy, "PAY STATEMENT", monthLabel(st.period_month));
  let y = 140;
  page.text(M, y, "Coach", { size: 9, color: SLATE });
  page.text(M, y + 18, st.coaches?.display_name ?? "Coach", { size: 14, bold: true });
  page.text(page.width - M, y, "Status", { size: 9, color: SLATE, align: "right" });
  const status = st.status === "paid" ? `Paid ${st.paid_at ? formatDate(st.paid_at) : ""}` : st.status === "approved" ? "Approved" : "Draft — not final";
  page.text(page.width - M, y + 18, status, { size: 12, bold: true, align: "right" });

  y = 200;
  const cols = { date: M + 8, lesson: M + 110, how: M + 290, amount: page.width - M - 8 };
  page.rect(M, y, page.width - 2 * M, 24, [0.95, 0.96, 0.97]);
  page.text(cols.date, y + 16, "Date", { size: 8, bold: true, color: SLATE });
  page.text(cols.lesson, y + 16, "Lesson", { size: 8, bold: true, color: SLATE });
  page.text(cols.how, y + 16, "Calculation", { size: 8, bold: true, color: SLATE });
  page.text(cols.amount, y + 16, "Amount", { size: 8, bold: true, color: SLATE, align: "right" });
  y += 40;
  const maxRows = 26;
  for (const e of lines.slice(0, maxRows)) {
    const s = e.lesson_sessions;
    page.text(cols.date, y, s ? formatDateTime(s.starts_at, { weekday: "short" }) : "—", { size: 8.5 });
    const lesson = `${s?.programmes?.name ?? "Lesson"}${e.bookings?.students ? ` · ${personName(e.bookings.students)}` : ""}`;
    page.text(cols.lesson, y, fit(lesson, cols.how - cols.lesson - 8, 8.5), { size: 8.5 });
    page.text(cols.how, y, fit(e.calculation ?? "", cols.amount - cols.how - 70, 8.5), { size: 8.5, color: SLATE });
    page.text(cols.amount, y, formatMYR(e.amount_myr), { size: 8.5, align: "right" });
    y += 18;
  }
  if (lines.length > maxRows) {
    page.text(cols.lesson, y, `…and ${lines.length - maxRows} more lessons (see the app for the full list)`, { size: 8.5, color: SLATE });
    y += 18;
  }
  page.line(M, y, page.width - M, y);
  y += 24;
  page.text(cols.how, y, `${st.lesson_count} lesson${st.lesson_count === 1 ? "" : "s"} · Total`, { size: 11, bold: true });
  page.text(cols.amount, y, formatMYR(st.total_myr), { size: 13, bold: true, align: "right" });
  if (st.notes) page.text(M, y + 30, fit(`Note: ${st.notes}`, page.width - 2 * M, 9), { size: 9, color: SLATE });
  footer(page, "Calculated from attended lessons and the academy's pay rules.");
  return page.toBytes(`Pay statement ${monthLabel(st.period_month)}`);
}
