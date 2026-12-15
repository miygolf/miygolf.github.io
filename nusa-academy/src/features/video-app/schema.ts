import { z } from "zod";
import { text } from "@/lib/forms";
import { VIDEO_APP_URL } from "@/features/settings/constants";

/** A coach's own profile in the outside video app. Empty fields are stored as null (not set). */
export const coachVideoAppSchema = z.object({
  video_app_name: z.string().max(30, "App name is limited to 30 characters").nullable(),
  video_app_url: z
    .string()
    .max(300, "The link is limited to 300 characters")
    .regex(VIDEO_APP_URL, "Video app link: enter a full https:// address, for example https://app.coachnow.io/your-name")
    .nullable(),
});

export function readCoachVideoApp(fd: FormData) {
  return coachVideoAppSchema.safeParse({ video_app_name: text(fd, "video_app_name"), video_app_url: text(fd, "video_app_url") });
}
