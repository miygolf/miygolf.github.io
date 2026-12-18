import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="mx-auto max-w-2xl space-y-6" aria-busy="true" aria-label="Loading practice">
      <Skeleton className="h-9 w-40" />
      <div className="space-y-px overflow-hidden rounded-xl border">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 rounded-none" />)}</div>
    </div>
  );
}
