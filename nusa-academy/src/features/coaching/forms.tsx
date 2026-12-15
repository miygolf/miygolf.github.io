"use client";
import { useActionState, useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { formatDateTime } from "@/lib/utils";
import {
  assignDrillAction,
  giveConsentAction,
  logPracticeAction,
  recordConsentAction,
  reviewDrillAction,
  saveAssessmentAction,
  saveDrillAction,
  saveMilestoneAction,
  saveNoteAction,
  setStageAction,
  updateAssignmentAction,
  videoFeedbackAction,
} from "./actions";
import { ASSESSMENT_TYPES, CAMERA_ANGLES, CONSENT_METHODS, DIFFICULTY, DRILL_CATEGORIES, RATING_LABEL, STAGES, categoryLabel } from "./constants";
import { BRAND } from "@/lib/brand";
import { AiSwingDraft } from "./ai-draft";

type Lesson = { id: string; starts_at: string; coach: string; programme: string };
type Coach = { id: string; name: string; primary?: boolean };

const ids = (u: string) => (k: string) => `${u}-${k}`;
const lessonText = (l: Lesson) => `${formatDateTime(l.starts_at, { weekday: "short" })} · ${l.programme} · ${l.coach}`;

function StageSelect({ id, value, name = "stage" }: { id: string; value: string; name?: string }) {
  return (
    <Select id={id} name={name} defaultValue={value}>
      {STAGES.map((s) => (
        <option key={s.key} value={s.key}>
          {s.label}
        </option>
      ))}
    </Select>
  );
}

function LessonSelect({ id, lessons, value }: { id: string; lessons: Lesson[]; value: string }) {
  return (
    <Select id={id} name="booking_id" defaultValue={value}>
      <option value="">Not linked to a lesson</option>
      {lessons.map((l) => (
        <option key={l.id} value={l.id}>
          {lessonText(l)}
        </option>
      ))}
    </Select>
  );
}

/** Staff choose which coach a new record is for (coaches use their own). */
function CoachSelect({ id, coaches, value, err }: { id: string; coaches?: Coach[]; value: string; err?: string }) {
  if (!coaches) return null;
  return (
    <Field label="Coach" htmlFor={id} error={err} hint="Who the record is from.">
      <Select id={id} name="coach_id" defaultValue={value}>
        <option value="">Lesson's coach / primary coach</option>
        {coaches.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.primary ? " (primary)" : ""}
          </option>
        ))}
      </Select>
    </Field>
  );
}

// =============================================================================
// Stage
// =============================================================================
export function StageForm({ studentId, stage }: { studentId: string; stage: string }) {
  const [state, run] = useActionState(setStageAction, null);
  const f = ids(useId());
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="student_id" value={studentId} />
      <label htmlFor={f("stage")} className="block text-sm font-medium">
        {BRAND.short} stage
      </label>
      <div className="flex gap-2">
        <StageSelect id={f("stage")} value={stage} />
        <SubmitButton variant="secondary" pendingText="Saving…">
          Set
        </SubmitButton>
      </div>
      {state?.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-sm text-success" role="status">{state.message}</p>}
    </form>
  );
}

// =============================================================================
// Lesson note
// =============================================================================
export type NoteInitial = {
  id?: string;
  booking_id?: string | null;
  stage?: string;
  lesson_date?: string;
  lesson_objectives?: string | null;
  observations?: string | null;
  technical_feedback?: string | null;
  practice_recommendations?: string | null;
  progress_summary?: string | null;
  progress_rating?: number | null;
  private_notes?: string | null;
  published_at?: string | null;
};

