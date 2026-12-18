import { Skeleton } from "@/components/ui/skeleton";
export default function Loading() {
  return <div className="space-y-6" aria-busy="true" aria-label="Loading calendar"><Skeleton className="h-9 w-48" /><div className="grid gap-3 lg:grid-cols-7">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div></div>;
}
