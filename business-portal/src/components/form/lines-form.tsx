"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ProductChoice } from "@/lib/data";
import { addSen, amount, fromSen, lineSen, toSen } from "@/lib/money";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import { Combo, type Field, type Option } from "./fields";
import { FormDialog } from "./form-dialog";
import { Payments, firstPay, paid, type PayChoices } from "./payments";

export const CONDITIONS: Option[] = [["like_new", "Like new"], ["excellent", "Excellent"], ["good", "Good"], ["fair", "Fair"], ["for_repair", "For repair"]].map(([value, label]) => ({ value: value!, label: label! }));
interface Line { k: string; product_id: string; inventory_item_id: string; description: string; activity_id: string; quantity: string; unit_price: string; discount: string; tax_amount: string; serial_number: string; condition: string; seller_name: string; listing_price: string }
const line = (o: Partial<Line> = {}): Line => ({ k: crypto.randomUUID(), product_id: "", inventory_item_id: "", description: "", activity_id: "", quantity: "1", unit_price: "", discount: "", tax_amount: "", serial_number: "", condition: "good", seller_name: "", listing_price: "", ...o });
const OTHER = "other";

export interface LinesProps {
  kind: "sale" | "purchase" | "service"; parties: Option[]; party?: string; product?: string; products?: ProductChoice[]; activities?: Option[]; places?: Option[]; pay: PayChoices; canPay: boolean; canAddParty: boolean; today: string; dueDays: number; sst: boolean;
}

