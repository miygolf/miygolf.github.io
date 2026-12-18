import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder shown while a list page loads, so the layout does not jump. */
export function PageLoading({ label, narrow = false }: { label: string; narrow?: boolean }) {
  return (
    <div className={narrow ? "mx-auto max-w-2xl space-y-6" : "space-y-6"} aria-busy="true" aria-label={label}>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-11 w-full max-w-md" />
      <div className="space-y-px overflow-hidden rounded-xl border">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16 rounded-none" />)}</div>
    </div>
  );
}
