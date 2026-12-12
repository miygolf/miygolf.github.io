export const MY_STATES = [
  "Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang",
  "Sabah", "Sarawak", "Selangor", "Terengganu", "WP Kuala Lumpur", "WP Labuan", "WP Putrajaya",
] as const;

/** Display order Monday → Sunday; `day` is the database weekday (0 = Sunday). */
export const WEEKDAYS = [
  { day: 1, short: "Mon", label: "Monday" },
  { day: 2, short: "Tue", label: "Tuesday" },
  { day: 3, short: "Wed", label: "Wednesday" },
  { day: 4, short: "Thu", label: "Thursday" },
  { day: 5, short: "Fri", label: "Friday" },
  { day: 6, short: "Sat", label: "Saturday" },
  { day: 0, short: "Sun", label: "Sunday" },
] as const;

export const FACILITY_TYPES = [
  { key: "driving_range_bay", label: "Driving range bay" },
  { key: "putting_green", label: "Putting green" },
  { key: "short_game_area", label: "Short game area" },
  { key: "bunker", label: "Bunker" },
  { key: "simulator", label: "Simulator" },
  { key: "studio", label: "Studio" },
  { key: "course", label: "Course" },
  { key: "classroom", label: "Classroom" },
  { key: "other", label: "Other" },
] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number]["key"];
export const FACILITY_LABEL = Object.fromEntries(FACILITY_TYPES.map((f) => [f.key, f.label])) as Record<string, string>;

/** "07:00:00" → "07:00" */
export const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");
