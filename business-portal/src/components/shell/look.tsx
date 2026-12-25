"use client";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { Toaster } from "sonner";
import { setLook, setMode, useDark, useLook, useMode, type Look, type Mode } from "@/lib/look";
import { cn } from "@/lib/utils";

export function Toasts() { return <Toaster position="top-center" richColors closeButton theme={useDark() ? "dark" : "light"} />; }

const LOOKS: { value: Look; label: string; about: string; dots: string[] }[] = [
  { value: "earth", label: "Earth", about: "Green and gold, like your logo", dots: ["#173d29", "#187a45", "#e0b04c", "#f6f3ec"] },
  { value: "navy", label: "Navy", about: "Dark blue and white", dots: ["#14284b", "#2a5bb8", "#d9641e", "#f5f6f8"] },
];
const MODES: { value: Mode; label: string; icon: typeof Sun }[] = [{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "auto", label: "Same as phone", icon: Monitor }];
/** Changes at once and is kept on this device only. */
export function LookSetting() {
  const look = useLook(), mode = useMode();
  return (
    <div className="rounded-xl border bg-card p-4">
      <fieldset><legend className="mb-2 text-sm font-medium">Colours</legend><div className="grid grid-cols-2 gap-2">
        {LOOKS.map((l) => <label key={l.value} className={cn("block cursor-pointer rounded-lg border p-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-ring", look === l.value ? "border-primary ring-1 ring-primary" : "border-input hover:bg-muted")}><input type="radio" name="look" value={l.value} checked={look === l.value} onChange={() => setLook(l.value)} className="sr-only" /><span aria-hidden className="mb-2 flex gap-1.5">{l.dots.map((c) => <span key={c} className="size-5 rounded-full border" style={{ background: c }} />)}</span><span className="flex items-center gap-1.5 font-semibold">{l.label}{look === l.value && <Check className="size-4 text-primary" aria-hidden />}</span><span className="block text-xs text-muted-foreground">{l.about}</span></label>)}
      </div></fieldset>
      <fieldset className="mt-4"><legend className="mb-2 text-sm font-medium">Brightness</legend><div className="grid grid-cols-3 gap-2">
        {MODES.map((m) => <label key={m.value} className={cn("flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border p-2 text-center text-xs font-medium has-focus-visible:outline-2 has-focus-visible:outline-ring", mode === m.value ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary" : "border-input hover:bg-muted")}><input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="sr-only" /><m.icon className="size-5" aria-hidden />{m.label}</label>)}
      </div></fieldset>
    </div>
  );
}