export function NoteForm({
  studentId,
  note,
  lessons,
  coaches,
  stage,
  today,
  bookingId,
}: {
  studentId: string;
  note?: NoteInitial;
  lessons: Lesson[];
  coaches?: Coach[];
  stage: string;
  today: string;
  bookingId?: string;
}) {
  const editing = Boolean(note?.id);
  const shared = Boolean(note?.published_at);
  const f = ids(useId());
  const { state, run, val, on, err } = useFormAction(saveNoteAction, {
    stage,
    lesson_date: today,
    booking_id: bookingId ?? "",
    ...(note
      ? {
          booking_id: note.booking_id ?? "",
          stage: note.stage,
          lesson_date: note.lesson_date,
          objectives: note.lesson_objectives,
          observations: note.observations,
          technical_feedback: note.technical_feedback,
          practice: note.practice_recommendations,
          progress_summary: note.progress_summary,
          progress_rating: note.progress_rating,
          private_notes: note.private_notes,
        }
      : {}),
    publish: shared,
  });
  const lessonDate = (id: string) => lessons.find((l) => l.id === id)?.starts_at;
  const [linked, setLinked] = useState(val("booking_id"));
  const suggested = linked && lessonDate(linked) ? new Date(lessonDate(linked)!).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" }) : null;

  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      {editing && <input type="hidden" name="id" value={note!.id} />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Lesson" htmlFor={f("booking_id")} hint="Link the notes to the lesson they are for.">
          <Select id={f("booking_id")} name="booking_id" defaultValue={val("booking_id")} onChange={(e) => setLinked(e.target.value)}>
            <option value="">Not linked to a lesson</option>
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {lessonText(l)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lesson date" htmlFor={f("lesson_date")} error={err("lesson_date")}>
          <Input
            id={f("lesson_date")}
            key={suggested ?? "none"}
            name="lesson_date"
            type="date"
            max={today}
            defaultValue={suggested ?? val("lesson_date")}
            aria-invalid={!!err("lesson_date")}
          />
        </Field>
        <Field label="Stage" htmlFor={f("stage")}>
          <StageSelect id={f("stage")} value={val("stage")} />
        </Field>
        {!editing && <CoachSelect id={f("coach_id")} coaches={coaches} value={val("coach_id")} />}
      </div>
      <Field label="Lesson objectives" htmlFor={f("objectives")} error={err("objectives")}>
        <Textarea id={f("objectives")} name="objectives" rows={2} defaultValue={val("objectives")} placeholder="What we worked on today" />
      </Field>
      <Field label="What I saw" htmlFor={f("observations")} error={err("observations")}>
        <Textarea id={f("observations")} name="observations" rows={3} defaultValue={val("observations")} />
      </Field>
      <Field label="Technical feedback" htmlFor={f("technical_feedback")} error={err("technical_feedback")}>
        <Textarea id={f("technical_feedback")} name="technical_feedback" rows={3} defaultValue={val("technical_feedback")} />
      </Field>
      <Field label="Practise before next lesson" htmlFor={f("practice")} error={err("practice")}>
        <Textarea id={f("practice")} name="practice" rows={2} defaultValue={val("practice")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label="Progress summary" htmlFor={f("progress_summary")} error={err("progress_summary")}>
          <Textarea id={f("progress_summary")} name="progress_summary" rows={2} defaultValue={val("progress_summary")} />
        </Field>
        <Field label="Progress rating" htmlFor={f("progress_rating")} error={err("progress_rating")}>
          <Select id={f("progress_rating")} name="progress_rating" defaultValue={val("progress_rating")}>
            <option value="">No rating</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} · {RATING_LABEL[n]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label="Coach-only notes"
        htmlFor={f("private_notes")}
        error={err("private_notes")}
        hint="Never shown to the student or parents."
      >
        <Textarea id={f("private_notes")} name="private_notes" rows={2} defaultValue={val("private_notes")} className="bg-paper" />
      </Field>
      {shared ? (
        <>
          <input type="hidden" name="publish" value="on" />
          <p className="text-sm text-slate">Already shared — changes show to the student straight away.</p>
        </>
      ) : (
        <Checkbox name="publish" defaultChecked={on("publish")} label="Share with the student (and parents) now — they get a notification" />
      )}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save notes" : "Save lesson notes"}</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Assessment
// =============================================================================
export type AssessmentInitial = {
  id?: string;
  booking_id?: string | null;
  stage?: string;
  assessment_type?: string;
  assessed_on?: string;
  scores?: Record<string, number>;
  strengths?: string | null;
  weaknesses?: string | null;
  goals?: string | null;
  summary?: string | null;
  handicap?: number | null;
  shared_at?: string | null;
};

type ScoreRow = { key: number; label: string; value: string };

export function AssessmentForm({
  studentId,
  a,
  lessons,
  coaches,
  stage,
  today,
}: {
  studentId: string;
  a?: AssessmentInitial;
  lessons: Lesson[];
  coaches?: Coach[];
  stage: string;
  today: string;
}) {
  const editing = Boolean(a?.id);
  const shared = Boolean(a?.shared_at);
  const f = ids(useId());
  const { state, run, val, on, err } = useFormAction(saveAssessmentAction, {
    stage,
    type: "initial",
    assessed_on: today,
    ...(a
      ? {
          booking_id: a.booking_id ?? "",
          stage: a.stage,
          type: a.assessment_type,
          assessed_on: a.assessed_on,
          strengths: a.strengths,
          weaknesses: a.weaknesses,
          goals: a.goals,
          summary: a.summary,
          handicap: a.handicap,
        }
      : {}),
    share: shared,
  });
  const areasFor = (t: string) => ASSESSMENT_TYPES.find((x) => x.key === t)?.areas ?? [];
  const start: ScoreRow[] = a?.scores && Object.keys(a.scores).length
    ? Object.entries(a.scores).map(([label, v], i) => ({ key: i, label, value: String(v) }))
    : areasFor(val("type")).map((label, i) => ({ key: i, label, value: "" }));
  const [rows, setRows] = useState<ScoreRow[]>(start);
  const [nextKey, setNextKey] = useState(start.length);
  const touched = rows.some((r) => r.value);

  function changeType(t: string) {
    if (!touched) {
      const areas = areasFor(t);
      setRows(areas.map((label, i) => ({ key: nextKey + i, label, value: "" })));
      setNextKey(nextKey + areas.length);
    }
  }

  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      {editing && <input type="hidden" name="id" value={a!.id} />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" htmlFor={f("type")} error={err("type")}>
          <Select id={f("type")} name="type" defaultValue={val("type")} onChange={(e) => changeType(e.target.value)}>
            {ASSESSMENT_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date" htmlFor={f("assessed_on")} error={err("assessed_on")}>
          <Input id={f("assessed_on")} name="assessed_on" type="date" max={today} defaultValue={val("assessed_on")} aria-invalid={!!err("assessed_on")} />
        </Field>
        <Field label="Stage" htmlFor={f("stage")}>
          <StageSelect id={f("stage")} value={val("stage")} />
        </Field>
        <Field label="Lesson (optional)" htmlFor={f("booking_id")}>
          <LessonSelect id={f("booking_id")} lessons={lessons} value={val("booking_id")} />
        </Field>
        {!editing && <CoachSelect id={f("coach_id")} coaches={coaches} value={val("coach_id")} />}
        <Field label="Handicap (optional)" htmlFor={f("handicap")} error={err("handicap")} hint="Sharing updates the student's handicap.">
          <Input id={f("handicap")} name="handicap" inputMode="decimal" defaultValue={val("handicap")} aria-invalid={!!err("handicap")} placeholder="e.g. 18.4" />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-medium">Scores (1 = needs a lot of work, 10 = excellent)</legend>
        <p className="mb-3 text-xs text-slate">Leave a score empty to skip that area.</p>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-2">
              <Input
                name="score_label"
                aria-label="Area"
                value={r.label}
                maxLength={40}
                onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, label: e.target.value } : x)))}
                className="flex-1"
              />
              <Select
                name="score_value"
                aria-label={`Score for ${r.label || "area"}`}
                value={r.value}
                onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, value: e.target.value } : x)))}
                className="w-24"
              >
                <option value="">—</option>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <Button type="button" variant="ghost" size="sm" aria-label="Remove area" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
        {rows.length < 20 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => {
              setRows([...rows, { key: nextKey, label: "", value: "" }]);
              setNextKey(nextKey + 1);
            }}
          >
            <Plus className="h-4 w-4" /> Add an area
          </Button>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Strengths" htmlFor={f("strengths")} error={err("strengths")}>
          <Textarea id={f("strengths")} name="strengths" rows={2} defaultValue={val("strengths")} />
        </Field>
        <Field label="To improve" htmlFor={f("weaknesses")} error={err("weaknesses")}>
          <Textarea id={f("weaknesses")} name="weaknesses" rows={2} defaultValue={val("weaknesses")} />
        </Field>
        <Field label="Goals" htmlFor={f("goals")} error={err("goals")}>
          <Textarea id={f("goals")} name="goals" rows={2} defaultValue={val("goals")} />
        </Field>
        <Field label="Summary" htmlFor={f("summary")} error={err("summary")}>
          <Textarea id={f("summary")} name="summary" rows={2} defaultValue={val("summary")} />
        </Field>
      </div>
      {shared ? (
        <>
          <input type="hidden" name="share" value="on" />
          <p className="text-sm text-slate">Already shared — changes show to the student straight away.</p>
        </>
      ) : (
        <Checkbox name="share" defaultChecked={on("share")} label="Share with the student (and parents) now" />
      )}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save assessment" : "Save assessment"}</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Milestone
