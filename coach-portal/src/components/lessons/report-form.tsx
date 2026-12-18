"use client";
import { Eye, EyeOff, Lock } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { saveReport, setPublished } from "@/lib/lessons/actions";
import { useAction } from "@/lib/use-action";

export interface ReportView { lessonId: string; technicalObservations: string; strengths: string; improvementAreas: string; nextSessionGoals: string; privateNotes: string; published: boolean }

export function ReportForm({ r }: { r: ReportView }) {
  const save = useAction();
  const publish = useAction();
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        save.run(() => saveReport({ lessonId: r.lessonId, technicalObservations: g("technicalObservations"), strengths: g("strengths"), improvementAreas: g("improvementAreas"), nextSessionGoals: g("nextSessionGoals"), privateNotes: g("privateNotes") }));
      }}
    >
      <Alert variant="info"><Eye className="mt-0.5 size-4 shrink-0" aria-hidden /><span>The four sections below are what the client reads once you publish. {r.published ? "This report is published." : "It is a draft: only you can see it."}</span></Alert>
      <Field id="technicalObservations" label="Technical observations" error={save.fieldErrors.technicalObservations}><Textarea id="technicalObservations" name="technicalObservations" rows={5} maxLength={5000} defaultValue={r.technicalObservations} /></Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="strengths" label="Strengths" error={save.fieldErrors.strengths}><Textarea id="strengths" name="strengths" rows={4} maxLength={3000} defaultValue={r.strengths} /></Field>
        <Field id="improvementAreas" label="Areas to improve" error={save.fieldErrors.improvementAreas}><Textarea id="improvementAreas" name="improvementAreas" rows={4} maxLength={3000} defaultValue={r.improvementAreas} /></Field>
      </div>
      <Field id="nextSessionGoals" label="Next session goals" error={save.fieldErrors.nextSessionGoals}><Textarea id="nextSessionGoals" name="nextSessionGoals" rows={3} maxLength={3000} defaultValue={r.nextSessionGoals} /></Field>
      <div className="rounded-lg border border-dashed p-4">
        <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><Lock className="size-4" aria-hidden /> Private notes <span className="font-normal text-muted-foreground">(never shown to the client)</span></p>
        <Textarea id="privateNotes" name="privateNotes" aria-label="Private notes" rows={3} maxLength={5000} defaultValue={r.privateNotes} />
        {save.fieldErrors.privateNotes && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{save.fieldErrors.privateNotes}</p>}
      </div>
      {save.error && !Object.keys(save.fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{save.error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={save.pending} disabled={!save.ready}>Save report</Button>
        <Button type="button" variant={r.published ? "outline" : "accent"} loading={publish.pending} disabled={!publish.ready || save.pending}
          onClick={() => publish.run(() => setPublished({ lessonId: r.lessonId, published: !r.published }))}>
          {r.published ? <><EyeOff aria-hidden /> Unpublish</> : <><Eye aria-hidden /> Publish to client</>}
        </Button>
      </div>
      {publish.error && <p role="alert" className="text-sm font-medium text-destructive">{publish.error}</p>}
      {!r.published && <p className="text-xs text-muted-foreground">Save first, then publish. Publishing also shows the photos and videos below and notifies the client.</p>}
    </form>
  );
}
