import { z } from "zod";
import { passwordRule } from "@/lib/auth/schemas";

export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export const LEVEL_LABEL: Record<ExperienceLevel, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  competitive: "Competitive",
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

/** Handicap typed as text: blank = none, otherwise a number from -10 to 54 with at most one decimal. */
const handicap = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    if (!/^-?\d{1,2}(\.\d)?$/.test(v)) {
      ctx.addIssue({ code: "custom", message: "Enter a handicap like 18 or 12.4" });
      return z.NEVER;
    }
    const n = Number(v);
    if (n < -10 || n > 54) {
      ctx.addIssue({ code: "custom", message: "Handicap must be between -10 and 54" });
      return z.NEVER;
    }
    return n;
  });

const phone = z
  .string()
  .trim()
  .max(20, "Phone number is too long")
  .refine((v) => v === "" || /^\+?[0-9][0-9 \-]{6,18}$/.test(v), "Enter a valid phone number")
  .optional()
  .transform((v) => (v ? v : null));

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the full name").max(120, "Name is too long"),
  phone,
  experienceLevel: z
    .enum([...EXPERIENCE_LEVELS, ""])
    .optional()
    .transform((v) => (v ? v : null)),
  handicap,
  goals: optionalText(2000),
});
export type ProfileInput = z.input<typeof profileSchema>;
export type ProfileOutput = z.output<typeof profileSchema>;

export const createClientSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the full name").max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
  phone,
  experienceLevel: profileSchema.shape.experienceLevel,
  /** "invite" emails a link to set a password; "password" sets one now (the coach hands it over in person). */
  method: z.enum(["invite", "password"]),
  password: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.method === "password") {
    const r = passwordRule.safeParse(v.password ?? "");
    if (!r.success) ctx.addIssue({ code: "custom", path: ["password"], message: r.error.issues[0]?.message ?? "Invalid password" });
  }
});
export type CreateClientInput = z.input<typeof createClientSchema>;

export const noteSchema = z.object({
  clientId: z.uuid(),
  note: z.string().trim().min(1, "Write a note first").max(5000, "Note is too long"),
});

export const STATUS_FILTERS = ["all", "active", "pending", "rejected", "suspended"] as const;
export const LEVEL_FILTERS = ["all", ...EXPERIENCE_LEVELS] as const;
