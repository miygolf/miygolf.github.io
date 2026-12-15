"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { createClient } from "@/lib/supabase/client";
import type { SwingDraft } from "@/lib/ai/swing";
import { aiSwingDraftAction } from "./ai-actions";
import { VIDEO_BUCKET } from "./constants";

const FRAMES = 10;
const LONG_SIDE = 768;
/** Clips up to this long are analysed whole; longer ones from where the coach stopped the video. */
const WHOLE_CLIP_SECONDS = 8;
const WINDOW_SECONDS = 3.5;

const PHASE_LABEL: Record<string, string> = {
  address: "Address",
  takeaway: "Takeaway",
  top: "Top",
  downswing: "Downswing",
  impact: "Impact",
  finish: "Finish",
};

type Usage = { used: number; limit: number };

/** Waits for one event on the video element, or fails after a while. */
function once(el: HTMLVideoElement, event: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      el.removeEventListener(event, ok);
      reject(new Error("The video did not respond. Try again."));
    }, ms);
    const ok = () => {
      clearTimeout(t);
      resolve();
    };
    el.addEventListener(event, ok, { once: true });
  });
}

/** Still frames, evenly spread over the swing, as JPEG (base64, no prefix). */
async function takeFrames(el: HTMLVideoElement): Promise<{ data: string; at: number }[]> {
  const d = el.duration;
  if (!Number.isFinite(d) || d <= 0) throw new Error("The video length could not be read.");
  const from = d <= WHOLE_CLIP_SECONDS ? 0 : Math.min(el.currentTime, Math.max(d - WINDOW_SECONDS, 0));
  const to = d <= WHOLE_CLIP_SECONDS ? d : Math.min(from + WINDOW_SECONDS, d);
  const scale = Math.min(1, LONG_SIDE / Math.max(el.videoWidth, el.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(el.videoWidth * scale);
  canvas.height = Math.round(el.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot read video frames.");
  el.pause();
  const out: { data: string; at: number }[] = [];
  for (let i = 0; i < FRAMES; i++) {
    const at = from + ((to - from) * (i + 0.5)) / FRAMES;
    const seeked = once(el, "seeked");
    el.currentTime = at;
    await seeked;
    ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
    let url: string;
    try {
      url = canvas.toDataURL("image/jpeg", 0.75);
    } catch {
      throw new Error("The browser would not let the app read this video's frames.");
    }
    out.push({ data: url.slice(url.indexOf(",") + 1), at });
  }
  return out;
}

function feedbackText(d: SwingDraft) {
  const drills = d.drills.map((x) => `- ${x.name}: ${x.how}`).join("\n");
  return drills ? `${d.student_feedback}\n\n${drills}` : d.student_feedback;
}

function observationsText(d: SwingDraft) {
  return `${d.priority}\n${d.technical_observations}`.trim();
}

export function AiSwingDraft({
  videoId,
  path,
  usage,
  onUse,
}: {
  videoId: string;
  path: string;
  usage: Usage;
  onUse: (feedback: string, observations: string) => void;
}) {
  const uid = useId();
  const ref = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [lang, setLang] = useState("en");
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<SwingDraft | null>(null);
  const [count, setCount] = useState(usage);
  const [long, setLong] = useState(false);
  const left = Math.max(count.limit - count.used, 0);

  useEffect(() => {
    if (!open || url) return;
    createClient()
      .storage.from(VIDEO_BUCKET)
      .createSignedUrl(path, 900)
      .then(({ data, error: e }) => (e || !data?.signedUrl ? setError("This video could not be opened.") : setUrl(data.signedUrl)));
  }, [open, url, path]);

  async function analyse() {
    const el = ref.current;
    if (!el) return;
    setError(null);
    setDraft(null);
    try {
      setBusy("Taking frames from the video…");
      if (el.readyState < 1) await once(el, "loadedmetadata", 15000);
      const frames = await takeFrames(el);
      setBusy("The AI is looking at the swing (about 30 seconds)…");
      const r = await aiSwingDraftAction({ video_id: videoId, lang, focus: focus.trim() || null, frames });
      if (!r.ok) return setError(r.error);
      setDraft(r.draft);
      setCount({ used: r.used, limit: r.limit });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (count.limit === 0) return null;
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} data-testid="ai-draft-open">
          <Sparkles className="h-4 w-4" /> AI draft
        </Button>
        <span className="text-xs text-slate">
          {left} of {count.limit} left this month
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-mist bg-paper p-3" data-testid="ai-draft">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4" /> AI draft
          </p>
          <p className="text-xs text-slate">
            A first draft for you to check and edit. The student sees nothing until you save the feedback. {left} of {count.limit} left this month.
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-slate hover:text-ink" aria-label="Close AI draft">
          <X className="h-4 w-4" />
        </button>
      </div>
      {url ? (
        <video
          ref={ref}
          src={url}
          crossOrigin="anonymous"
          controls
          playsInline
          muted
          preload="auto"
          onLoadedMetadata={(e) => setLong(e.currentTarget.duration > WHOLE_CLIP_SECONDS)}
          className="aspect-video w-full rounded-lg bg-ink"
        />
      ) : (
        !error && <p className="text-xs text-slate">Opening the video…</p>
      )}
      <p className="text-xs text-slate">
        {long
          ? "Long video: stop it just before the swing starts (at address), then tap Analyse. The AI looks at the next 3.5 seconds."
          : "Works best with a short clip of one swing, filmed face-on or down the line."}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Write the draft in" htmlFor={`${uid}-lang`}>
          <Select id={`${uid}-lang`} value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
            <option value="zh">中文 (Chinese)</option>
          </Select>
        </Field>
        <Field label="Anything to look at? (optional)" htmlFor={`${uid}-focus`}>
          <Input id={`${uid}-focus`} value={focus} maxLength={300} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. hip turn, early extension" />
        </Field>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {busy ? (
        <p className="text-sm text-slate" role="status">
          {busy}
        </p>
      ) : (
        <Button type="button" size="sm" onClick={analyse} disabled={!url || left === 0} data-testid="ai-draft-run">
          <Sparkles className="h-4 w-4" /> {draft ? "Analyse again" : "Analyse swing"}
        </Button>
      )}
      {left === 0 && !draft && <p className="text-xs text-slate">This month&apos;s AI drafts are used up. The Super Admin can raise the limit in Settings.</p>}
      {draft && (
        <div className="space-y-3 border-t border-mist pt-3" data-testid="ai-draft-result">
          {!draft.is_golf_swing ? (
            <Alert tone="warning">The AI could not see a golf swing in these frames. {draft.limits}</Alert>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={draft.confidence === "high" ? "success" : draft.confidence === "medium" ? "neutral" : "warning"}>
                  Confidence: {draft.confidence}
                </Badge>
                <span className="text-xs text-slate">Only you see this panel.</span>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate">Priority</p>
                <p className="text-sm font-medium">{draft.priority}</p>
                <p className="text-sm text-slate">{draft.why}</p>
              </div>
              {draft.phases.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {draft.phases.map((ph, i) => (
                    <li key={i}>
                      <span className="font-medium">{PHASE_LABEL[ph.phase] ?? ph.phase}:</span> {ph.note}
                    </li>
                  ))}
                </ul>
              )}
              {draft.drills.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate">Drills</p>
                  <ul className="space-y-1 text-sm">
                    {draft.drills.map((x, i) => (
                      <li key={i}>
                        <span className="font-medium">{x.name}</span>
                        {x.from_library ? <Badge className="ml-1.5">Library</Badge> : null}: {x.how}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-slate">Limits: {draft.limits}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onUse(feedbackText(draft), observationsText(draft));
                    setOpen(false);
                  }}
                  data-testid="ai-draft-use"
                >
                  Put into the feedback form
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                  Discard
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
