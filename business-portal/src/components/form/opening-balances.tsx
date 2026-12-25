"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Stat } from "@/components/data/table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { addDays, day } from "@/lib/dates";
import { canAdd, studentFor, totals, type OpeningLine, type Person, type PortalFile } from "@/lib/miy-portal";
import { fromSen, rm } from "@/lib/money";
import { useSubmit } from "@/lib/use-submit";

const money = (sen: number) => rm(fromSen(sen)), many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const box = "mt-0.5 size-5 shrink-0 accent-[var(--primary)]";

/**
 * Lessons left, money paid ahead and money owed on the first day of the books. Before that day the list is only to read; from that
 * day on the ticked lines are posted in one go (public.add_opening_lessons), each record once.
 */
export function OpeningBalances({ file, people, today, start, added, busy }: { file: PortalFile; people: Person[]; today: string; start: string; added: string[] | null; busy: boolean }) {
  const router = useRouter(), { send, pending, error } = useSubmit("add_opening_lessons");
  const [ticks, setTicks] = useState<Record<string, boolean>>({}), [who, setWho] = useState<Record<string, string>>({}), [sure, setSure] = useState(false), [result, setResult] = useState("");
  const here = people.filter((p) => p.student).sort((a, b) => a.name.localeCompare(b.name)), done = new Set(added ?? []), began = today >= start, old = !file.savedOn || file.savedOn < addDays(start, -1), open = began && added !== null && !old && !file.pastBooked.length;
  const rows = file.opening.map((o) => { const s = file.students.find((x) => x.key === o.key)!, known = studentFor(s, here), id = who[o.key] ?? known; return { o, id, known, lines: o.lines.map((l) => ({ l, was: done.has(l.ref), on: open && !!id && canAdd(l) && !done.has(l.ref) && (ticks[l.ref] ?? !l.expired) })) }; });
  const go = rows.flatMap((r) => r.lines.filter((x) => x.on).map((x) => ({ id: r.id, l: x.l }))), t = totals(file.opening), waiting = rows.filter((r) => !r.id && r.lines.some((x) => canAdd(x.l) && !x.was)).length;
  const sum = go.reduce((a, { l }) => ({ left: Math.round((a.left + l.left) * 100) / 100, ahead: a.ahead + l.paidAhead, owe: a.owe + l.owed + l.toPay }), { left: 0, ahead: 0, owe: 0 });
  const post = () => send({ date: start, saved_on: file.savedOn, items: go.slice(0, 200).map(({ id, l }) => ({ customer_id: id, ref: l.ref, name: l.what, bought: l.date, ...(l.owed ? { kind: "owed", owed: fromSen(l.owed) } : { kind: "lessons", expires: l.expires, lesson_type: l.type, left: String(l.left), value: fromSen(l.value), paid: fromSen(l.paidAhead) }) })) },
    (r) => { setResult(`Added ${many(Number(r.added), "opening balance")}: ${many(Number(r.lessons), "lesson")} left, ${rm(String(r.paid_ahead))} paid ahead, ${rm(String(r.owed))} owed to you.${Number(r.same) ? ` ${r.same} were already there.` : ""}`); setSure(false); setTicks({}); router.refresh(); });

  return (
    <section>
      <h2 className="text-base font-semibold">Opening balances, {day(start)}</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{!began ? `Only to read for now. On ${day(start)} you can add these with one button. Save a new backup file on the evening of ${day(addDays(start, -1))}, after the last lesson, and choose it here.` : added === null ? "Only to read. The owner can add these, after the latest database update." : `What was true at the end of ${day(addDays(start, -1))}. Compare it with MIY portal before you add it: this is posted to your accounts.`}{file.savedOn && ` This file was saved on ${day(file.savedOn)}.`}</p>
      {began && old && <Alert variant="error" className="mb-3">This file is too old for the opening balances: the last lessons before {day(start)} are not in it. Save a new backup in MIY portal and choose it above.</Alert>}
      {file.pastBooked.length > 0 && <Alert variant="error" className="mb-3">{many(file.pastBooked.length, "lesson")} with a past date {file.pastBooked.length === 1 ? "is" : "are"} still marked as booked: {file.pastBooked.slice(0, 8).map((x) => `${x.name} (${day(x.date)})`).join(", ")}{file.pastBooked.length > 8 && ", ..."}. In MIY portal mark them as done or cancelled, then save a new backup file. Otherwise the lessons left are too high.</Alert>}
      {file.later > 0 && <Alert className="mb-3">{many(file.later, "lesson")} given on or after {day(start)} {file.later === 1 ? "is" : "are"} not counted here. The MIY portal link brings {file.later === 1 ? "it" : "them"} in, or record {file.later === 1 ? "it" : "them"} by hand under Coaching.</Alert>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Lessons left" value={t.left} note={t.expired ? `${many(t.expired, "expired package")} not counted` : undefined} /><Stat label="Paid ahead" value={money(t.paidAhead)} note="You owe these lessons" /><Stat label="Owed for lessons given" value={money(t.owed)} note="Customers owe you" /><Stat label="Still to pay" value={money(t.toPay)} note="For lessons not given yet" /></div>
      <ul className="mt-3 divide-y rounded-xl border bg-card">
        {rows.map(({ o, id, known, lines }) => <li key={o.key} className="px-4 py-3 text-sm">
          <p className="font-medium [overflow-wrap:anywhere]">{o.name}</p>
          {open && !known && lines.some((x) => canAdd(x.l) && !x.was) && <div className="mt-1.5"><Select aria-label={`Who is ${o.name} here?`} value={id} disabled={pending} onChange={(e) => setWho((w) => ({ ...w, [o.key]: e.target.value }))}><option value="">Not here yet, or choose who</option>{here.map((p) => <option key={p.id} value={p.id}>{p.name}{p.phone_key ? `, ...${p.phone_key.slice(-4)}` : ""}</option>)}</Select></div>}
          {lines.map(({ l, was, on }) => <label key={l.ref} className="mt-1.5 flex min-h-11 items-start gap-3 py-1">{open && !was && canAdd(l) && <input type="checkbox" className={box} checked={on} disabled={!id || pending || busy} onChange={(e) => setTicks((x) => ({ ...x, [l.ref]: e.target.checked }))} />}<Line l={l} was={was} /></label>)}
        </li>)}
        {!rows.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No lessons left and nothing owed.</li>}
      </ul>
      {result && <Alert variant="success" className="mt-3">{result}</Alert>}
      {error && <Alert variant="error" className="mt-3">{error}</Alert>}
      {open && (go.length > 0 || waiting > 0) && <div className="mt-3 space-y-3">
        {waiting > 0 && <Alert>{many(waiting, "student")} above {waiting === 1 ? "is" : "are"} not in this portal yet. Add {waiting === 1 ? "this student" : "them"} first, or choose who it is.</Alert>}
        {go.length > 0 && <><div className="rounded-xl border bg-card px-4 py-3 text-sm"><p className="font-medium">You are about to add {many(go.length, "opening balance")}</p><p className="text-muted-foreground">{many(sum.left, "lesson")} left, {money(sum.ahead)} paid ahead, {money(sum.owe)} owed to you. Dated {day(start)}. It is not counted as income.</p></div>
          <label className="flex min-h-11 items-start gap-3 py-1 text-sm font-medium"><input type="checkbox" className={box} checked={sure} disabled={pending} onChange={(e) => setSure(e.target.checked)} />I compared these figures with MIY portal</label>
          <Button type="button" className="w-full" loading={pending} disabled={!sure || busy} onClick={() => { setResult(""); post(); }}>{go.length > 200 ? "Add the first 200 opening balances" : "Add opening balances"}</Button></>}
      </div>}
    </section>
  );
}

function Line({ l, was }: { l: OpeningLine; was: boolean }) {
  const facts = [l.left > 0 && l.paidAhead > 0 && `paid ahead ${money(l.paidAhead)}`, l.toPay > 0 && `${money(l.toPay)} still to pay for these`, l.owed > 0 && `owes ${money(l.owed)} for lessons given`, l.over > 0 && `paid ${money(l.over)} too much`].filter(Boolean);
  return <span className="min-w-0 flex-1 text-muted-foreground"><span className="block [overflow-wrap:anywhere]">{l.what}{l.date && `, ${day(l.date)}`} {l.expired && <Badge variant="warning">Expired</Badge>} {was && <Badge variant="neutral">Added</Badge>}</span><span className="block text-foreground">{l.left > 0 && <><b>{l.left} of {l.of} left</b>, {l.value ? `worth ${money(l.value)}` : "free"}{facts.length > 0 && ": "}</>}{facts.join(", ")}</span>
    {l.left % 1 !== 0 && <span className="block text-xs">Half a lesson: this portal counts whole lessons, so {l.left} are added for the same value.</span>}{l.expired && <span className="block text-xs">Tick it only if they may still use it.</span>}{l.over > 0 && <span className="block text-xs">Not added. Give it back or use it in MIY portal before you start.</span>}{l.left > 0 && !l.value && <span className="block text-xs">Not added. Record it as a lesson with price 0 when you give it.</span>}</span>;
}
