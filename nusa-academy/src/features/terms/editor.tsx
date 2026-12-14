"use client";
import { useRef, useState } from "react";
import { Eye, PencilLine, RotateCcw } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { cn } from "@/lib/utils";
import { publishTermsAction } from "./actions";
import { ARTICLE_CLASS, TermsArticleBody } from "./article";
import { fillTerms, type TermsValues } from "./render";

/** Edit the terms text, preview it as students will read it, then publish it as a new version. */
export function TermsEditor({ body, next, values }: { body: string; next: number; values: TermsValues }) {
  const { state, run, val } = useFormAction(publishTermsAction, { body });
  const [text, setText] = useState(val("body"));
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const area = useRef<HTMLTextAreaElement>(null);
  const changed = text.trim() !== body.trim();

  const tab = (key: "edit" | "preview", label: string, Icon: typeof Eye) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === key}
      onClick={() => setMode(key)}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition",
        mode === key ? "bg-ink text-white" : "text-slate hover:text-ink",
      )}
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );

  return (
    <form action={run} className="space-y-4" data-testid="terms-editor">
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Terms text" className="inline-flex rounded-xl border border-mist p-1">
          {tab("edit", "Edit", PencilLine)}
          {tab("preview", "Preview", Eye)}
        </div>
        {changed && (
          <span className="text-xs font-medium text-warning" data-testid="terms-unsaved">
            Changes not published yet
          </span>
        )}
      </div>
      <div className={mode === "edit" ? "" : "hidden"}>
        <Field
          label="Terms text"
          htmlFor="terms_body"
          hint='"## " starts a heading, "- " a bullet point. Words in braces, like {late_fee_percent}, are filled in from the settings.'
        >
          <Textarea
            ref={area}
            id="terms_body"
            name="body"
            rows={20}
            maxLength={30000}
            required
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="font-mono text-sm"
          />
        </Field>
      </div>
      {mode === "preview" && (
        <div className="rounded-2xl border border-mist bg-white p-5 sm:p-6" data-testid="terms-preview">
          <p className="mb-4 text-xs uppercase tracking-wider text-slate">Preview · as students will read it</p>
          <article className={ARTICLE_CLASS}>
            <TermsArticleBody text={fillTerms(text, values)} />
          </article>
        </div>
      )}
      <p className="text-xs text-slate">
        Publishing makes version {next}. From then on, bookings and package purchases ask for it; agreements already made keep their own version.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {changed && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setText(body);
              setMode("edit");
              area.current?.focus();
            }}
          >
            <RotateCcw className="h-4 w-4" /> Discard changes
          </Button>
        )}
        <SubmitButton pendingText="Publishing…" disabled={!changed}>
          Publish as version {next}
        </SubmitButton>
      </div>
    </form>
  );
}
