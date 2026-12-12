export const LEVELS = [
  { key: "new_to_golf", label: "New to golf" },
  { key: "beginner", label: "Beginner" },
  { key: "intermediate", label: "Intermediate" },
  { key: "advanced", label: "Advanced" },
  { key: "competitive", label: "Competitive" },
] as const;
export const LEVEL_LABEL = Object.fromEntries(LEVELS.map((l) => [l.key, l.label])) as Record<string, string>;

export const STATUSES = [
  { key: "prospect", label: "Prospect", tone: "info" },
  { key: "active", label: "Active", tone: "success" },
  { key: "inactive", label: "Inactive", tone: "neutral" },
  { key: "archived", label: "Archived", tone: "neutral" },
] as const;
export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.key, s.label])) as Record<string, string>;
export const STATUS_TONE = Object.fromEntries(STATUSES.map((s) => [s.key, s.tone])) as Record<string, "info" | "success" | "neutral">;

export const GENDERS = [
  { key: "female", label: "Female" },
  { key: "male", label: "Male" },
  { key: "prefer_not_to_say", label: "Prefer not to say" },
] as const;

export const RELATIONSHIPS = [
  { key: "mother", label: "Mother" },
  { key: "father", label: "Father" },
  { key: "guardian", label: "Guardian" },
  { key: "grandparent", label: "Grandparent" },
  { key: "other", label: "Other" },
] as const;

export const CONSENT_LABEL: Record<string, string> = {
  pdpa_processing: "PDPA – personal data",
  guardian_consent: "Guardian consent (junior)",
  video_recording: "Video recording",
  marketing: "Marketing",
};
export const METHOD_LABEL: Record<string, string> = {
  in_app: "in the app",
  paper_form: "paper form",
  verbal: "verbally",
  email: "by email",
};

export function ageFrom(dob: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a;
}
