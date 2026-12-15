"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FileText, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { markTourSeenAction } from "./actions";
import { TOUR_EVENT } from "./help-button";
import type { ManualLink } from "./manual";
import { tourSteps, type TourKey, type TourStep } from "./steps";

type Box = { top: number; left: number; width: number; height: number };
const PAD = 6;
const CARD_W = 352;

/** The first of the selectors that is visible on this screen (phone bar or desktop sidebar). */
function findTarget(selectors: string[] | undefined): HTMLElement | null {
  for (const sel of selectors ?? []) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return el;
    }
  }
  return null;
}

/**
 * Step-by-step guide over the portal home page: each step dims the screen,
 * highlights one part and says what it is for. Starts by itself the first time
 * someone opens their home page (until they finish or skip it); "?" replays it.
 */
export function GuidedTour({
  tour,
  home,
  autoStart,
  academy,
  firstName,
  morePages,
  manuals = [],
}: {
  tour: TourKey;
  home: string;
  autoStart: boolean;
  academy: string;
  firstName: string;
  /** Staff portals: names of the pages under "More" that this person can open. */
  morePages?: string[];
  /** This portal's user manuals (PDF, one per language), offered on the last step. */
  manuals?: ManualLink[];
}) {
  const morePagesKey = morePages?.join("|") ?? "";
  const allSteps = useMemo(
    () => tourSteps(tour, academy, firstName, morePagesKey ? morePagesKey.split("|") : []),
    [tour, academy, firstName, morePagesKey],
  );
  const [steps, setSteps] = useState<TourStep[]>(allSteps);
  const pathname = usePathname();
  const router = useRouter();
  const [index, setIndex] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(0);
  const [view, setView] = useState({ w: 0, h: 0 });
  const started = useRef(false);
  const recorded = useRef(!autoStart);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const open = index !== null;
  const step = open ? steps[index] : undefined;

  // Steps whose part is not on this page (e.g. a page this manager cannot open) are left out.
  const start = useCallback(() => {
    started.current = true;
    setSteps(allSteps.filter((s) => !s.targets?.length || findTarget(s.targets)));
    setIndex(0);
  }, [allSteps]);

  // First visit to the home page: start by itself, once. "?tour=1": replay asked from another page.
  useEffect(() => {
    if (pathname !== home) return;
    const replay = new URLSearchParams(window.location.search).get("tour") === "1";
    if (replay) window.history.replaceState(null, "", home);
    else if (!autoStart || started.current) return;
    const t = window.setTimeout(start, 500);
    return () => window.clearTimeout(t);
  }, [pathname, home, autoStart, start]);

  // "?" button: replay here, or go to the home page and replay there.
  useEffect(() => {
    const onAsk = () => {
      if (window.location.pathname === home) start();
      else router.push(`${home}?tour=1`);
    };
    window.addEventListener(TOUR_EVENT, onAsk);
    return () => window.removeEventListener(TOUR_EVENT, onAsk);
  }, [home, router, start]);

  // Highlight this step's part of the page; follow scrolling and rotation.
  useEffect(() => {
    if (!open) return;
    const el = findTarget(step?.targets);
    if (el && getComputedStyle(el).position !== "fixed" && !el.closest("nav, header, aside")) {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
    }
    const measure = () => {
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      setView((v) => (v.w === vw && v.h === vh ? v : { w: vw, h: vh }));
      const t = findTarget(step?.targets);
      const r = t?.getBoundingClientRect();
      // Kept inside the screen, so the highlight never widens the page.
      const l = r ? Math.max(2, r.left - PAD) : 0;
      const rt = r ? Math.min(vw - 2, r.right + PAD) : 0;
      const nb = r ? { top: r.top - PAD, left: l, width: Math.max(0, rt - l), height: r.height + PAD * 2 } : null;
      setBox((b) => (b && nb && b.top === nb.top && b.left === nb.left && b.width === nb.width && b.height === nb.height) || (!b && !nb) ? b : nb);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [open, index, step]);

  // Place the card with its real height, before the screen is painted.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const h = card.offsetHeight;
    setCardH((old) => (old === h ? old : h));
    const vw = view.w || window.innerWidth;
    const vh = view.h || window.innerHeight;
    const w = Math.min(CARD_W, vw - 24);
    const st = card.style;
    st.width = `${w}px`;
    st.transform = "";
    st.bottom = "";
    if (!box) {
      st.left = `${(vw - w) / 2}px`;
      st.top = `${Math.max(12, (vh - h) / 2)}px`;
      return;
    }
    st.left = `${Math.max(12, Math.min(box.left + box.width / 2 - w / 2, vw - w - 12))}px`;
    const below = box.top + box.height + 12;
    const above = box.top - 12 - h;
    if (below + h <= vh - 8) st.top = `${below}px`;
    else if (above >= 8) st.top = `${above}px`;
    // No room either side: the larger side, keeping as much of the part in view as possible.
    else st.top = `${box.top + box.height / 2 > vh / 2 ? 8 : Math.max(8, vh - h - 8)}px`;
  });

  useEffect(() => {
    if (open) nextRef.current?.focus();
  }, [open, index]);

  // Tall part with no room for the card above or below: scroll it up under the header, once per step.
  const nudged = useRef<number | null>(null);
  useEffect(() => {
    if (!open || !box || !cardH || nudged.current === index) return;
    const el = findTarget(step?.targets);
    if (!el || getComputedStyle(el).position === "fixed" || el.closest("nav, header, aside")) return;
    const vh = window.innerHeight;
    const fits = box.top + box.height + 12 + cardH <= vh - 8 || box.top - 12 - cardH >= 8;
    if (fits) return;
    nudged.current = index;
    const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
    window.scrollBy({ top: box.top - Math.max(12, header + 8), behavior: "instant" as ScrollBehavior });
  }, [open, index, box, cardH, step]);

  const close = useCallback(() => {
    setIndex(null);
    setBox(null);
    if (!recorded.current) {
      recorded.current = true;
      void markTourSeenAction(tour);
    }
  }, [tour]);

  const next = useCallback(() => setIndex((i) => (i === null ? null : i + 1 < steps.length ? i + 1 : null)), [steps.length]);
  // Finishing (Next on the last step) records it too.
  useEffect(() => {
    if (started.current && index === null && !recorded.current) close();
  }, [index, close]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") setIndex((i) => (i ? i - 1 : i));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, next]);

  if (!open || !step) return null;

  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden" data-testid="tour">
      {/* Blocks the page while the guide is open; dims it when nothing is highlighted. */}
      <div className={cn("absolute inset-0", !box && "bg-ink/60")} aria-hidden="true" />
      {box && (
        <div
          className="pointer-events-none absolute rounded-2xl ring-2 ring-white transition-all duration-200"
          style={{ ...box, boxShadow: "0 0 0 9999px rgba(10, 10, 11, 0.62)" }}
          aria-hidden="true"
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        data-testid="tour-card"
        className="absolute rounded-2xl bg-white p-5 text-ink shadow-[var(--shadow-pop)]"
        style={{ left: 12, top: "30%", width: Math.min(CARD_W, (view.w || 400) - 24) }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-[0.65rem] font-medium uppercase tracking-[0.22em] text-slate">
            Guide · {index + 1} of {steps.length}
          </p>
          <button type="button" onClick={close} aria-label="Close the guide" className="-m-1 rounded-lg p-1 text-slate hover:bg-paper hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-2 text-base font-semibold tracking-tight">
          {step.title}
        </h2>
        <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-slate">
          {step.body}
        </p>
        {last &&
          manuals.map((m, i) => (
            <a
              key={m.href}
              href={m.href}
              lang={m.lang}
              target="_blank"
              rel="noopener"
              data-testid={i === 0 ? "tour-manual" : `tour-manual-${m.lang}`}
              className="mt-3 flex items-center gap-2 text-sm font-medium text-ink underline underline-offset-4"
            >
              <FileText className="h-4 w-4" aria-hidden="true" /> {m.label}
            </a>
          ))}
        <div className="mt-4 flex items-center gap-1" aria-hidden="true">
          {steps.map((_, i) => (
            <span key={i} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-5 bg-ink" : "w-1.5 bg-mist")} />
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={close} className="text-sm text-slate underline-offset-4 hover:text-ink hover:underline">
            Skip
          </button>
          <div className="flex gap-2">
            {index > 0 && (
              <button
                type="button"
                onClick={() => setIndex(index - 1)}
                className="rounded-xl border border-mist px-3.5 py-2 text-sm font-medium hover:bg-paper"
              >
                Back
              </button>
            )}
            <button
              ref={nextRef}
              type="button"
              onClick={next}
              data-testid="tour-next"
              className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-graphite"
            >
              {last ? "Done" : index === 0 ? "Show me" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
