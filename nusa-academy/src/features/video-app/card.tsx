"use client";
import { FormMessage } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { saveMyVideoAppAction } from "./actions";
import { VideoAppFields } from "./fields";

/** My account (coach): their own profile in the outside video app. */
export function MyVideoAppCard({
  initial,
  academy,
}: {
  initial: { video_app_name: string | null; video_app_url: string | null };
  academy: { name: string; url: string } | null;
}) {
  const { state, run, val, err } = useFormAction(saveMyVideoAppAction, initial);
  return (
    <form action={run} className="space-y-4" noValidate data-testid="my-video-app">
      <FormMessage state={state} />
      <p className="text-sm text-slate">
        Your students and their parents get a menu tab that opens this link.{" "}
        {academy ? (
          <>
            Leave it empty to use the academy&apos;s {academy.name} link.
          </>
        ) : (
          <>Leave it empty for no tab.</>
        )}
      </p>
      <VideoAppFields val={val} err={err} academyName={academy?.name} />
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save link</SubmitButton>
      </div>
    </form>
  );
}
