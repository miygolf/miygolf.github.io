import "server-only";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";

type Named = { display_name: string } | null;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

// -----------------------------------------------------------------------------
// Students a coach teaches (assigned, or has a lesson with)
// -----------------------------------------------------------------------------
export type CoachStudent = {
  id: string;
  first_name: string;
  last_name: string;
  is_junior: boolean;
  status: string;
  nusa_stage: string;
  handicap: number | null;
  primary: boolean;
  assigned: boolean;
  lastNote: string | null;
  openDrills: number;
  toReview: number;
};

export async function coachStudents(coachId: string) {
  const supabase = await createClient();
  const [assigned, booked] = await Promise.all([
    supabase.from("student_coaches").select("student_id, is_primary").eq("coach_id", coachId),
    supabase.from("bookings").select("student_id").eq("coach_id", coachId).neq("status", "rejected").limit(5000),
  ]);
  const primary = new Map((assigned.data ?? []).map((r) => [r.student_id as string, Boolean(r.is_primary)]));
  const ids = [...new Set([...primary.keys(), ...(booked.data ?? []).map((r) => r.student_id as string)])];
  if (ids.length === 0) return { rows: [] as CoachStudent[], error: assigned.error?.message ?? booked.error?.message ?? null };

  const [students, drills, notes] = await Promise.all([
    supabase.from("students").select("id, first_name, last_name, is_junior, status, nusa_stage, handicap").in("id", ids),
    supabase.from("student_drills").select("student_id, status").eq("coach_id", coachId).in("status", ["assigned", "in_progress", "completed"]),
    supabase.from("coaching_notes").select("student_id, lesson_date").eq("coach_id", coachId).order("lesson_date", { ascending: false }).limit(2000),
  ]);
  const last = new Map<string, string>();
  for (const n of notes.data ?? []) if (!last.has(n.student_id)) last.set(n.student_id, n.lesson_date);
  const rows = (students.data ?? [])
    .map((s) => {
      const d = (drills.data ?? []).filter((x) => x.student_id === s.id);
      return {
        ...s,
        handicap: s.handicap === null ? null : Number(s.handicap),
        primary: primary.get(s.id) ?? false,
        assigned: primary.has(s.id),
        lastNote: last.get(s.id) ?? null,
        openDrills: d.filter((x) => x.status !== "completed").length,
        toReview: d.filter((x) => x.status === "completed").length,
      } as CoachStudent;
    })
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || a.first_name.localeCompare(b.first_name));
  return { rows, error: students.error?.message ?? null };
}

// -----------------------------------------------------------------------------
// One student's coaching record (what the caller may see — RLS decides)
// -----------------------------------------------------------------------------
export type NoteRow = {
  id: string;
  booking_id: string | null;
  coach_id: string;
  stage: string;
  lesson_date: string;
  lesson_objectives: string | null;
  observations: string | null;
  technical_feedback: string | null;
  practice_recommendations: string | null;
  progress_summary: string | null;
  progress_rating: number | null;
  published_at: string | null;
  coaches: Named;
  private_notes: string | null;
};
export type AssessmentRow = {
  id: string;
  coach_id: string;
  booking_id: string | null;
  stage: string;
  assessment_type: string;
  assessed_on: string;
  scores: Record<string, number>;
  strengths: string | null;
  weaknesses: string | null;
  goals: string | null;
  summary: string | null;
  handicap: number | null;
  shared_at: string | null;
  coaches: Named;
};
export type MilestoneRow = {
  id: string;
  stage: string;
  title: string;
  description: string | null;
  target_date: string | null;
  achieved_at: string | null;
  coaches: Named;
};
export type PracticeRow = {
  id: string;
  practised_on: string;
  repetitions: number | null;
  duration_minutes: number | null;
  success_rate: number | null;
  feedback: string | null;
  logged_by: string;
  created_at: string;
};
export type AssignmentRow = {
  id: string;
  drill_id: string;
  coach_id: string;
  instructions: string | null;
  target_repetitions: number | null;
  due_on: string | null;
  status: string;
  completed_at: string | null;
  student_feedback: string | null;
  student_rating: number | null;
  coach_review: string | null;
  reviewed_at: string | null;
  created_at: string;
  drills: DrillRow | null;
  coaches: Named;
  practice_logs: PracticeRow[];
};
export type VideoRow = {
  id: string;
  booking_id: string | null;
  coaching_note_id: string | null;
  uploaded_by: string | null;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  title: string | null;
  camera_angle: string | null;
  club: string | null;
  captured_on: string | null;
  coach_feedback: string | null;
  technical_observations: string | null;
  is_shared: boolean;
  status: string;
  created_at: string;
};
export type DrillRow = {
  id: string;
  title: string;
  category: string;
  description: string;
  difficulty: string;
  objectives: string | null;
  repetitions: number | null;
  duration_minutes: number | null;
  video_url: string | null;
  nusa_stage: string;
  is_library: boolean;
  is_active: boolean;
  created_by: string | null;
};
export type StudentHead = {
  id: string;
  first_name: string;
  last_name: string;
  is_junior: boolean;
  status: string;
  nusa_stage: string;
  stage_changed_at: string | null;
  handicap: number | null;
  goals: string | null;
  experience_level: string | null;
};
export type LessonOption = { id: string; starts_at: string; status: string; coach_id: string; coach: string; programme: string };

