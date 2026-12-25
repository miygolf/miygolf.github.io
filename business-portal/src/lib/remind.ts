// The wording of a payment reminder. It is only a suggestion: the person reads and may change it before it is sent.
import { MONTHS, day } from "./dates";
import { rm, type Num } from "./money";

export type Lang = "ms" | "en";
export type Tone = "gentle" | "firm";
export interface Owed { number: string; due: string; balance: Num }
const BULAN = ["Jan", "Feb", "Mac", "Apr", "Mei", "Jun", "Jul", "Ogos", "Sep", "Okt", "Nov", "Dis"];
export const hari = (d: string) => day(d).replace(/[A-Z][a-z]{2}/, (m) => BULAN[MONTHS.indexOf(m)] ?? m);

export function reminder(o: { name: string; business: string; invoices: Owed[]; total: Num; days: number; pay: string; lang: Lang; tone: Tone }): string {
  const ms = o.lang === "ms", one = o.invoices.length === 1, late = o.days > 0, when = ms ? hari : day, first = o.invoices[0]!;
  const list = o.invoices.slice(0, 8).map((i) => `• ${i.number}: ${rm(i.balance)} (${ms ? "sebelum" : "due"} ${when(i.due)})`).join("\n") + (o.invoices.length > 8 ? `\n• ${ms ? `dan ${o.invoices.length - 8} lagi` : `and ${o.invoices.length - 8} more`}` : "");
  const what = ms ? (one ? `invois ${first.number} sebanyak ${rm(o.total)}` : `${o.invoices.length} invois, jumlah ${rm(o.total)}`) : one ? `invoice ${first.number} for ${rm(o.total)}` : `${o.invoices.length} invoices, ${rm(o.total)} in total`;
  const open = ms
    ? o.tone === "firm" ? `${o.business} masih belum menerima bayaran untuk ${what}.` : `Peringatan mesra daripada ${o.business} untuk ${what}.`
    : o.tone === "firm" ? `${o.business} has not received payment for ${what}.` : `A friendly reminder from ${o.business} about ${what}.`;
  const date = one ? (ms ? (late ? `Tarikh akhir bayaran ialah ${when(first.due)}, sudah lewat ${o.days} hari.` : `Tarikh akhir bayaran ialah ${when(first.due)}.`) : late ? `It was due on ${when(first.due)}, ${o.days} ${o.days === 1 ? "day" : "days"} ago.` : `It is due on ${when(first.due)}.`) : list;
  const ask = o.tone === "firm" ? (ms ? "Mohon buat bayaran dalam masa 3 hari, atau hubungi kami jika ada masalah." : "Please pay within 3 days, or tell us if there is a problem.") : ms ? "Jika sudah dibayar, abaikan mesej ini." : "If you have already paid, please ignore this message.";
  return [`${ms ? "Hai" : "Hi"} ${o.name},`, one ? `${open} ${date}` : `${open}\n${date}`, o.pay.trim() && `${ms ? "Cara bayaran" : "How to pay"}:\n${o.pay.trim()}`, ask, ms ? "Terima kasih." : "Thank you."].filter(Boolean).join("\n\n");
}
