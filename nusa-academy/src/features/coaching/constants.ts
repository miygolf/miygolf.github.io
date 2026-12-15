import { JOURNEY_STAGES } from "@/components/brand/stages";

type Tone = "neutral" | "dark" | "success" | "warning" | "danger" | "info" | "silver";
type Label = { label: string; tone: Tone };

export const STAGES = JOURNEY_STAGES.map((s) => ({ key: s.key as string, label: `${s.letter} · ${s.name}`, line: s.line }));
export const STAGE_KEYS = JOURNEY_STAGES.map((s) => s.key) as unknown as [string, ...string[]];
export const stageName = (k?: string | null) => JOURNEY_STAGES.find((s) => s.key === k)?.name ?? "—";

export const ASSESSMENT_TYPES: { key: string; label: string; areas: string[] }[] = [
  { key: "initial", label: "First assessment", areas: ["Grip", "Set-up", "Posture", "Full swing", "Short game", "Putting"] },
  { key: "full_swing", label: "Full swing", areas: ["Grip", "Set-up", "Takeaway", "Backswing", "Transition", "Impact", "Finish"] },
  { key: "ball_striking", label: "Ball striking", areas: ["Contact", "Start line", "Curve control", "Distance control"] },
  { key: "short_game", label: "Short game", areas: ["Chipping", "Pitching", "Bunker", "Distance control"] },
  { key: "putting", label: "Putting", areas: ["Set-up", "Stroke", "Start line", "Speed", "Green reading"] },
  { key: "course_management", label: "Course management", areas: ["Club choice", "Targets", "Risk / reward", "Routine"] },
  { key: "progress", label: "Progress check", areas: ["Full swing", "Short game", "Putting", "Practice habits"] },
  { key: "on_course", label: "On-course", areas: ["Tee shots", "Approach", "Short game", "Putting", "Decisions", "Mindset"] },
];
export const ASSESSMENT_KEYS = ASSESSMENT_TYPES.map((a) => a.key) as [string, ...string[]];
export const assessmentLabel = (k: string) => ASSESSMENT_TYPES.find((a) => a.key === k)?.label ?? k;

export const DRILL_CATEGORIES: { key: string; label: string }[] = [
  { key: "full_swing", label: "Full swing" },
  { key: "driving", label: "Driving" },
  { key: "iron_play", label: "Iron play" },
  { key: "wedge_play", label: "Wedge play" },
  { key: "short_game", label: "Short game" },
  { key: "putting", label: "Putting" },
  { key: "tempo", label: "Tempo" },
  { key: "balance", label: "Balance" },
  { key: "course_management", label: "Course management" },
];
export const CATEGORY_KEYS = DRILL_CATEGORIES.map((c) => c.key) as [string, ...string[]];
export const categoryLabel = (k: string) => DRILL_CATEGORIES.find((c) => c.key === k)?.label ?? k;

export const DIFFICULTY: { key: string; label: string }[] = [
  { key: "beginner", label: "Beginner" },
  { key: "intermediate", label: "Intermediate" },
  { key: "advanced", label: "Advanced" },
];
export const DIFFICULTY_KEYS = DIFFICULTY.map((d) => d.key) as [string, ...string[]];

export const DRILL_STATUS: Record<string, Label> = {
  assigned: { label: "To start", tone: "info" },
  in_progress: { label: "Practising", tone: "warning" },
  completed: { label: "Done — waiting for review", tone: "success" },
  reviewed: { label: "Reviewed", tone: "dark" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const CAMERA_ANGLES: { key: string; label: string }[] = [
  { key: "face_on", label: "Face on" },
  { key: "down_the_line", label: "Down the line" },
  { key: "behind", label: "Behind" },
  { key: "other", label: "Other" },
];
export const CAMERA_KEYS = CAMERA_ANGLES.map((c) => c.key) as [string, ...string[]];
export const cameraLabel = (k?: string | null) => CAMERA_ANGLES.find((c) => c.key === k)?.label ?? "";

export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
export const VIDEO_BUCKET = "swing-videos";

export const CONSENT_METHODS: { key: string; label: string }[] = [
  { key: "paper_form", label: "Signed paper form" },
  { key: "email", label: "By email" },
  { key: "verbal", label: "Verbally (in person / phone)" },
];

export const COACHING_TABS = [
  { key: "notes", label: "Lesson notes" },
  { key: "assessments", label: "Assessments" },
  { key: "milestones", label: "Milestones" },
  { key: "drills", label: "Drills" },
  { key: "videos", label: "Videos" },
] as const;
export type CoachingTab = (typeof COACHING_TABS)[number]["key"];

export const RATING_LABEL: Record<number, string> = {
  1: "Needs work",
  2: "Some progress",
  3: "Good progress",
  4: "Very good",
  5: "Excellent",
};
