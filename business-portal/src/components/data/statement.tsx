import { DataTable, Section } from "@/components/data/table";
import { DocButtons } from "@/components/form/share";
import { Filters } from "@/components/data/filters";
import { rpc, type Row } from "@/lib/data";
import { day, period } from "@/lib/dates";
import { rm } from "@/lib/money";
interface St { opening: number; closing: number; rows: { date: string; number: string; what: string; charge: number; payment: number; balance: number }[] }
/** Statement of account for a customer or a supplier. */
export async function Statement({ business, kind, party, sp, name }: { business: string; kind: "customer" | "supplier"; party: Row; sp: Record<string, string | undefined>; name: string }) {
  const p = sp.p ?? "year", r = period(p, sp.from, sp.to);
  const s = await rpc<St>("report_statement", { p_business: business, p_side: kind, p_party: party.id, p_from: r.from, p_to: r.to });
  const lines = [{ date: r.from, number: "", what: "Balance brought forward", charge: 0, payment: 0, balance: s.opening }, ...s.rows].map((x, i) => ({ ...x, k: String(i) }));
  return (
    <Section title="Statement of account" action={<div className="flex gap-2"><DocButtons url={`/api/export/statement?kind=${kind}&party=${party.id}&p=${p}&from=${r.from}&to=${r.to}&format=pdf`} file={`Statement ${party.name}.pdf`} text={`Statement of account from ${name}. Balance: ${rm(s.closing)}`} phone={party.phone} /></div>}>
      <Filters period={p} from={r.from} to={r.to} />
      <DataTable label="Statement" rows={lines} id={(x) => x.k} cols={[{ label: "Date", cell: (x) => day(x.date), on: "sub" }, { label: "Description", cell: (x) => [x.what, x.number].filter(Boolean).join(" "), on: "title" }, { label: "Charge", cell: (x) => (Number(x.charge) ? <><span className="md:hidden">Charge </span>{rm(x.charge)}</> : ""), num: true }, { label: "Payment", cell: (x) => (Number(x.payment) ? <><span className="md:hidden">Payment </span>{rm(x.payment)}</> : ""), num: true }, { label: "Balance", cell: (x) => rm(x.balance), num: true, on: "value" }]} />
    </Section>
  );
}
