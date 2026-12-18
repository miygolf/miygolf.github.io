import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-11 w-full max-w-md" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
