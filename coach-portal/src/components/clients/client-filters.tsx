import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EXPERIENCE_LEVELS, LEVEL_LABEL } from "@/lib/clients/schemas";
import type { ListParams } from "@/lib/clients/search";

/** A plain GET form: works without JavaScript, results are shareable URLs. */
export function ClientFilters({ params }: { params: ListParams }) {
  const active = params.q || params.status !== "all" || params.level !== "all";
  return (
    <form method="get" role="search" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input name="q" defaultValue={params.q} placeholder="Search name, email or phone" aria-label="Search clients" className="pl-10" maxLength={60} />
      </div>
      <Select name="status" defaultValue={params.status} aria-label="Filter by status">
        <option value="all">All statuses</option>
        <option value="active">Active</option>
        <option value="pending">Pending</option>
        <option value="rejected">Rejected</option>
        <option value="suspended">Suspended</option>
      </Select>
      <Select name="level" defaultValue={params.level} aria-label="Filter by experience">
        <option value="all">All levels</option>
        {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
      </Select>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1 sm:flex-none">Apply</Button>
        {active && <Button asChild variant="ghost"><Link href="/coach/clients">Clear</Link></Button>}
      </div>
    </form>
  );
}
