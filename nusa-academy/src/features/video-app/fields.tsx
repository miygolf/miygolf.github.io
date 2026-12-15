import { Field, Input } from "@/components/ui/form";

/** App name + profile link inputs, shared by My account and the staff coach form. */
export function VideoAppFields({ val, err, academyName }: { val: (k: string) => string; err: (k: string) => string | undefined; academyName?: string | null }) {
  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
      <Field label="App name" htmlFor="video_app_name" hint={academyName ? `Empty: ${academyName}` : "e.g. CoachNow, Skillest"} error={err("video_app_name")}>
        <Input id="video_app_name" name="video_app_name" maxLength={30} placeholder="e.g. CoachNow" defaultValue={val("video_app_name")} aria-invalid={!!err("video_app_name")} />
      </Field>
      <Field label="Profile link" htmlFor="video_app_url" hint="The full https:// link to the coach's page in the app." error={err("video_app_url")}>
        <Input
          id="video_app_url"
          name="video_app_url"
          type="url"
          inputMode="url"
          maxLength={300}
          placeholder="https://…"
          defaultValue={val("video_app_url")}
          aria-invalid={!!err("video_app_url")}
        />
      </Field>
    </div>
  );
}
