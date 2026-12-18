import { Badge } from "@/components/ui/badge";
import { SwingPlayer } from "@/components/lessons/swing-player";
import { VIEW_LABELS, type ViewLabel } from "@/lib/lessons/media";

export interface MediaView { id: string; kind: "video" | "photo"; view: ViewLabel; caption: string | null; url: string | null }

/** Photos and videos of one lesson. `actions` renders the coach-only delete button. */
export function MediaGallery({ items, actions }: { items: MediaView[]; actions?: (m: MediaView) => React.ReactNode }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No photos or videos yet.</p>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {items.map((m) => (
        <li key={m.id} className="space-y-2 rounded-xl border bg-card p-3">
          {m.url ? (
            m.kind === "video" ? <SwingPlayer src={m.url} label={m.caption ?? `${VIEW_LABELS[m.view]} swing video`} /> : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.url} alt={m.caption ?? `${VIEW_LABELS[m.view]} photo`} loading="lazy" decoding="async" className="aspect-video w-full rounded-lg bg-muted object-contain" />
            )
          ) : <p className="rounded-lg bg-muted p-6 text-center text-sm text-muted-foreground">This file could not be loaded. Refresh the page.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <Badge variant="neutral">{VIEW_LABELS[m.view]}</Badge>
              {m.caption && <p className="mt-1 text-sm">{m.caption}</p>}
            </div>
            {actions?.(m)}
          </div>
        </li>
      ))}
    </ul>
  );
}
