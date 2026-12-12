import { cn, initials } from "@/lib/utils";

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-b from-silver-light to-silver text-xs font-semibold text-ink",
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
