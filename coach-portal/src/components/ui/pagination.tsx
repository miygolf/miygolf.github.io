import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Server-rendered pager: plain links, no client JavaScript. */
export function Pager({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const link = "min-w-24";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 pt-4">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className={cn(buttonVariants({ variant: "outline", size: "sm" }), link)}><ChevronLeft aria-hidden /> Previous</Link>
      ) : <span className={cn(link)} />}
      <span className="text-sm text-muted-foreground">Page {page} of {pages}</span>
      {page < pages ? (
        <Link href={hrefFor(page + 1)} className={cn(buttonVariants({ variant: "outline", size: "sm" }), link)}>Next <ChevronRight aria-hidden /></Link>
      ) : <span className={cn(link)} />}
    </nav>
  );
}