// =============================================================================
export function MilestoneForm({
  studentId,
  m,
  stage,
}: {
  studentId: string;
  m?: { id: string; stage: string; title: string; description: string | null; target_date: string | null };
  stage: string;
}) {
  const f = ids(useId());
  const { state, run, val, err } = useFormAction(saveMilestoneAction, { stage, ...(m ?? {}) });
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      {m && <input type="hidden" name="id" value={m.id} />}
      <FormMessage state={state} />
      <Field label="Milestone" htmlFor={f("title")} error={err("title")}>
        <Input id={f("title")} name="title" defaultValue={val("title")} aria-invalid={!!err("title")} placeholder="e.g. Break 100 on a full round" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stage" htmlFor={f("stage")}>
          <StageSelect id={f("stage")} value={val("stage")} />
        </Field>
        <Field label="Target date (optional)" htmlFor={f("target_date")} error={err("target_date")}>
          <Input id={f("target_date")} name="target_date" type="date" defaultValue={val("target_date")} />
        </Field>
      </div>
      <Field label="Details (optional)" htmlFor={f("description")} error={err("description")}>
        <Textarea id={f("description")} name="description" rows={2} defaultValue={val("description")} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{m ? "Save milestone" : "Add milestone"}</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Drill (library / coach's own)
// =============================================================================
export type DrillInitial = {
  id?: string;
  title?: string;
  category?: string;
  description?: string;
  difficulty?: string;
  objectives?: string | null;
  repetitions?: number | null;
  duration_minutes?: number | null;
  video_url?: string | null;
  nusa_stage?: string;
  is_library?: boolean;
  is_active?: boolean;
};

export function DrillForm({ drill, back, canLibrary }: { drill?: DrillInitial; back: string; canLibrary: boolean }) {
  const editing = Boolean(drill?.id);
  const f = ids(useId());
  const { state, run, val, on, err } = useFormAction(saveDrillAction, {
    category: "full_swing",
    difficulty: "beginner",
    stage: "strengthen",
    is_library: canLibrary,
    is_active: true,
    ...(drill ? { ...drill, stage: drill.nusa_stage } : {}),
  });
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="back" value={back} />
      {editing && <input type="hidden" name="id" value={drill!.id} />}
      {editing && <input type="hidden" name="is_active_present" value="1" />}
      <FormMessage state={state} />
      <Field label="Drill name" htmlFor={f("title")} error={err("title")}>
        <Input id={f("title")} name="title" defaultValue={val("title")} aria-invalid={!!err("title")} placeholder="e.g. Gate putting drill" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Category" htmlFor={f("category")} error={err("category")}>
          <Select id={f("category")} name="category" defaultValue={val("category")}>
            {DRILL_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Level" htmlFor={f("difficulty")}>
          <Select id={f("difficulty")} name="difficulty" defaultValue={val("difficulty")}>
            {DIFFICULTY.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Stage" htmlFor={f("stage")}>
          <StageSelect id={f("stage")} value={val("stage")} />
        </Field>
      </div>
      <Field label="How to do it" htmlFor={f("description")} error={err("description")}>
        <Textarea id={f("description")} name="description" rows={4} defaultValue={val("description")} />
      </Field>
      <Field label="What it trains (optional)" htmlFor={f("objectives")} error={err("objectives")}>
        <Textarea id={f("objectives")} name="objectives" rows={2} defaultValue={val("objectives")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Repetitions (optional)" htmlFor={f("repetitions")} error={err("repetitions")}>
          <Input id={f("repetitions")} name="repetitions" inputMode="numeric" defaultValue={val("repetitions")} aria-invalid={!!err("repetitions")} />
        </Field>
        <Field label="Minutes (optional)" htmlFor={f("duration_minutes")} error={err("duration_minutes")}>
          <Input id={f("duration_minutes")} name="duration_minutes" inputMode="numeric" defaultValue={val("duration_minutes")} aria-invalid={!!err("duration_minutes")} />
        </Field>
      </div>
      <Field label="Demo video link (optional)" htmlFor={f("video_url")} error={err("video_url")} hint="A full https:// link, e.g. YouTube.">
        <Input id={f("video_url")} name="video_url" type="url" inputMode="url" defaultValue={val("video_url")} aria-invalid={!!err("video_url")} placeholder="https://" />
      </Field>
      {canLibrary ? (
        <Checkbox name="is_library" defaultChecked={on("is_library")} label="In the academy library (every coach can assign it)" />
      ) : (
        <p className="text-xs text-slate">Your own drill — only you can assign it. The academy can add it to the library.</p>
      )}
      {editing && <Checkbox name="is_active" defaultChecked={on("is_active")} label="Active (can be assigned)" />}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save drill" : "Add drill"}</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Assign a drill / edit an assignment / review
// =============================================================================
export function AssignDrillForm({
  studentId,
  drills,
  lessons,
  coaches,
  today,
}: {
  studentId: string;
  drills: { id: string; title: string; category: string; is_library: boolean; repetitions: number | null }[];
  lessons: Lesson[];
  coaches?: Coach[];
  today: string;
}) {
  const f = ids(useId());
  const { state, run, val, err } = useFormAction(assignDrillAction, {});
  const library = drills.filter((d) => d.is_library);
  const own = drills.filter((d) => !d.is_library);
  const group = (list: typeof drills) =>
    list.map((d) => (
      <option key={d.id} value={d.id}>
        {d.title} · {categoryLabel(d.category)}
      </option>
    ));
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      <FormMessage state={state} />
      <Field label="Drill" htmlFor={f("drill_id")} error={err("drill_id")}>
        <Select id={f("drill_id")} name="drill_id" defaultValue={val("drill_id")} aria-invalid={!!err("drill_id")}>
          <option value="">Choose a drill…</option>
          {library.length > 0 && <optgroup label="Academy library">{group(library)}</optgroup>}
          {own.length > 0 && <optgroup label="My drills">{group(own)}</optgroup>}
        </Select>
      </Field>
      <Field label="Instructions for the student (optional)" htmlFor={f("instructions")} error={err("instructions")}>
        <Textarea id={f("instructions")} name="instructions" rows={2} defaultValue={val("instructions")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Target repetitions (optional)" htmlFor={f("target_repetitions")} error={err("target_repetitions")}>
          <Input id={f("target_repetitions")} name="target_repetitions" inputMode="numeric" defaultValue={val("target_repetitions")} aria-invalid={!!err("target_repetitions")} />
        </Field>
        <Field label="Due (optional)" htmlFor={f("due_on")} error={err("due_on")}>
          <Input id={f("due_on")} name="due_on" type="date" min={today} defaultValue={val("due_on")} aria-invalid={!!err("due_on")} />
        </Field>
        <Field label="From lesson (optional)" htmlFor={f("booking_id")}>
          <LessonSelect id={f("booking_id")} lessons={lessons} value={val("booking_id")} />
        </Field>
        <CoachSelect id={f("coach_id")} coaches={coaches} value={val("coach_id")} />
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Assigning…">Assign drill</SubmitButton>
      </div>
    </form>
  );
}

export function AssignmentEditForm({ a, today }: { a: { id: string; instructions: string | null; target_repetitions: number | null; due_on: string | null }; today: string }) {
  const f = ids(useId());
  const { state, run, val, err } = useFormAction(updateAssignmentAction, a);
  return (
    <form action={run} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={a.id} />
      <FormMessage state={state} />
      <Field label="Instructions" htmlFor={f("instructions")} error={err("instructions")}>
        <Textarea id={f("instructions")} name="instructions" rows={2} defaultValue={val("instructions")} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Target repetitions" htmlFor={f("target_repetitions")} error={err("target_repetitions")}>
          <Input id={f("target_repetitions")} name="target_repetitions" inputMode="numeric" defaultValue={val("target_repetitions")} />
        </Field>
        <Field label="Due" htmlFor={f("due_on")} error={err("due_on")}>
          <Input id={f("due_on")} name="due_on" type="date" min={today} defaultValue={val("due_on")} />
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm" variant="secondary" pendingText="Saving…">
          Save changes
        </SubmitButton>
      </div>
    </form>
  );
}

export function ReviewForm({ id }: { id: string }) {
  const f = ids(useId());
  const { state, run, val, err } = useFormAction(reviewDrillAction, {});
  return (
    <form action={run} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={id} />
      <FormMessage state={state} />
      <Field label="Your review" htmlFor={f("review")} error={err("review")} hint="The student sees this and the drill closes.">
        <Textarea id={f("review")} name="review" rows={2} defaultValue={val("review")} aria-invalid={!!err("review")} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton size="sm" pendingText="Sending…">
          Send review
        </SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Practice log (student / guardian)
// =============================================================================
export function PracticeForm({ studentDrillId, today, done }: { studentDrillId: string; today: string; done: boolean }) {
  const f = ids(useId());
  const { state, run, val, on, err } = useFormAction(logPracticeAction, { practised_on: today });
  const [finish, setFinish] = useState(on("mark_complete"));
  const min = new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86400000).toISOString().slice(0, 10);
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_drill_id" value={studentDrillId} />
      <FormMessage state={state} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Date" htmlFor={f("practised_on")} error={err("practised_on")} className="col-span-2 sm:col-span-1">
          <Input id={f("practised_on")} name="practised_on" type="date" min={min} max={today} defaultValue={val("practised_on")} />
        </Field>
        <Field label="Reps" htmlFor={f("repetitions")} error={err("repetitions")}>
          <Input id={f("repetitions")} name="repetitions" inputMode="numeric" defaultValue={val("repetitions")} aria-invalid={!!err("repetitions")} />
        </Field>
        <Field label="Minutes" htmlFor={f("duration_minutes")} error={err("duration_minutes")}>
          <Input id={f("duration_minutes")} name="duration_minutes" inputMode="numeric" defaultValue={val("duration_minutes")} aria-invalid={!!err("duration_minutes")} />
        </Field>
        <Field label="Success %" htmlFor={f("success_rate")} error={err("success_rate")} className="col-span-2 sm:col-span-1">
          <Input id={f("success_rate")} name="success_rate" inputMode="numeric" defaultValue={val("success_rate")} placeholder="0–100" />
        </Field>
      </div>
      <Field label="How did it go? (optional)" htmlFor={f("feedback")} error={err("feedback")}>
        <Textarea id={f("feedback")} name="feedback" rows={2} defaultValue={val("feedback")} />
      </Field>
      {!done && (
        <Checkbox
          name="mark_complete"
          checked={finish}
          onChange={(e) => setFinish(e.target.checked)}
          label="I've finished this drill — send it to my coach for review"
        />
      )}
      {finish && !done && (
        <Field label="How useful was it? (optional)" htmlFor={f("rating")}>
          <Select id={f("rating")} name="rating" defaultValue={val("rating")}>
            <option value="">No rating</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {"★".repeat(n)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Log practice</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Video consent
// =============================================================================
export function ConsentForm({ studentId, name, junior }: { studentId: string; name: string; junior: boolean }) {
  const [state, run] = useActionState(giveConsentAction, null);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="student_id" value={studentId} />
      <FormMessage state={state} />
      <Checkbox
        name="agree"
        label={
          junior
            ? `As ${name}'s parent / guardian, I agree that the academy may record swing videos of ${name} for coaching. Videos are private: only ${name}'s coaches, the academy and our family can see them.`
            : "I agree that the academy may record swing videos of me for coaching. Videos are private: only my coaches, the academy and I can see them."
        }
      />
      <SubmitButton pendingText="Saving…">Give consent</SubmitButton>
    </form>
  );
}

export function StaffConsentForm({ studentId }: { studentId: string }) {
  const f = ids(useId());
  const { state, run, val, err } = useFormAction(recordConsentAction, { method: "paper_form" });
  return (
    <form action={run} className="space-y-3" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="How it was given" htmlFor={f("method")} error={err("method")}>
          <Select id={f("method")} name="method" defaultValue={val("method")}>
            {CONSENT_METHODS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Given by" htmlFor={f("given_by")} error={err("given_by")} hint="The student, or the parent for a junior.">
          <Input id={f("given_by")} name="given_by" defaultValue={val("given_by")} aria-invalid={!!err("given_by")} />
        </Field>
      </div>
      <SubmitButton variant="secondary" pendingText="Saving…">
        Record consent
      </SubmitButton>
    </form>
  );
}

// =============================================================================
// Video feedback (coach)
// =============================================================================
export function VideoFeedbackForm({
  v,
  familyUpload,
  ai = null,
}: {
  v: { id: string; storage_path: string; coach_feedback: string | null; technical_observations: string | null; is_shared: boolean; title: string | null; camera_angle: string | null; club: string | null };
  familyUpload: boolean;
  /** This month's AI drafts, or null when AI drafts are not set up. */
  ai?: { used: number; limit: number } | null;
}) {
  const f = ids(useId());
  const { state, run, val, on, err } = useFormAction(videoFeedbackAction, {
    feedback: v.coach_feedback,
    observations: v.technical_observations,
    shared: v.is_shared,
    title: v.title,
    camera_angle: v.camera_angle,
    club: v.club,
  });
  // The AI draft only fills these boxes; the coach edits and saves as usual.
  const fill = (feedback: string, observations: string) => {
    for (const [key, value] of [["feedback", feedback], ["observations", observations]] as const) {
      const el = document.getElementById(f(key)) as HTMLTextAreaElement | null;
      if (el) el.value = value;
    }
    document.getElementById(f("feedback"))?.focus();
  };
  return (
    <form action={run} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={v.id} />
      <FormMessage state={state} />
      {ai && <AiSwingDraft videoId={v.id} path={v.storage_path} usage={ai} onUse={fill} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Title" htmlFor={f("title")} error={err("title")}>
          <Input id={f("title")} name="title" defaultValue={val("title")} />
        </Field>
        <Field label="Camera" htmlFor={f("camera_angle")}>
          <Select id={f("camera_angle")} name="camera_angle" defaultValue={val("camera_angle")}>
            <option value="">—</option>
            {CAMERA_ANGLES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Club" htmlFor={f("club")} error={err("club")}>
          <Input id={f("club")} name="club" defaultValue={val("club")} placeholder="e.g. 7 iron" />
        </Field>
      </div>
      <Field label="Feedback for the student" htmlFor={f("feedback")} error={err("feedback")}>
        <Textarea id={f("feedback")} name="feedback" rows={5} defaultValue={val("feedback")} />
      </Field>
      <Field label="Technical observations" htmlFor={f("observations")} error={err("observations")}>
        <Textarea id={f("observations")} name="observations" rows={3} defaultValue={val("observations")} />
      </Field>
      {familyUpload ? (
        <>
          <input type="hidden" name="shared" value="on" />
          <p className="text-xs text-slate">Uploaded by the family, so they always see it and your feedback.</p>
        </>
      ) : (
        <Checkbox name="shared" defaultChecked={on("shared")} label="Student and parents can see this video and feedback" />
      )}
      <div className="flex justify-end">
        <SubmitButton size="sm" pendingText="Saving…">
          Save feedback
        </SubmitButton>
      </div>
    </form>
  );
}
