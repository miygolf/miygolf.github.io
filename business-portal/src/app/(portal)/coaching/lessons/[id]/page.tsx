import Link from "next/link";
import { Facts, PageHead, Section } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { lessonType } from "@/lib/coaching";
import { db, one, payChoices, rows } from "@/lib/data";
import { dateTime, isoToLocal } from "@/lib/dates";
import { rm } from "@/lib/money";
export default async function Lesson({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("coaching.view"), { id } = await params, d = await db();
  const s = await one(d.from("coaching_sessions").select("*, students(id, customers(name)), coaches(display_name), coaching_enrolments(package_name, purchased_sessions, completed_sessions), invoices(invoice_number, balance)").eq("id", id).single());
  const [events, places, pay] = await Promise.all([rows(d.from("coaching_session_events").select("*").eq("session_id", id).order("created_at")), rows(d.from("coaching_locations").select("name").eq("is_active", true).order("name")), payChoices(a)]);
  const open = s.status === "scheduled", edit = can(a, "coaching.record"), fixed = (action: string) => ({ session_id: id, action });
  return (
    <>
      <PageHead title={s.students?.customers?.name} sub={<span className="flex flex-wrap items-center gap-2"><Status value={s.status} />{dateTime(s.lesson_date)}</span>} back={{ href: "/coaching", label: "Lessons" }}>
        {edit && open && <>
          <FormDialog op="update_lesson" title="Lesson given" button="Complete" submit="Complete" description={s.enrolment_id ? "One lesson is taken from the package and its value becomes income." : `An invoice for ${rm(s.fee)} is made.`} fixed={fixed("complete")} fields={[{ name: "notes", label: "Coaching notes", type: "textarea" }]} initial={{ notes: s.coaching_notes ?? "" }} pay={!s.enrolment_id && pay.accounts.length ? pay : undefined} payTotal={s.enrolment_id ? undefined : Number(s.fee).toFixed(2)} />
          <FormDialog op="update_lesson" title="Move this lesson" button="Reschedule" variant="outline" submit="Move it" fixed={fixed("reschedule")} fields={[{ name: "new_at", label: "New date and time", type: "datetime", required: true }, { name: "location", label: "Location", type: "select", options: places.map((p) => ({ value: p.name, label: p.name })), none: "Same place" }, { name: "reason", label: "Reason" }]} initial={{ new_at: isoToLocal(s.lesson_date) }} />
          <FormDialog op="update_lesson" title="Student did not come" button="No-show" variant="outline" submit="Save" fixed={fixed("no_show")} fields={[{ name: "charge", label: s.enrolment_id ? "Still use one lesson from the package" : "Still charge for it", type: "check" }]} />
          <FormDialog op="update_lesson" title="Cancel this lesson" button="Cancel" variant="ghost" danger submit="Cancel it" description="Nothing is charged and no lesson is taken from the package." fixed={fixed("cancel")} fields={[{ name: "reason", label: "Reason", required: true }]} />
        </>}
        {edit && !open && <FormDialog op="update_lesson" title="Coaching notes" button="Edit notes" variant="outline" fixed={fixed("notes")} fields={[{ name: "notes", label: "Notes", type: "textarea" }]} initial={{ notes: s.coaching_notes ?? "" }} />}
        {edit && !open && can(a, "journals.reverse", "coaching.manage") && <FormDialog op="update_lesson" title="Reopen this lesson" button="Reopen" variant="ghost" danger submit="Reopen" description="For mistakes. The income is reversed and the package lesson is given back." fixed={fixed("reopen")} fields={[{ name: "reason", label: "Reason", required: true }]} />}
      </PageHead>
      <Facts items={[["Student", <Link key="s" className="text-primary hover:underline" href={`/coaching/students/${s.student_id}`}>{s.students?.customers?.name}</Link>], ["Coach", s.coaches?.display_name], ["Type", lessonType(s.lesson_type)], ["Length", `${s.duration} minutes`], ["Location", s.location], ["Package", s.coaching_enrolments && `${s.coaching_enrolments.package_name}, ${s.coaching_enrolments.completed_sessions} of ${s.coaching_enrolments.purchased_sessions} used`], ["Price", !s.enrolment_id && rm(s.fee)], ["Earned from the package", Number(s.recognised_amount) > 0 && rm(s.recognised_amount)], ["Invoice", s.invoices && <Link key="i" className="text-primary hover:underline" href={`/invoices/${s.invoice_id}`}>{s.invoices.invoice_number}{Number(s.invoices.balance) > 0 ? ` (${rm(s.invoices.balance)} unpaid)` : " (paid)"}</Link>]]} />
      {s.coaching_notes && <Section title="Coaching notes"><p className="whitespace-pre-line rounded-xl border bg-card p-4 text-sm">{s.coaching_notes}</p></Section>}
      <Section title="History"><ul className="divide-y rounded-xl border bg-card text-sm">{events.map((e) => <li key={e.id} className="px-4 py-3"><b className="font-medium">{words(e.event)}</b> <span className="text-muted-foreground">{dateTime(e.created_at)}{e.event === "rescheduled" && `, from ${dateTime(e.old_date)} to ${dateTime(e.new_date)}`}{e.reason && `. ${e.reason}`}</span></li>)}</ul></Section>
    </>
  );
}
