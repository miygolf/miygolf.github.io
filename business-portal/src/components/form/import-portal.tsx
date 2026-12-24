"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { Stat } from "@/components/data/table";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { LESSON_TYPES } from "@/lib/coaching";
import { day } from "@/lib/dates";
import { importPortal, type Imported } from "@/lib/import-actions";
import { fromSen, rm } from "@/lib/money";
import { match, normal, phoneKey, readPortal, sameName, totals, type OpeningLine, type Person, type PortalFile } from "@/lib/miy-portal";
import { useHydrated } from "@/lib/use-hydrated";
import type { Option } from "./fields";

const money = (sen: number) => rm(fromSen(sen)), many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`, AT_ONCE = 40;
const box = "size-5 shrink-0 accent-[var(--primary)]", row = "flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm";

/** The backup file is read on this device. Only the ticked names and prices are sent, and nothing is posted to the accounts. */
export function ImportPortal({ coaches, coach, people, packages, today }: { coaches: Option[]; coach: string; people: Person[]; packages: { name: string; price: string; lessons: number }[]; today: string }) {
  const router = useRouter(), ready = useHydrated();
  const [file, setFile] = useState<PortalFile | null>(null), [bad, setBad] = useState(""), [who, setWho] = useState(coach), [notes, setNotes] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({}), [types, setTypes] = useState<Record<string, string>>({}), [busy, setBusy] = useState(""), [result, setResult] = useState<Imported | null>(null);

  const pick = async (f?: File) => {
    if (!f) return; setBad(""); setResult(null); setTicks({}); setTypes({}); setFile(null);
    if (f.size > 30e6) return setBad("This file is too big to be a MIY portal backup.");
    try { const r = readPortal(await f.text(), today); if ("error" in r) setBad(r.error); else setFile(r.file); } catch { setBad("This file could not be read. Save a new backup in MIY portal and try again."); }
  };

  // Go through the list in order, so that a brother or sister with the same phone number is recognised too.
  const plan = useMemo(() => {
    const now = [...people], mine = new Set(people.map((p) => p.id));
    return (file?.students ?? []).map((s) => {
      const m = match(s, now), inFile = !!m.person && !mine.has(m.person.id), fixed = m.kind === "student";
      const start = m.kind === "new" || m.kind === "customer" || (m.kind === "phone_taken" && inFile), on = !fixed && (ticks[`s:${s.key}`] ?? start), same = sameName(s.name, now);
      const note = m.kind === "student" ? (inFile ? "Twice in this file" : "Already here") : m.kind === "customer" ? "Already a customer: becomes a student" : m.kind === "same_name" ? "This name is already here. Tick it only if this is someone else" : m.kind === "phone_taken" ? `Same phone as ${m.person.name}: the number goes into the notes` : "";
      if (on) { if (m.kind === "customer") now[now.indexOf(m.person)] = { ...m.person, student: true }; else now.push({ id: `file:${s.key}`, name: s.name, phone_key: m.kind === "phone_taken" || now.some((p) => p.phone_key && p.phone_key === phoneKey(s.phone)) ? null : phoneKey(s.phone), student: true }); }
      return { s, on, safe: start && !fixed, fixed, note, same };
    });
  }, [file, people, ticks]);
  const prices = (file?.packages ?? []).map((p) => { const here = packages.find((x) => normal(x.name) === normal(p.name)); return { p, here, on: !here && (ticks[`p:${p.key}`] ?? p.onSale) }; });
  const st = plan.filter((x) => x.on), pk = prices.filter((x) => x.on), safe = plan.filter((x) => x.safe);
  const tick = (k: string, v: boolean) => setTicks((t) => ({ ...t, [k]: v })), t = file && totals(file.opening);

  const send = async () => {
    setBad(""); setResult(null);
    const students = st.map(({ s, same }) => ({ name: s.name, phone: s.phone, since: s.since, notes: [s.phoneNote, notes && s.notes].filter(Boolean).join("\n"), same }));
    const list = pk.map(({ p }) => ({ name: p.name, type: types[p.key] ?? p.type, lessons: p.lessons, price: fromSen(p.price), days: p.days }));
    const sum: Imported = { added: 0, packages: 0, skipped: [] };
    try {
      for (let i = 0; i < Math.max(students.length, list.length); i += AT_ONCE) {
        setBusy(students.length > AT_ONCE ? `Adding ${Math.min(i + AT_ONCE, students.length)} of ${students.length}` : "Adding");
        const r = await importPortal({ coach_id: who, students: students.slice(i, i + AT_ONCE), packages: list.slice(i, i + AT_ONCE) });
        if (!r.ok) { setBad(r.error); break; }
        sum.added += r.data!.added; sum.packages += r.data!.packages; sum.skipped.push(...r.data!.skipped);
      }
    } catch { setBad("No answer from the server. Check the list below and press the button again: nobody is added twice."); }
    setBusy(""); setTicks({}); if (sum.added || sum.packages || sum.skipped.length) setResult(sum); router.refresh();
  };

  return (
    <div className="space-y-5">
      <ol className="list-decimal space-y-1 rounded-xl border bg-card py-4 pl-9 pr-4 text-sm"><li>In MIY portal: Settings, Backup &amp; restore, <b>Save backup file</b>.</li><li>Choose that file here. It is read on this device and is not uploaded.</li><li>Check the ticks and press Add.</li></ol>
      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed bg-card px-4 text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring"><FileUp className="size-4" aria-hidden />{file ? "Choose another file" : "Choose the backup file"}<input type="file" accept=".json,application/json" disabled={!ready || !!busy} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
      {bad && <Alert variant="error">{bad}</Alert>}
      {result && <Alert variant={result.skipped.length ? "info" : "success"}>Added {many(result.added, "student")} and {many(result.packages, "package")}.{result.skipped.length > 0 && <> Not added: {result.skipped.map((x) => `${x.name} (${x.why.replace(/\.$/, "")})`).join(", ")}.</>}</Alert>}
      {file && t && <>
        <section>
          <div className="mb-2.5 flex min-h-9 flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Students ({file.students.length})</h2>{(safe.length > 1 || st.length > 0) && <Button type="button" size="sm" variant="outline" onClick={() => { const on = !st.length; setTicks((o) => ({ ...o, ...Object.fromEntries((on ? safe : st).map((x) => [`s:${x.s.key}`, on])) })); }}>{st.length ? "Untick all" : "Tick all"}</Button>}</div>
          <ul className="divide-y rounded-xl border bg-card">{plan.map(({ s, on, fixed, note }) => <li key={s.key}><label className={row}><input type="checkbox" className={box} checked={on} disabled={fixed || !!busy} onChange={(e) => tick(`s:${s.key}`, e.target.checked)} /><span className="min-w-0 flex-1"><span className="block font-medium [overflow-wrap:anywhere]">{s.name}</span><span className="block text-xs text-muted-foreground">{[s.phone || (s.phoneNote ? "Phone number not clear: goes into the notes" : "No phone number"), s.last && `last lesson ${day(s.last)}`, s.outsource && "from Outsource"].filter(Boolean).join(" · ")}</span>{note && !fixed && <span className="block text-xs font-medium">{note}</span>}</span>{fixed && <Badge variant="neutral">{note}</Badge>}</label></li>)}{!file.students.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No students in this file.</li>}</ul>
          <div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="ip-coach">Coach of these students</Label><Select id="ip-coach" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a coach</option>{coaches.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></div>
            <label className="flex min-h-11 items-start gap-3 py-2 text-sm font-medium sm:pt-7"><input type="checkbox" className={box} checked={notes} onChange={(e) => setNotes(e.target.checked)} /><span>Bring your notes about students too<span className="mt-0.5 block text-xs font-normal text-muted-foreground">Their coach and your managers can read them here</span></span></label></div>
        </section>
        <section>
          <h2 className="mb-2.5 text-base font-semibold">Packages and prices ({file.packages.length})</h2>
          <ul className="divide-y rounded-xl border bg-card">{prices.map(({ p, here, on }) => <li key={p.key} className="pb-0.5"><label className={row}><input type="checkbox" className={box} checked={on} disabled={!!here || !!busy} onChange={(e) => tick(`p:${p.key}`, e.target.checked)} /><span className="min-w-0 flex-1"><span className="block font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="block text-xs text-muted-foreground">{many(p.lessons, "lesson")}{p.days ? `, valid ${p.days} days` : ""}{!p.onSale && ", not on sale now"}</span>{here && <span className="block text-xs font-medium">Already here{fromSen(p.price) !== fromSen(Math.round(Number(here.price) * 100)) && ` at ${rm(here.price)}. Change it under Packages if needed`}</span>}</span><span className="num font-semibold">{money(p.price)}</span></label>
            {on && <div className="flex items-center gap-3 px-4 pb-2.5 pl-12"><Label htmlFor={`ty-${p.key}`} className="text-xs text-muted-foreground">Type</Label><Select id={`ty-${p.key}`} value={types[p.key] ?? p.type} onChange={(e) => setTypes((o) => ({ ...o, [p.key]: e.target.value }))}>{LESSON_TYPES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</Select></div>}</li>)}{!file.packages.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No packages in this file.</li>}</ul>
        </section>
        <Button type="button" className="w-full" loading={!!busy} disabled={!ready || (!st.length && !pk.length) || (st.length > 0 && !who)} onClick={send}>{busy || `Add ${many(st.length, "student")} and ${many(pk.length, "package")}`}</Button>
        <section>
          <h2 className="text-base font-semibold">For your opening balances</h2>
          <p className="mb-3 mt-1 text-sm text-muted-foreground">Only to read: nothing below is saved or posted.{file.savedOn && ` As of ${day(file.savedOn)}, when the file was saved.`} Save a new backup on the last evening before you start, and choose it here again.</p>
          {file.pastBooked > 0 && <Alert variant="error" className="mb-3">{many(file.pastBooked, "lesson")} with a past date {file.pastBooked === 1 ? "is" : "are"} still marked as booked in MIY portal. Mark them as done or cancelled there first, or the lessons left will be too high.</Alert>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Lessons left" value={t.left} note={t.expired ? `${many(t.expired, "expired package")} not counted` : undefined} /><Stat label="Paid ahead" value={money(t.paidAhead)} note="You owe these lessons" /><Stat label="Owed for lessons given" value={money(t.owed)} note="Customers owe you" /><Stat label="Still to pay" value={money(t.toPay)} note="For lessons not given yet" /></div>
          <ul className="mt-3 divide-y rounded-xl border bg-card">{file.opening.map((o) => <li key={o.key} className="px-4 py-3 text-sm"><p className="font-medium [overflow-wrap:anywhere]">{o.name}</p>{o.lines.map((l, i) => <Line key={i} l={l} />)}</li>)}{!file.opening.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No lessons left and nothing owed.</li>}</ul>
        </section>
      </>}
    </div>
  );
}

function Line({ l }: { l: OpeningLine }) {
  const facts = [l.left > 0 && l.paidAhead > 0 && `paid ahead ${money(l.paidAhead)}`, l.toPay > 0 && `${money(l.toPay)} still to pay for these`, l.owed > 0 && `owes ${money(l.owed)} for lessons given`, l.over > 0 && `paid ${money(l.over)} too much`].filter(Boolean);
  return <div className="mt-1.5 text-muted-foreground"><p className="[overflow-wrap:anywhere]">{l.what}{l.date && `, ${day(l.date)}`} {l.expired && <Badge variant="warning">Expired</Badge>}</p><p className="text-foreground">{l.left > 0 && <><b>{l.left} of {l.of} left</b>, worth {money(l.value)}{facts.length > 0 && ": "}</>}{facts.join(", ")}</p>{l.left % 1 !== 0 && <p className="text-xs">Half a lesson: this portal counts whole lessons.</p>}</div>;
}