const DRILL_COLS =
  "id, title, category, description, difficulty, objectives, repetitions, duration_minutes, video_url, nusa_stage, is_library, is_active, created_by";
const VIDEO_COLS =
  "id, booking_id, coaching_note_id, uploaded_by, storage_path, mime_type, size_bytes, duration_seconds, title, camera_angle, club, captured_on, coach_feedback, technical_observations, is_shared, status, created_at";

export async function studentHead(studentId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("students")
    .select("id, first_name, last_name, is_junior, status, nusa_stage, stage_changed_at, handicap, goals, experience_level")
    .eq("id", studentId)
    .maybeSingle();
  return data ? ({ ...data, handicap: data.handicap === null ? null : Number(data.handicap) } as StudentHead) : null;
}

export async function studentCoaches(studentId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("student_coaches").select("coach_id, is_primary, coaches(display_name)").eq("student_id", studentId);
  return ((data ?? []) as unknown as { coach_id: string; is_primary: boolean; coaches: Named }[]).map((c) => ({
    id: c.coach_id,
    name: c.coaches?.display_name ?? "Coach",
    primary: c.is_primary,
  }));
}

export async function notesFor(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("coaching_notes")
    .select(
      "id, booking_id, coach_id, stage, lesson_date, lesson_objectives, observations, technical_feedback, practice_recommendations, progress_summary, progress_rating, published_at, coaches(display_name), coaching_private_notes(coach_notes)",
    )
    .eq("student_id", studentId)
    .order("lesson_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  type Raw = Omit<NoteRow, "private_notes"> & { coaching_private_notes: { coach_notes: string } | { coach_notes: string }[] | null };
  const rows = ((data ?? []) as unknown as Raw[]).map(({ coaching_private_notes, ...n }) => ({
    ...n,
    private_notes: one(coaching_private_notes)?.coach_notes ?? null,
  }));
  return { rows: rows as NoteRow[], error: error?.message ?? null };
}

export async function assessmentsFor(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assessments")
    .select("id, coach_id, booking_id, stage, assessment_type, assessed_on, scores, strengths, weaknesses, goals, summary, handicap, shared_at, coaches(display_name)")
    .eq("student_id", studentId)
    .order("assessed_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = ((data ?? []) as unknown as AssessmentRow[]).map((a) => ({ ...a, handicap: a.handicap === null ? null : Number(a.handicap) }));
  return { rows, error: error?.message ?? null };
}

export async function milestonesFor(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_milestones")
    .select("id, stage, title, description, target_date, achieved_at, coaches(display_name)")
    .eq("student_id", studentId)
    .order("achieved_at", { ascending: true, nullsFirst: true })
    .order("target_date", { ascending: true, nullsFirst: false })
    .order("created_at");
  return { rows: (data ?? []) as unknown as MilestoneRow[], error: error?.message ?? null };
}

export async function assignmentsFor(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_drills")
    .select(
      `id, drill_id, coach_id, instructions, target_repetitions, due_on, status, completed_at, student_feedback, student_rating, coach_review, reviewed_at, created_at, drills(${DRILL_COLS}), coaches(display_name), practice_logs(id, practised_on, repetitions, duration_minutes, success_rate, feedback, logged_by, created_at)`,
    )
    .eq("student_id", studentId)
    .order("created_at", { ascending: false })
    .limit(200);
  const rows = ((data ?? []) as unknown as AssignmentRow[]).map((a) => ({
    ...a,
    practice_logs: [...(a.practice_logs ?? [])].sort((x, y) => y.practised_on.localeCompare(x.practised_on) || y.created_at.localeCompare(x.created_at)),
  }));
  return { rows, error: error?.message ?? null };
}

export async function videosFor(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("swing_videos")
    .select(VIDEO_COLS)
    .eq("student_id", studentId)
    .neq("status", "failed")
    .order("created_at", { ascending: false })
    .limit(200);
  return { rows: (data ?? []) as unknown as VideoRow[], error: error?.message ?? null };
}

/** Which of these students have video consent (only students the caller can see). */
export async function consentFor(studentIds: string[]) {
  if (studentIds.length === 0) return new Set<string>();
  const supabase = await createClient();
  const { data } = await supabase.rpc("video_consent_status", { p_student_ids: studentIds });
  return new Set(((data ?? []) as unknown as string[]).map(String));
}

/** Recent lessons of the student (last 120 days) to link a record to. */
export async function lessonsFor(studentId: string, coachId?: string) {
  const supabase = await createClient();
  const since = new Date(Date.now() - 120 * 86400000).toISOString();
  let q = supabase
    .from("bookings")
    .select("id, starts_at, status, coach_id, coaches(display_name), programmes(name)")
    .eq("student_id", studentId)
    .in("status", ["confirmed", "completed"])
    .gte("starts_at", since)
    .lte("starts_at", new Date(Date.now() + 86400000).toISOString())
    .order("starts_at", { ascending: false })
    .limit(60);
  if (coachId) q = q.eq("coach_id", coachId);
  const { data } = await q;
  type Raw = { id: string; starts_at: string; status: string; coach_id: string; coaches: Named; programmes: { name: string } | null };
  return ((data ?? []) as unknown as Raw[]).map((b) => ({
    id: b.id,
    starts_at: b.starts_at,
    status: b.status,
    coach_id: b.coach_id,
    coach: b.coaches?.display_name ?? "Coach",
    programme: b.programmes?.name ?? "Lesson",
  })) as LessonOption[];
}

export async function maxUploadMb() {
  const supabase = await createClient();
  const { data } = await supabase.from("system_settings").select("value").eq("key", "videos.max_upload_mb").maybeSingle();
  const n = Number(data?.value ?? 500);
  return Number.isFinite(n) && n > 0 ? n : 500;
}

// -----------------------------------------------------------------------------
// Drill library
// -----------------------------------------------------------------------------
export async function drillList(opts: { activeOnly?: boolean } = {}) {
  const supabase = await createClient();
  let q = supabase.from("drills").select(DRILL_COLS);
  if (opts.activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q.order("category").order("title");
  return { rows: (data ?? []) as DrillRow[], error: error?.message ?? null };
}

export async function getDrill(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("drills").select(DRILL_COLS).eq("id", id).maybeSingle();
  return (data as DrillRow | null) ?? null;
}

/** Active coaches (staff choose who a record is for). */
export async function activeCoaches() {
  const supabase = await createClient();
  const { data } = await supabase.from("coaches").select("id, display_name").eq("is_active", true).order("display_name");
  return (data ?? []).map((c) => ({ id: c.id as string, name: c.display_name as string }));
}

// -----------------------------------------------------------------------------
// Family (student's own record, or a guardian's juniors)
// -----------------------------------------------------------------------------
export type Kid = { id: string; first_name: string; last_name: string; is_junior: boolean; status: string; nusa_stage: string };

export async function familyKids(portal: "student" | "parent", access: Access): Promise<Kid[]> {
  const supabase = await createClient();
  const cols = "id, first_name, last_name, is_junior, status, nusa_stage";
  if (portal === "student") {
    if (!access.student_id) return [];
    const { data } = await supabase.from("students").select(cols).eq("id", access.student_id);
    return (data ?? []) as Kid[];
  }
  if (!access.parent_id) return [];
  const { data } = await supabase.from("parent_students").select(`can_book, students(${cols})`).eq("parent_id", access.parent_id);
  return ((data ?? []) as unknown as { can_book: boolean; students: Kid | null }[])
    .filter((l) => l.can_book && l.students && l.students.status === "active")
    .map((l) => l.students!)
    .sort((a, b) => a.first_name.localeCompare(b.first_name));
}

/** Profiles of the student and their guardians (to tell family uploads from staff ones). */
export async function familyProfiles(studentId: string) {
  const supabase = await createClient();
  const [s, p] = await Promise.all([
    supabase.from("students").select("profile_id").eq("id", studentId).maybeSingle(),
    supabase.from("parent_students").select("parents(profile_id)").eq("student_id", studentId),
  ]);
  const out = new Set<string>();
  if (s.data?.profile_id) out.add(s.data.profile_id as string);
  for (const r of (p.data ?? []) as unknown as { parents: { profile_id: string | null } | null }[]) if (r.parents?.profile_id) out.add(r.parents.profile_id);
  return out;
}
