"use client";
import { useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { reminder, type Lang, type Owed, type Tone } from "@/lib/remind";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import { waNumber } from "./share";

const KEY = "remind-lang";
const saved = (): Lang => { try { return localStorage.getItem(KEY) === "en" ? "en" : "ms"; } catch { return "ms"; } };
/** Writes the reminder, lets the person change it, then opens WhatsApp. Sending is always done by the person. */
export function Remind({ customer, business, pay }: { customer: { id: string; name: string; phone: string | null; total: string; days: number; reminders: number; invoices: Owed[] }; business: string; pay: string }) {
  const ready = useHydrated(), { send, pending } = useSubmit("log_reminder"), [open, setOpen] = useState(false);
  const [lang, setLang] = useState<Lang>("ms"), [tone, setTone] = useState<Tone>("gentle"), [text, setText] = useState("");
  const write = (l: Lang, t: Tone) => { setLang(l); setTone(t); setText(reminder({ name: customer.name, business, invoices: customer.invoices, total: customer.total, days: customer.days, pay, lang: l, tone: t })); };
  const number = waNumber(customer.phone), log = () => send({ customer_id: customer.id, amount: customer.total }, () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={(on) => { if (on) write(saved(), customer.reminders > 1 || customer.days > 30 ? "firm" : "gentle"); setOpen(on); }}>
      <DialogTrigger asChild><Button type="button" size="sm" disabled={!ready}><MessageCircle aria-hidden /> Remind</Button></DialogTrigger>
      <DialogContent title={`Remind ${customer.name}`} description="Read it, change what you like, then send it yourself in WhatsApp." footer={<><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="button" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(text); toast.success("Copied"); } catch { toast.error("This browser could not copy it. Select the text instead."); } }}><Copy aria-hidden /> Copy</Button>
        <Button type="button" loading={pending} disabled={!text.trim()} onClick={() => { window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, "_blank", "noopener"); log(); }}><MessageCircle aria-hidden /> WhatsApp</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="r-lang">Language</Label><Select id="r-lang" value={lang} onChange={(e) => { const l = e.target.value as Lang; try { localStorage.setItem(KEY, l); } catch { /* private mode */ } write(l, tone); }}><option value="ms">Bahasa Melayu</option><option value="en">English</option></Select></div>
          <div className="space-y-1.5"><Label htmlFor="r-tone">Tone</Label><Select id="r-tone" value={tone} onChange={(e) => write(lang, e.target.value as Tone)}><option value="gentle">Friendly</option><option value="firm">Firm</option></Select></div>
          <div className="col-span-2 space-y-1.5"><Label htmlFor="r-text">Message</Label><Textarea id="r-text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-64" />
            {!number && <p className="text-xs font-medium text-warning">No phone number is saved for this customer. WhatsApp will ask who to send it to.</p>}{!pay.trim() && <p className="text-xs text-muted-foreground">Tip: add your bank details in Business Settings, Documents, and they appear here by themselves.</p>}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
