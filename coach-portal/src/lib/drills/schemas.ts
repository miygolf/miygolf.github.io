import { z } from "zod";
import { isDateString } from "@/lib/datetime";

export const DRILL_VIDEO_MAX_BYTES = 200 * 1024 * 1024; // matches the drill-media bucket limit
export const DRILL_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export const DRILL_VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm";

const uuid = z.uuid("Invalid selection");
const text = (label: string, max: number) => z.string().trim().max(max, `${label}: keep it under ${max} characters`).optional().transform((v) => (v ? v : null));
const whole = (label: string, min: number, max: number) =>
  z.string().trim().optional().transform((v, ctx): number | null => {
    if (!v) return null;
    if (!/^\d{1,5}$/.test(v)) { ctx.addIssue({ code: "custom", message: `${label}: enter a whole number` }); return z.NEVER; }
    const n = Number(v);
    if (n < min || n > max) { ctx.addIssue({ code: "custom", message: `${label}: between ${min} and ${max}` }); return z.NEVER; }
    return n;
  });

export const drillSchema = z.object({
  title: z.string().trim().min(1, "Give the drill a name").max(160, "Keep the name under 160 characters"),
  description: text("Summary", 2000),
  instructions: text("Instructions", 5000),
  repetitions: whole("Repetitions", 1, 10000),
  durationMinutes: whole("Minutes", 1, 600),
});
export type DrillInput = z.input<typeof drillSchema>;

export const assignDrillSchema = z.object({
  clientId: uuid,
  drillId: uuid,
  dueDate: z.string().optional().transform((v) => (v ? v : null)).refine((v) => v === null || isDateString(v), "Choose a valid date"),
  coachNote: text("Note", 1000),
});
export type AssignDrillInput = z.input<typeof assignDrillSchema>;

export const completeDrillSchema = z.object({ id: uuid, feedback: text("Feedback", 1000) });
export const idSchema = z.object({ id: uuid });
export const activeSchema = z.object({ id: uuid, active: z.boolean() });

export const prepareDrillVideoSchema = z.object({
  drillId: uuid,
  mime: z.string().refine((m) => (DRILL_VIDEO_TYPES as readonly string[]).includes(m.toLowerCase()), "Use an MP4, MOV or WebM video"),
  size: z.number().int().positive().max(DRILL_VIDEO_MAX_BYTES, "Demo videos can be up to 200 MB"),
});
export const registerDrillVideoSchema = z.object({ drillId: uuid, fileName: z.string() });
