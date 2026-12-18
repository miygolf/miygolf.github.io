"use client";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SPEEDS = [0.25, 0.5, 1] as const;
const FRAME = 1 / 30; // a typical phone video runs at 30 frames per second; this is an approximate step

/**
 * Basic swing viewer: normal browser controls plus slow motion and single-frame stepping.
 * The video is not fetched until the user presses play (`preload="metadata"` reads only the start).
 * Advanced analysis (drawing, side-by-side, synchronised playback) arrives in a later phase.
 */
export function SwingPlayer({ src, label }: { src: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [rate, setRate] = useState<number>(1);

  const setSpeed = (r: number) => { setRate(r); if (ref.current) ref.current.playbackRate = r; };
  const step = (dir: 1 | -1) => {
    const v = ref.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + dir * FRAME));
  };

  return (
    <div className="space-y-2">
      <video ref={ref} src={src} controls playsInline preload="metadata" aria-label={label} className="aspect-video w-full rounded-lg bg-black" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Speed</span>
        {SPEEDS.map((s) => (
          <button key={s} type="button" aria-pressed={rate === s} onClick={() => setSpeed(s)}
            className={cn("h-9 min-w-12 rounded-lg border px-3 text-sm font-medium", rate === s ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
            {s}×
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          <Button type="button" size="sm" variant="outline" aria-label="Back one frame" onClick={() => step(-1)}><ChevronLeft aria-hidden /></Button>
          <Button type="button" size="sm" variant="outline" aria-label="Forward one frame" onClick={() => step(1)}><ChevronRight aria-hidden /></Button>
        </span>
      </div>
    </div>
  );
}
