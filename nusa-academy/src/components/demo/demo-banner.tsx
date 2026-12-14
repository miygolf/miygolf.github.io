import { DEMO_MODE } from "@/lib/demo";

/** A thin strip on every page of the demo, so nobody mistakes it for a real academy. */
export function DemoBanner() {
  if (!DEMO_MODE) return null;
  return (
    <div className="bg-warning-soft px-4 py-1.5 text-center text-xs font-medium text-warning" data-testid="demo-banner">
      Demo academy: every name and figure is made up, and it all resets each night.
    </div>
  );
}
