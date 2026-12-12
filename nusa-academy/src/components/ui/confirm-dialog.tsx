"use client";
import { useRef, type ReactNode } from "react";
import { Button, type ButtonVariant } from "./button";

/**
 * Confirmation dialog for destructive or important actions.
 * Wraps a <form action={serverAction}>: the form only submits after "Confirm".
 */
export function ConfirmDialog({
  trigger,
  triggerVariant = "secondary",
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  action,
  hidden,
}: {
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  action: (formData: FormData) => void | Promise<void>;
  hidden?: Record<string, string>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button type="button" size="sm" variant={triggerVariant} onClick={() => ref.current?.showModal()}>
        {trigger}
      </Button>
      <dialog
        ref={ref}
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-mist bg-white p-0 shadow-[var(--shadow-pop)] backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <form action={action} onSubmit={() => ref.current?.close()} className="p-6">
          {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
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
    </>
  );
}
