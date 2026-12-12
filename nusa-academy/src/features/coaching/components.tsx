import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn, formatDate } from "@/lib/utils";
import { StageBadge } from "@/features/journey/stage-badge";
import { DRILL_STATUS, RATING_LABEL, assessmentLabel, categoryLabel } from "./constants";
import type { AssessmentRow, AssignmentRow, NoteRow } from "./queries";

export { Disclosure } from "./disclosure";

export function TabNav({ href, tabs, current }: { href: string; tabs: readonly { key: string; label: string; count?: number }[]; current: string }) {
  const join = href.includes("?") ? "&" : "?";
  return (
    <nav aria-label="Sections" className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1 rounded-xl border border-mist bg-paper p-1">
        {tabs.map((t) => (
          <li key={t.key}>
            <Link
              href={`${href}${join}tab=${t.key}`}
              aria-current={current === t.key ? "page" : undefined}
              className={cn(
                "block rounded-lg px-3 py-1.5 text-sm whitespace-nowrap",
                current === t.key ? "bg-white font-medium text-ink shadow-sm" : "text-slate hover:text-ink",
              )}
            >
              {t.label}
              {t.count ? <span className="ml-1 text-xs text-slate">{t.count}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function TextBlock({ label, text, muted }: { label: string; text: string | null | undefined; muted?: boolean }) {
  if (!text) return null;
  return (
    <div className={cn(muted && "rounded-xl bg-paper p-3")}>
      <p className="text-xs font-medium tracking-wide text-slate uppercase">{label}</p>
      <p className="mt-1 text-sm whitespace-pre-line">{text}</p>
    </div>
  );
}

export function ScoreBars({ scores }: { scores: Record<string, number> }) {
  const entries = Object.entries(scores ?? {});
  if (entries.length === 0) return null;
  return (
    <ul className="space-y-2">
      {entries.map(([k, v]) => (
        <li key={k} className="grid grid-cols-[minmax(0,8rem)_1fr_2rem] items-center gap-3 text-sm">
          <span className="truncate text-slate">{k}</span>
          <span className="h-2 overflow-hidden rounded-full bg-mist">
            <span className="block h-full rounded-full bg-ink" style={{ width: `${Math.max(0, Math.min(10, v)) * 10}%` }} />
          </span>
          <span className="text-right font-medium tabular-nums">{v}</span>
        </li>
      ))}
    </ul>
  );
}

/** A lesson note as the student (or coach) reads it. */
export function NoteView({ n, showPrivate }: { n: NoteRow; showPrivate?: boolean }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge stage={n.stage} />
        <span className="text-xs text-slate">
          {formatDate(n.lesson_date)} · {n.coaches?.display_name ?? "Coach"}
        </span>
        {n.progress_rating ? <Badge tone="silver">{RATING_LABEL[n.progress_rating]}</Badge> : null}
      </div>
      <TextBlock label="Lesson objectives" text={n.lesson_objectives} />
      <TextBlock label="What the coach saw" text={n.observations} />
      <TextBlock label="Technical feedback" text={n.technical_feedback} />
      <TextBlock label="Practise before next lesson" text={n.practice_recommendations} muted />
      <TextBlock label="Progress" text={n.progress_summary} />
      {showPrivate && n.private_notes && (
        <div className="rounded-xl border border-warning/20 bg-warning-soft p-3">
          <p className="text-xs font-medium tracking-wide text-warning uppercase">Coach only</p>
          <p className="mt-1 text-sm whitespace-pre-line">{n.private_notes}</p>
        </div>
      )}
    </div>
  );
}

export function AssessmentView({ a }: { a: AssessmentRow }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge stage={a.stage} />
        <span className="text-xs text-slate">
          {formatDate(a.assessed_on)} · {a.coaches?.display_name ?? "Coach"}
        </span>
        {a.handicap !== null && <Badge tone="silver">Handicap {a.handicap}</Badge>}
      </div>
      <ScoreBars scores={a.scores} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBlock label="Strengths" text={a.strengths} />
        <TextBlock label="To improve" text={a.weaknesses} />
        <TextBlock label="Goals" text={a.goals} />
        <TextBlock label="Summary" text={a.summary} />
      </div>
    </div>
  );
}

export const assessmentTitle = (a: AssessmentRow) => assessmentLabel(a.assessment_type);

export function DrillStatus({ status }: { status: string }) {
  const s = DRILL_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function practiceTotals(a: AssignmentRow) {
  const reps = a.practice_logs.reduce((t, l) => t + (l.repetitions ?? 0), 0);
  const mins = a.practice_logs.reduce((t, l) => t + (l.duration_minutes ?? 0), 0);
  return { sessions: a.practice_logs.length, reps, mins, last: a.practice_logs[0]?.practised_on ?? null };
}

export function DrillFacts({ a }: { a: AssignmentRow }) {
  const t = practiceTotals(a);
  return (
    <span className="block text-xs text-slate">
      {a.drills ? categoryLabel(a.drills.category) : "Drill"}
      {a.target_repetitions ? ` · target ${a.target_repetitions} reps` : ""}
      {a.due_on ? ` · due ${formatDate(a.due_on)}` : ""}
      {` · ${t.sessions} practice${t.sessions === 1 ? "" : "s"}`}
      {t.reps ? ` · ${t.reps} reps` : ""}
      {t.mins ? ` · ${t.mins} min` : ""}
      {t.last ? ` · last ${formatDate(t.last)}` : ""}
    </span>
  );
}
