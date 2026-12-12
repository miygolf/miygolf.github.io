"use client";
import { useActionState, useRef, type ReactNode } from "react";
import type { ActionState } from "@/lib/errors";
import { Button, type ButtonSize, type ButtonVariant } from "./button";
import { SubmitButton } from "./submit-button";

/**
 * A button that asks for confirmation, then runs a server action and shows
 * the result (e.g. a refusal from the database) right below the button.
 * Pass `confirm={false}` for harmless one-click actions.
 */
export function ConfirmAction({
  trigger,
  triggerVariant = "secondary",
  triggerSize = "sm",
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  action,
  hidden,
  confirm = true,
  className,
}: {
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  title?: string;
  description?: ReactNode;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  hidden?: Record<string, string>;
  confirm?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, run] = useActionState(action, null);
  const fields = hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

  return (
    <div className={className}>
      {confirm ? (
        <Button type="button" size={triggerSize} variant={triggerVariant} onClick={() => ref.current?.showModal()}>
          {trigger}
        </Button>
      ) : (
        <form action={run}>
          {fields}
          <SubmitButton size={triggerSize} variant={triggerVariant}>
            {trigger}
          </SubmitButton>
        </form>
      )}
      {state?.error && (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
      {confirm && (
        <dialog
          ref={ref}
          className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-mist bg-white p-0 shadow-[var(--shadow-pop)] backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
          onClick={(e) => e.target === ref.current && ref.current?.close()}
        >
          <form action={run} onSubmit={() => ref.current?.close()} className="p-6">
            {fields}
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {description && <div className="mt-2 text-sm text-slate">{description}</div>}
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>
                Cancel
              </Button>
              <Button type="submit" variant={confirmVariant}>
                {confirmLabel}
              </Button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
