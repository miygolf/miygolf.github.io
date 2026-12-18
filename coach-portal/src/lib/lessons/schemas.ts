import { z } from "zod";
import { isDateString } from "@/lib/datetime";
import { claimedType, maxBytesFor, VIEW_LABELS } from "./media";

const uuid = z.uuid("Invalid selection");
const text = (label: string, max: number) => z.string().trim().max(max, `${label}: keep it under ${max} characters`).optional().transform((v) => (v ? v : null));

export const reportSchema = z.object({
  lessonId: uuid,
  technicalObservations: text("Observations", 5000),
  strengths: text("Strengths", 3000),
  improvementAreas: text("Areas to improve", 3000),
  nextSessionGoals: text("Next session", 3000),
  privateNotes: text("Private notes", 5000),
});
export type ReportInput = z.input<typeof reportSchema>;

export const publishSchema = z.object({ lessonId: uuid, published: z.boolean() });

export const newLessonSchema = z.object({
  clientId: uuid,
  date: z.string().refine(isDateString, "Choose a date"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time"),
  locationId: z.string().optional().transform((v) => (v ? v : null)),
  durationMinutes: z.string().trim().regex(/^\d{1,3}$/, "Enter minutes").transform(Number).refine((n) => n >= 1 && n <= 600, "Between 1 and 600"),
}).superRefine((v, ctx) => {
  if (v.locationId !== null && !uuid.safeParse(v.locationId).success) ctx.addIssue({ code: "custom", path: ["locationId"], message: "Invalid location" });
});
export type NewLessonInput = z.input<typeof newLessonSchema>;

const view = z.enum(Object.keys(VIEW_LABELS) as [keyof typeof VIEW_LABELS, ...(keyof typeof VIEW_LABELS)[]]);
export const prepareUploadSchema = z.object({
  lessonId: uuid,
  mime: z.string().refine((m) => claimedType(m) !== null, "Use an MP4, MOV, WebM, JPEG, PNG or WebP file"),
  size: z.number().int().positive(),
}).superRefine((v, ctx) => {
  const t = claimedType(v.mime);
  if (t && v.size > maxBytesFor(t.kind)) ctx.addIssue({ code: "custom", path: ["size"], message: t.kind === "video" ? "Videos can be up to 500 MB" : "Photos can be up to 25 MB" });
});
export const registerMediaSchema = z.object({ lessonId: uuid, fileName: z.string(), view, caption: text("Caption", 300) });
export type RegisterMediaInput = z.input<typeof registerMediaSchema>;
export const deleteMediaSchema = z.object({ mediaId: uuid });
