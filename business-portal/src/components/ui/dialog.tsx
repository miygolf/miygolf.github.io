"use client";
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;

/** Phones: a sheet from the bottom that scrolls inside. Larger screens: a centred window. Tapping outside never loses what was typed. */
export function DialogContent({ title, description, wide, children, footer }: { title: string; description?: React.ReactNode; wide?: boolean; children?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-charcoal/55" />
      <D.Content
        onInteractOutside={(e) => e.preventDefault()}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn("fixed inset-x-0 bottom-0 z-50 flex max-h-[94dvh] flex-col rounded-t-2xl border bg-card shadow-xl focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[calc(100%-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}
      >
        <div className="flex items-start gap-3 border-b px-5 pb-3 pt-4">
          <div className="min-w-0 flex-1">
            <D.Title className="text-lg font-semibold leading-snug">{title}</D.Title>
            {description && <D.Description className="mt-0.5 text-sm text-muted-foreground">{description}</D.Description>}
          </div>
          <D.Close className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Close"><X className="size-5" aria-hidden /></D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="safe-bottom border-t"><div className="flex gap-2 px-5 py-3 [&>*]:flex-1 sm:justify-end sm:[&>*]:flex-none">{footer}</div></div>}
      </D.Content>
    </D.Portal>
  );
}
export const DialogClose = D.Close;
