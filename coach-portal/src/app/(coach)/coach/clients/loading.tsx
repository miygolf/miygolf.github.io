import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading clients">
      <div className="flex justify-between"><Skeleton className="h-9 w-40" /><Skeleton className="h-11 w-32" /></div>
      <Skeleton className="h-11" />
      <div className="space-y-px overflow-hidden rounded-xl border">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 rounded-none" />)}</div>
    </div>
  );
}
