"use server";
import { kickOutbox } from "@/lib/notify/outbox";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/auth/access";
import { echo, failed, invalid, type ActionState } from "@/lib/errors";
import { checked, safePath, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { ASSESSMENT_KEYS, CAMERA_KEYS, CATEGORY_KEYS, DIFFICULTY_KEYS, STAGE_KEYS } from "./constants";

const refresh = () => {
  revalidatePath("/", "layout");
  kickOutbox();
};
const fail = (msg: string, fd: FormData): ActionState => ({ ok: false, error: msg, values: echo(fd) });

const id = z.guid();
const optId = z.guid().nullable();
const date = z.iso.date({ error: "Enter a valid date" });
const optDate = z.iso.date({ error: "Enter a valid date" }).nullable();
const long = (label: string, max = 4000) => z.string().max(max, `${label} is too long (max ${max.toLocaleString()} characters)`).nullable();
const whole = (label: string, min: number, max: number) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min, `${label} must be at least ${min}`)
    .max(max, `${label} must be at most ${max.toLocaleString()}`)
    .nullable();
/** Optional number field: empty → null. */
const num = (fd: FormData, k: string) => text(fd, k);

async function rpc(fn: string, args: Record<string, unknown>) {
  await requireAccess();
  const supabase = await createClient();
  return supabase.rpc(fn, args);
}

// =============================================================================
// Journey stage
// =============================================================================
export async function setStageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const sid = id.parse(fd.get("student_id"));
    const stage = z.enum(STAGE_KEYS).parse(fd.get("stage"));
    const { error } = await rpc("set_student_stage", { p_student_id: sid, p_stage: stage });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Stage updated." };
  } catch (e) {
    return failed(e, fd);
  }
}

// =============================================================================
// Lesson notes
// =============================================================================
const noteSchema = z.object({
  id: optId,
  student_id: id,
  booking_id: optId,
  coach_id: optId,
  stage: z.enum(STAGE_KEYS, { error: "Choose the stage" }),
  lesson_date: date,
  objectives: long("Lesson objectives"),
  observations: long("Observations"),
  technical_feedback: long("Technical feedback"),
  practice: long("Practice plan"),
  progress_summary: long("Progress summary"),
  progress_rating: whole("Rating", 1, 5),
  private_notes: long("Coach-only notes"),
  publish: z.boolean(),
});

export async function saveNoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = noteSchema.safeParse({
      id: text(fd, "id"),
      student_id: text(fd, "student_id"),
      booking_id: text(fd, "booking_id"),
      coach_id: text(fd, "coach_id"),
      stage: text(fd, "stage"),
      lesson_date: text(fd, "lesson_date") ?? "",
      objectives: text(fd, "objectives"),
      observations: text(fd, "observations"),
      technical_feedback: text(fd, "technical_feedback"),
      practice: text(fd, "practice"),
      progress_summary: text(fd, "progress_summary"),
      progress_rating: num(fd, "progress_rating"),
      private_notes: text(fd, "private_notes"),
      publish: checked(fd, "publish"),
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    const { error } = await rpc("save_coaching_note", {
      p_id: d.id,
      p_student_id: d.student_id,
      p_booking_id: d.booking_id,
      p_stage: d.stage,
      p_lesson_date: d.lesson_date,
      p_objectives: d.objectives,
      p_observations: d.observations,
      p_technical_feedback: d.technical_feedback,
      p_practice: d.practice,
      p_progress_summary: d.progress_summary,
      p_progress_rating: d.progress_rating,
      p_private_notes: d.private_notes,
      p_publish: d.publish,
      p_coach_id: d.coach_id,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: d.publish ? "Saved and shared with the student." : "Saved as a draft (only coaches can see it)." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function deleteNoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { error } = await rpc("delete_coaching_note", { p_id: id.parse(fd.get("id")) });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Draft deleted." };
  } catch (e) {
    return failed(e);
  }
}

// =============================================================================
// Assessments
// =============================================================================
const assessmentSchema = z.object({
  id: optId,
  student_id: id,
  booking_id: optId,
  coach_id: optId,
  stage: z.enum(STAGE_KEYS, { error: "Choose the stage" }),
  type: z.enum(ASSESSMENT_KEYS, { error: "Choose the type of assessment" }),
  assessed_on: date,
  strengths: long("Strengths"),
  weaknesses: long("Areas to improve"),
  goals: long("Goals"),
  summary: long("Summary"),
  handicap: z.coerce
    .number({ error: "Handicap must be a number" })
    .min(-10, "Handicap must be between -10 and 54")
    .max(54, "Handicap must be between -10 and 54")
    .refine((v) => Math.abs(Math.round(v * 10) - v * 10) < 1e-6, "Use at most 1 decimal")
    .nullable(),
  share: z.boolean(),
});

function readScores(fd: FormData): { scores: Record<string, number>; error?: string } {
  const labels = fd.getAll("score_label").map((v) => String(v).trim());
  const values = fd.getAll("score_value").map((v) => String(v).trim());
  const scores: Record<string, number> = {};
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]!;
    const raw = values[i] ?? "";
    if (!label && !raw) continue;
    if (!label) return { scores, error: "Give each score a name (or clear the row)." };
    if (label.length > 40) return { scores, error: "Score names can be at most 40 characters." };
    if (!raw) continue; // area listed but not scored
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10) return { scores, error: "Scores must be whole numbers from 1 to 10." };
    if (label in scores) return { scores, error: `"${label}" is listed twice.` };
    scores[label] = n;
  }
  if (Object.keys(scores).length > 20) return { scores, error: "At most 20 scored areas." };
  return { scores };
}