/** Sale, purchase and coaching invoice entry. The total shown is a preview: the database works out and posts the real one. */
export function LinesForm(p: LinesProps) {
  const router = useRouter(), ready = useHydrated(), top = useRef<HTMLDivElement>(null);
  const op = p.kind === "sale" ? "create_sale" : p.kind === "purchase" ? "create_purchase" : "create_coaching_invoice";
  const { send, pending, error, errors } = useSubmit(op);
  const [head, setHead] = useState({ stage: "invoice", party: p.party ?? "", date: p.today, due_date: "", valid_until: "", discount: "", notes: "", supplier_invoice_number: "", received: true, location_id: p.places?.[0]?.value ?? "" });
  const [lines, setLines] = useState<Line[]>(() => [line({ k: "first" })]);
  const [pays, setPays] = useState(() => [firstPay(p.pay)]);
  const [added, setAdded] = useState<Option[]>([]);
  useEffect(() => { if (error) top.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [error]);

  const sale = p.kind === "sale", buy = p.kind === "purchase";
  const find = (id: string) => p.products?.find((x) => x.id === id);
  const h = (o: Partial<typeof head>) => setHead((x) => ({ ...x, ...o }));
  const set = (k: string, o: Partial<Line>) => setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...o } : l)));
  const choose = (k: string, id: string) => {
    if (id === OTHER) return set(k, { product_id: OTHER, inventory_item_id: "", unit_price: "", activity_id: p.activities?.[0]?.value ?? "" });
    const x = find(id); if (!x) return set(k, { product_id: "", inventory_item_id: "" });
    const one = x.pieces.length === 1 ? x.pieces[0] : undefined;
    set(k, { product_id: id, inventory_item_id: one?.id ?? "", quantity: "1", unit_price: buy ? "" : one?.price ?? (Number(x.price) > 0 ? x.price : ""), listing_price: buy && x.tracked && Number(x.price) > 0 ? x.price : "" });
  };
  const invoiced = p.kind === "service" || (sale && head.stage === "invoice"), payable = p.canPay && (invoiced || (buy && true));
  const sum = lines.reduce((t, l) => t + lineSen(l.quantity || "0", l.unit_price || "0", l.discount || "0") + (buy ? toSen(l.tax_amount || "0") ?? 0 : 0), 0) - (buy ? 0 : toSen(head.discount || "0") ?? 0);
  const total = fromSen(Math.max(0, sum)), paidSum = addSen(paid(pays).map((x) => x.amount));
  const partyWord = buy ? "Supplier or seller" : "Customer";
  const parties = [...p.parties, ...added.filter((a) => !p.parties.some((x) => x.value === a.value))];
  const err = (n: string) => errors[n] && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{errors[n]}</p>;
  const newParty: Field[] = [{ name: "name", label: "Name", required: true }, { name: "phone", label: "Phone", type: "tel" }, { name: "email", label: "Email", type: "email" }];

  const productOptions: Option[] = [
    ...(sale ? [{ value: OTHER, label: "Other charge (not a stock item)", hint: "Service, delivery, custom work" }] : []),
    ...(p.products ?? []).filter((x) => buy || head.stage !== "invoice" || x.stock > 0).map((x) => ({ value: x.id, label: x.name, hint: `${x.sku} · ${x.classification} · ${x.stock} in stock${buy ? "" : ` · RM ${amount(x.price)}`}` })),
  ];

  const save = () => {
    const items = lines.map((l) => buy
      ? { product_id: l.product_id, quantity: l.quantity, unit_cost: l.unit_price, tax_amount: l.tax_amount, serial_number: l.serial_number, condition: find(l.product_id)?.tracked ? l.condition : "", seller_name: l.seller_name, listing_price: l.listing_price }
      : { product_id: l.product_id === OTHER ? "" : l.product_id, inventory_item_id: l.inventory_item_id, description: l.description, activity_id: l.product_id === OTHER ? l.activity_id : "", quantity: l.quantity, unit_price: l.unit_price, discount: l.discount });
    const common = { date: head.date, due_date: head.due_date, notes: head.notes, items, payments: payable ? paid(pays) : [] };
    if (sale && lines.some((l) => !l.product_id)) return send({ ...common, items: [], stage: head.stage });
    send(buy ? { ...common, supplier_id: head.party, supplier_invoice_number: head.supplier_invoice_number, receive_now: head.received, location_id: head.location_id } : sale ? { ...common, stage: head.stage, customer_id: head.party, valid_until: head.valid_until, discount: head.discount } : { ...common, customer_id: head.party, discount: head.discount },
      (d) => router.push(buy ? `/purchases/${d.id}` : sale ? (d.invoice_id ? `/invoices/${d.invoice_id}` : `/sales/${d.id}`) : `/invoices/${d.id}`));
  };

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-5">
      <div ref={top} className="empty:hidden">{error && <Alert variant="error">{error}</Alert>}</div>
      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 sm:p-5">
        {sale && <div className="space-y-1.5"><Label htmlFor="stage">What is this?</Label><Select id="stage" value={head.stage} onChange={(e) => h({ stage: e.target.value })}><option value="invoice">Sale (invoice and take stock out now)</option><option value="order">Order (reserve, invoice later)</option><option value="quotation">Quotation (price only)</option></Select></div>}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between"><Label htmlFor="party">{partyWord}</Label>
            {p.canAddParty && <FormDialog op={buy ? "save_supplier" : "save_customer"} title={buy ? "New supplier" : "New customer"} button={<><Plus aria-hidden /> New</>} variant="link" size="sm" fields={buy ? [...newParty, { name: "supplier_type", label: "Type", type: "select", required: true, options: [{ value: "company", label: "Company" }, { value: "individual", label: "Individual seller" }] }] : newParty} initial={{ supplier_type: "company" }} fixed={{ is_active: true }}
              onSaved={(d) => { const id = String(d.id); setAdded((a) => [...a, { value: id, label: "Just added" }]); h({ party: id }); }} />}
          </div>
          <Combo id="party" value={head.party} options={parties} onChange={(v) => h({ party: v })} placeholder={sale ? "Walk-in customer if left empty" : "Choose"} invalid={!!(errors.customer_id ?? errors.supplier_id)} clearable={sale} />
          {err("customer_id")}{err("supplier_id")}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
          <div className="space-y-1.5"><Label htmlFor="date">Date</Label><Input id="date" type="date" max={p.today} value={head.date} onChange={(e) => h({ date: e.target.value })} />{err("date")}</div>
          {sale && head.stage === "quotation" ? <div className="space-y-1.5"><Label htmlFor="valid">Valid until</Label><Input id="valid" type="date" value={head.valid_until} onChange={(e) => h({ valid_until: e.target.value })} /></div>
            : <div className="space-y-1.5"><Label htmlFor="due">Payment due</Label><Input id="due" type="date" value={head.due_date} onChange={(e) => h({ due_date: e.target.value })} /></div>}
          {buy && <div className="space-y-1.5"><Label htmlFor="sin">Supplier invoice no.</Label><Input id="sin" value={head.supplier_invoice_number} onChange={(e) => h({ supplier_invoice_number: e.target.value })} /></div>}
          {buy && <div className="space-y-1.5"><Label htmlFor="loc">Stock location</Label><Select id="loc" value={head.location_id} onChange={(e) => h({ location_id: e.target.value })}>{p.places?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>}
        </div>
        {!head.due_date && !(sale && head.stage === "quotation") && <p className="text-xs text-muted-foreground sm:col-span-2">Leave the due date empty for {p.dueDays === 0 ? "payment today" : `${p.dueDays} days`}.</p>}
        {buy && <label className="flex min-h-11 items-center gap-3 text-sm font-medium sm:col-span-2"><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={head.received} onChange={(e) => h({ received: e.target.checked })} /> The goods are here: add them to stock now</label>}
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Items</h2>
        {err("items")}
        {lines.map((l, i) => {
          const x = find(l.product_id), other = p.kind === "service" || l.product_id === OTHER, e = (n: string) => err(`items.${i}.${n}`);
          return (
            <div key={l.k} className="rounded-xl border bg-card p-4" data-line={i}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                {p.kind !== "service" && <div className="col-span-2 space-y-1.5 sm:col-span-6"><Label htmlFor={`p${i}`}>Product</Label><Combo id={`p${i}`} value={l.product_id} options={productOptions} onChange={(v) => choose(l.k, v)} placeholder="Choose a product" invalid={!!errors[`items.${i}.product_id`] || (!!error && !l.product_id)} />{e("product_id")}</div>}
                {sale && x?.tracked && <div className="col-span-2 space-y-1.5 sm:col-span-6"><Label htmlFor={`piece${i}`}>Which one?</Label><Select id={`piece${i}`} value={l.inventory_item_id} onChange={(ev) => { const it = x.pieces.find((y) => y.id === ev.target.value); set(l.k, { inventory_item_id: ev.target.value, unit_price: it?.price ?? l.unit_price }); }}><option value="">Choose the piece</option>{x.pieces.map((y) => <option key={y.id} value={y.id}>{y.label} · RM {amount(y.price)}</option>)}</Select></div>}
                {other && <div className="col-span-2 space-y-1.5 sm:col-span-4"><Label htmlFor={`d${i}`}>Description</Label><Input id={`d${i}`} value={l.description} onChange={(ev) => set(l.k, { description: ev.target.value })} />{e("description")}</div>}
                {l.product_id === OTHER && <div className="col-span-2 space-y-1.5"><Label htmlFor={`act${i}`}>Activity</Label><Select id={`act${i}`} value={l.activity_id} onChange={(ev) => set(l.k, { activity_id: ev.target.value })}>{p.activities?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>}
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`q${i}`}>Quantity</Label><Input id={`q${i}`} className="num" inputMode="decimal" value={l.quantity} disabled={x?.tracked} onChange={(ev) => set(l.k, { quantity: ev.target.value })} />{e("quantity")}</div>
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`u${i}`}>{buy ? "Cost each (RM)" : "Price each (RM)"}</Label><Input id={`u${i}`} className="num" inputMode="decimal" placeholder="0.00" value={l.unit_price} onChange={(ev) => set(l.k, { unit_price: ev.target.value })} />{e("unit_price")}{e("unit_cost")}</div>
                {buy ? <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`t${i}`}>Supplier tax (RM)</Label><Input id={`t${i}`} className="num" inputMode="decimal" placeholder="0.00" value={l.tax_amount} onChange={(ev) => set(l.k, { tax_amount: ev.target.value })} />{e("tax_amount")}</div>
                  : <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`c${i}`}>Discount (RM)</Label><Input id={`c${i}`} className="num" inputMode="decimal" placeholder="0.00" value={l.discount} onChange={(ev) => set(l.k, { discount: ev.target.value })} />{e("discount")}</div>}
                {buy && x?.tracked && <>
                  <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`s${i}`}>Serial number</Label><Input id={`s${i}`} value={l.serial_number} onChange={(ev) => set(l.k, { serial_number: ev.target.value })} /></div>
                  <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`cd${i}`}>Condition</Label><Select id={`cd${i}`} value={l.condition} onChange={(ev) => set(l.k, { condition: ev.target.value })}>{CONDITIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>
                  <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={`lp${i}`}>Asking price (RM)</Label><Input id={`lp${i}`} className="num" inputMode="decimal" value={l.listing_price} onChange={(ev) => set(l.k, { listing_price: ev.target.value })} /></div>
                </>}
              </div>
              <div className="mt-3 flex min-h-9 items-center justify-between text-sm"><span className="num font-semibold">RM {amount(fromSen(lineSen(l.quantity || "0", l.unit_price || "0", l.discount || "0") + (buy ? toSen(l.tax_amount || "0") ?? 0 : 0)))}</span>{lines.length > 1 && <button type="button" onClick={() => setLines((ls) => ls.filter((y) => y.k !== l.k))} className="inline-flex min-h-11 items-center gap-1.5 px-2 font-medium text-destructive"><Trash2 className="size-4" aria-hidden /> Remove</button>}</div>
            </div>
          );
        })}
        <Button type="button" variant="outline" onClick={() => setLines((ls) => [...ls, line()])}><Plus aria-hidden /> Add a line</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-4">
          {!buy && <div className="space-y-1.5"><Label htmlFor="disc">Discount on the whole bill (RM)</Label><Input id="disc" className="num" inputMode="decimal" placeholder="0.00" value={head.discount} onChange={(e) => h({ discount: e.target.value })} />{err("discount")}</div>}
          <div className="space-y-1.5"><Label htmlFor="notes">Notes</Label><Textarea id="notes" value={head.notes} onChange={(e) => h({ notes: e.target.value })} /></div>
        </div>
        {payable && <Payments rows={pays} choices={p.pay} onChange={setPays} label={buy ? "Paid to the supplier now" : "Received now"} total={sum > 0 ? total : undefined} />}
      </div>

      <div className="rounded-xl border bg-card p-4 sm:flex sm:items-center sm:justify-between">
        <div><p className="text-sm text-muted-foreground">Total{!buy && p.sst ? " before SST" : ""}</p><p className="num text-2xl font-semibold" data-total>RM {amount(total)}</p>{payable && paidSum > 0 && <p className="num text-sm text-muted-foreground">{paidSum > sum ? `RM ${amount(fromSen(paidSum - sum))} more than the total: kept as a deposit` : `Still to pay: RM ${amount(fromSen(sum - paidSum))}`}</p>}{!buy && p.sst && <p className="text-xs text-muted-foreground">SST is added from your tax rules when you save.</p>}</div>
        <Button type="submit" size="lg" className="mt-3 w-full sm:mt-0 sm:w-auto" loading={pending} disabled={!ready}>{sale ? (head.stage === "invoice" ? "Save sale" : head.stage === "order" ? "Save order" : "Save quotation") : buy ? "Save purchase" : "Create invoice"}</Button>
      </div>
    </form>
  );
}
