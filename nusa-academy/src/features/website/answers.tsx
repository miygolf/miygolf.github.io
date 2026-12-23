"use client";
import { startTransition, useActionState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Input, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { saveWebsiteAnswersAction } from "./actions";
import { OWN_QUESTIONS, QUESTIONS } from "./questions";

export function AnswersForm({ saved }: { saved: { q: string; a: string }[] }) {
  const [state, action, pending] = useActionState(saveWebsiteAnswersAction, null);
  const known = new Set<string>(QUESTIONS.map((x) => x.q));
  const own = saved.filter((x) => !known.has(x.q));
  const answer = (q: string) => saved.find((x) => x.q === q)?.a ?? "";
  return (
    <form
      className="space-y-5"
      // Not `action`: React would empty the boxes when something is wrong.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      {QUESTIONS.map(({ q, hint }, i) => (
        <div key={q}>
          <label htmlFor={`a${i}`} className="block text-sm font-medium">{q}</label>
          <input type="hidden" name="q" value={q} />
          <Textarea id={`a${i}`} name="a" rows={2} maxLength={1000} placeholder={hint} defaultValue={answer(q)} className="mt-1.5" />
        </div>
      ))}
      {Array.from({ length: Math.max(OWN_QUESTIONS, own.length) }, (_, i) => (
        <div key={i} className="border-t border-mist pt-5">
          <label htmlFor={`oq${i}`} className="block text-sm font-medium">Your own question</label>
          <Input id={`oq${i}`} name="q" maxLength={160} defaultValue={own[i]?.q ?? ""} className="mt-1.5" />
          <label htmlFor={`oa${i}`} className="mt-3 block text-sm font-medium">Answer</label>
          <Textarea id={`oa${i}`} name="a" rows={2} maxLength={1000} defaultValue={own[i]?.a ?? ""} className="mt-1.5" />
        </div>
      ))}
      <FormMessage state={state} />
      <Button loading={pending}>{pending ? "Saving…" : "Save answers"}</Button>
    </form>
  );
}