export async function saveAssessmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = assessmentSchema.safeParse({
      id: text(fd, "id"),
      student_id: text(fd, "student_id"),
      booking_id: text(fd, "booking_id"),
      coach_id: text(fd, "coach_id"),
      stage: text(fd, "stage"),
      type: text(fd, "type"),
      assessed_on: text(fd, "assessed_on") ?? "",
      strengths: text(fd, "strengths"),
      weaknesses: text(fd, "weaknesses"),
      goals: text(fd, "goals"),
      summary: text(fd, "summary"),
      handicap: num(fd, "handicap"),
      share: checked(fd, "share"),
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const s = readScores(fd);
    if (s.error) return fail(s.error, fd);
    const d = p.data;
    const { error } = await rpc("save_assessment", {
      p_id: d.id,
      p_student_id: d.student_id,
      p_booking_id: d.booking_id,
      p_stage: d.stage,
      p_type: d.type,
      p_assessed_on: d.assessed_on,
      p_scores: s.scores,
      p_strengths: d.strengths,
      p_weaknesses: d.weaknesses,
      p_goals: d.goals,
      p_summary: d.summary,
      p_handicap: d.handicap,
      p_share: d.share,
      p_coach_id: d.coach_id,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: d.share ? "Assessment saved and shared." : "Assessment saved (not shared yet)." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function deleteAssessmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { error } = await rpc("delete_assessment", { p_id: id.parse(fd.get("id")) });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Assessment deleted." };
  } catch (e) {
    return failed(e);
  }
}

// =============================================================================
// Milestones
// =============================================================================
const milestoneSchema = z.object({
  id: optId,
  student_id: id,
  stage: z.enum(STAGE_KEYS, { error: "Choose the stage" }),
  title: z.string({ error: "Give the milestone a title" }).min(2, "Give the milestone a title").max(160, "Title is too long"),
  description: long("Description", 2000),
  target_date: optDate,
});

export async function saveMilestoneAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = milestoneSchema.safeParse({
      id: text(fd, "id"),
      student_id: text(fd, "student_id"),
      stage: text(fd, "stage"),
      title: text(fd, "title") ?? "",
      description: text(fd, "description"),
      target_date: text(fd, "target_date"),
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    const { error } = await rpc("save_milestone", {
      p_id: d.id,
      p_student_id: d.student_id,
      p_stage: d.stage,
      p_title: d.title,
      p_description: d.description,
      p_target_date: d.target_date,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: d.id ? "Milestone saved." : "Milestone added." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function milestoneAchievedAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const achieved = fd.get("achieved") === "1";
    const { error } = await rpc("set_milestone_achieved", { p_id: id.parse(fd.get("id")), p_achieved: achieved });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: achieved ? "Marked as reached." : "Marked as not reached." };
  } catch (e) {
    return failed(e);
  }
}

export async function deleteMilestoneAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { error } = await rpc("delete_milestone", { p_id: id.parse(fd.get("id")) });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Milestone deleted." };
  } catch (e) {
    return failed(e);
  }
}

// =============================================================================
// Drill library
// =============================================================================
const drillSchema = z.object({
  id: optId,
  title: z.string({ error: "Give the drill a title" }).min(2, "Give the drill a title").max(120, "Title is too long"),
  category: z.enum(CATEGORY_KEYS, { error: "Choose a category" }),
  description: long("Description"),
  difficulty: z.enum(DIFFICULTY_KEYS),
  objectives: long("Objectives", 2000),
  repetitions: whole("Repetitions", 1, 1000),
  duration_minutes: whole("Minutes", 1, 240),
  video_url: z
    .string()
    .max(500, "The link is too long")
    .regex(/^https:\/\/\S+$/, "The video link must start with https://")
    .nullable(),
  stage: z.enum(STAGE_KEYS),
  is_library: z.boolean(),
  is_active: z.boolean(),
});

export async function saveDrillAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const back = safePath(fd.get("back"), "/coach/drills");
  let created = false;
  try {
    const p = drillSchema.safeParse({
      id: text(fd, "id"),
      title: text(fd, "title") ?? "",
      category: text(fd, "category"),
      description: text(fd, "description"),
      difficulty: text(fd, "difficulty") ?? "beginner",
      objectives: text(fd, "objectives"),
      repetitions: num(fd, "repetitions"),
      duration_minutes: num(fd, "duration_minutes"),
      video_url: text(fd, "video_url"),
      stage: text(fd, "stage") ?? "strengthen",
      is_library: checked(fd, "is_library"),
      is_active: fd.has("is_active_present") ? checked(fd, "is_active") : true,
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    const { error } = await rpc("save_drill", {
      p_id: d.id,
      p_title: d.title,
      p_category: d.category,
      p_description: d.description,
      p_difficulty: d.difficulty,
      p_objectives: d.objectives,
      p_repetitions: d.repetitions,
      p_duration_minutes: d.duration_minutes,
      p_video_url: d.video_url,
      p_stage: d.stage,
      p_is_library: d.is_library,
      p_is_active: d.is_active,
    });
    if (error) return failed(error, fd);
    refresh();
    if (d.id) return { ok: true, message: "Drill saved. Drills already assigned keep the coach's instructions." };
    created = true;
  } catch (e) {
    return failed(e, fd);
  }
  if (created) redirect(`${back}?created=1`);
  return null;
}

// =============================================================================
// Drill assignments
// =============================================================================
const assignSchema = z.object({
  drill_id: z.guid({ error: "Choose a drill" }),
  student_id: id,
  booking_id: optId,
  coach_id: optId,
  instructions: long("Instructions", 2000),
  target_repetitions: whole("Target", 1, 10000),
  due_on: optDate,
});

export async function assignDrillAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = assignSchema.safeParse({
      drill_id: text(fd, "drill_id") ?? "",
      student_id: text(fd, "student_id"),
      booking_id: text(fd, "booking_id"),
      coach_id: text(fd, "coach_id"),
      instructions: text(fd, "instructions"),
      target_repetitions: num(fd, "target_repetitions"),
      due_on: text(fd, "due_on"),
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    const { error } = await rpc("assign_drill", {
      p_drill_id: d.drill_id,
      p_student_id: d.student_id,
      p_instructions: d.instructions,
      p_target_repetitions: d.target_repetitions,
      p_due_on: d.due_on,
      p_booking_id: d.booking_id,
      p_coach_id: d.coach_id,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Drill assigned. The student is notified." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function updateAssignmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = z
      .object({ id, instructions: long("Instructions", 2000), target: whole("Target", 1, 10000), due_on: optDate })
      .safeParse({ id: text(fd, "id"), instructions: text(fd, "instructions"), target: num(fd, "target_repetitions"), due_on: text(fd, "due_on") });
    if (!p.success) return invalid(p.error.issues, fd);
    const { error } = await rpc("update_drill_assignment", {
      p_id: p.data.id,
      p_instructions: p.data.instructions,
      p_target_repetitions: p.data.target,
      p_due_on: p.data.due_on,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function cancelAssignmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { error } = await rpc("cancel_drill_assignment", { p_id: id.parse(fd.get("id")) });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Drill cancelled." };
  } catch (e) {
    return failed(e);
  }
}

export async function reviewDrillAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = z
      .object({ id, review: z.string({ error: "Write a short review" }).min(2, "Write a short review").max(2000, "Review is too long") })
      .safeParse({ id: text(fd, "id"), review: text(fd, "review") ?? "" });
    if (!p.success) return invalid(p.error.issues, fd);
    const { error } = await rpc("review_drill", { p_id: p.data.id, p_review: p.data.review });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Review sent to the student." };
  } catch (e) {
    return failed(e, fd);
  }
}

// =============================================================================
// Practice (student / guardian)
// =============================================================================
const practiceSchema = z.object({
  student_drill_id: id,
  practised_on: date,
  repetitions: whole("Repetitions", 0, 10000),
  duration_minutes: whole("Minutes", 0, 600),
  success_rate: whole("Success rate", 0, 100),
  feedback: long("Notes", 2000),
  mark_complete: z.boolean(),
  rating: whole("Rating", 1, 5),
});

export async function logPracticeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = practiceSchema.safeParse({
      student_drill_id: text(fd, "student_drill_id"),
      practised_on: text(fd, "practised_on") ?? "",
      repetitions: num(fd, "repetitions"),
      duration_minutes: num(fd, "duration_minutes"),
      success_rate: num(fd, "success_rate"),
      feedback: text(fd, "feedback"),
      mark_complete: checked(fd, "mark_complete"),
      rating: num(fd, "rating"),
    });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    if (d.repetitions === null && d.duration_minutes === null) return fail("Enter how many repetitions or minutes you practised.", fd);
    const { error } = await rpc("log_practice", {
      p_student_drill_id: d.student_drill_id,
      p_practised_on: d.practised_on,
      p_repetitions: d.repetitions,
      p_duration_minutes: d.duration_minutes,
      p_success_rate: d.success_rate,
      p_feedback: d.feedback,
      p_mark_complete: d.mark_complete,
      p_rating: d.rating,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: d.mark_complete ? "Logged and marked done — your coach will review it." : "Practice logged. Keep it up!" };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function deletePracticeLogAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { error } = await rpc("delete_practice_log", { p_id: id.parse(fd.get("id")) });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Practice entry deleted." };
  } catch (e) {
    return failed(e);
  }
}

// =============================================================================
// Video consent and feedback
// =============================================================================
export async function giveConsentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    if (!checked(fd, "agree")) return fail("Tick the box to agree first.", fd);
    const { error } = await rpc("give_video_consent", { p_student_id: id.parse(fd.get("student_id")), p_method: "in_app", p_given_by: null });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Thank you — swing videos can now be recorded and shared." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function recordConsentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = z
      .object({
        student_id: id,
        method: z.enum(["paper_form", "verbal", "email"], { error: "Choose how consent was given" }),
        given_by: z.string({ error: "Who gave consent?" }).min(2, "Who gave consent?").max(120, "Too long"),
      })
      .safeParse({ student_id: text(fd, "student_id"), method: text(fd, "method"), given_by: text(fd, "given_by") ?? "" });
    if (!p.success) return invalid(p.error.issues, fd);
    const { error } = await rpc("give_video_consent", { p_student_id: p.data.student_id, p_method: p.data.method, p_given_by: p.data.given_by });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Consent recorded." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function videoFeedbackAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const p = z
      .object({
        id,
        feedback: long("Feedback"),
        observations: long("Technical observations"),
        shared: z.boolean(),
        title: z.string().max(120, "Title is too long").nullable(),
        camera_angle: z.enum(CAMERA_KEYS).nullable(),
        club: z.string().max(40, "Club is too long").nullable(),
      })
      .safeParse({
        id: text(fd, "id"),
        feedback: text(fd, "feedback"),
        observations: text(fd, "observations"),
        shared: checked(fd, "shared"),
        title: text(fd, "title"),
        camera_angle: text(fd, "camera_angle"),
        club: text(fd, "club"),
      });
    if (!p.success) return invalid(p.error.issues, fd);
    const d = p.data;
    const { error } = await rpc("save_video_feedback", {
      p_id: d.id,
      p_feedback: d.feedback,
      p_observations: d.observations,
      p_shared: d.shared,
      p_title: d.title,
      p_camera_angle: d.camera_angle,
      p_club: d.club,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Feedback saved." };
  } catch (e) {
    return failed(e, fd);
  }
}
