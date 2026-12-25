import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alertVariants = cva("flex gap-3 rounded-lg border p-3.5 text-sm", {
  variants: {
    variant: {
      info: "border-border bg-muted text-foreground",
      success: "border-good-line bg-good-bg text-good-fg",
      warning: "border-warn-line bg-warn-bg text-warn-fg",
      error: "border-bad-line bg-bad-bg text-bad-fg",
    },
  },
  defaultVariants: { variant: "info" },
});
const icons = { info: Info, success: CheckCircle2, warning: AlertCircle, error: AlertCircle } as const;

export function Alert({ className, variant = "info", children, ...props }: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  const Icon = icons[variant ?? "info"];
  return (
    <div role={variant === "error" ? "alert" : "status"} className={cn(alertVariants({ variant }), className)} {...props}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
