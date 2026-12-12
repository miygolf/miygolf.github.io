export const CATEGORIES = [
  { key: "private", label: "Private (1-to-1)" },
  { key: "semi_private", label: "Semi-private" },
  { key: "group", label: "Group" },
  { key: "junior", label: "Junior" },
  { key: "performance", label: "Performance" },
  { key: "playing_lesson", label: "Playing lesson (on course)" },
  { key: "assessment", label: "Assessment" },
] as const;
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label])) as Record<string, string>;

export const AUDIENCES = [
  { key: "all", label: "Everyone" },
  { key: "adult", label: "Adults" },
  { key: "junior", label: "Juniors" },
] as const;
export const AUDIENCE_LABEL = Object.fromEntries(AUDIENCES.map((a) => [a.key, a.label])) as Record<string, string>;

export const STAGES = [
  { key: "nurture", label: "Nurture" },
  { key: "understand", label: "Understand" },
  { key: "strengthen", label: "Strengthen" },
  { key: "achieve", label: "Achieve" },
] as const;

export function minutesLabel(m: number) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ""}` : `${r} min`;
}
