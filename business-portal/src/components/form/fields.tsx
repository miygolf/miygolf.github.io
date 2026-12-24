"use client";
import { useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { uploadFile, type UploadType } from "@/lib/upload";
import { cn } from "@/lib/utils";

export interface Option { value: string; label: string; hint?: string; group?: string }
export type FieldType = "text" | "money" | "qty" | "int" | "date" | "datetime" | "select" | "textarea" | "check" | "tel" | "email" | "multi" | "photo";
export interface Field {
  name: string; label: string; type?: FieldType; options?: Option[]; required?: boolean; hint?: string; placeholder?: string;
  /** Show only when another field has one of these values ("true"/"false" for ticks). */
  when?: [string, ...string[]];
  /** Offer only the options whose group equals the value of this field. */
  by?: string;
  half?: boolean; upload?: UploadType; none?: string;
}
export type Values = Record<string, string | boolean | string[]>;

const box = "flex min-h-11 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 text-left text-base shadow-xs sm:text-sm";

/** A list with search, for customers, products and other long lists. */
export function Combo({ id, value, options, onChange, placeholder = "Choose", invalid, clearable }: { id: string; value: string; options: Option[]; onChange: (v: string) => void; placeholder?: string; invalid?: boolean; clearable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const hit = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return options.filter((o) => { const t = `${o.label} ${o.hint ?? ""}`.toLowerCase(); return w.every((x) => t.includes(x)); }).slice(0, 60); }, [q, options]);
  const current = options.find((o) => o.value === value);
  const pick = (v: string) => { onChange(v); setOpen(false); setQ(""); btn.current?.focus(); };
  return (
    <div onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); e.preventDefault(); setOpen(false); btn.current?.focus(); } }}>
      <button ref={btn} type="button" id={id} aria-expanded={open} aria-haspopup="listbox" aria-invalid={invalid || undefined} onClick={() => setOpen(!open)} className={cn(box, invalid && "border-destructive")}>
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-muted-foreground")}>{current?.label ?? placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && (
        <div className="mt-1.5 rounded-lg border bg-card p-2 shadow-sm">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden /><Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (hit[0]) pick(hit[0].value); } }} placeholder="Search" aria-label="Search the list" className="pl-9" /></div>
          <div role="listbox" className="mt-1.5 max-h-56 overflow-y-auto overscroll-contain">
            {clearable && value && <button type="button" role="option" aria-selected={false} onClick={() => pick("")} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-muted"><X className="size-4" aria-hidden /> None</button>}
            {hit.map((o) => (
              <button type="button" role="option" aria-selected={o.value === value} key={o.value} onClick={() => pick(o.value)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted">
                <span className="min-w-0 flex-1"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}</span>
                {o.value === value && <Check className="size-4 text-primary" aria-hidden />}
              </button>
            ))}
            {!hit.length && <p className="px-2.5 py-3 text-sm text-muted-foreground">Nothing found.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Multi({ id, value, options, onChange }: { id: string; value: string[]; options: Option[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const hit = options.filter((o) => value.includes(o.value) || o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 80);
  return (
    <div className="rounded-lg border border-input p-2">
      <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
      <div className="mt-1 max-h-44 overflow-y-auto overscroll-contain">
        {hit.map((o) => (
          <label key={o.value} className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm hover:bg-muted">
            <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((x) => x !== o.value))} /> <span className="min-w-0 truncate">{o.label}</span>
          </label>
        ))}
        {!hit.length && <p className="p-2 text-sm text-muted-foreground">Nothing found.</p>}
      </div>
    </div>
  );
}

/** Phone camera or gallery. The picture is made smaller on the phone, then sent straight to private storage. */
export function PhotoInput({ id, value, type, onChange }: { id: string; value: string; type: UploadType; onChange: (path: string, file?: { name: string; type: string; size: number }) => void }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; preview?: string }>({});
  return (
    <div>
      <label htmlFor={id} className={cn(box, "cursor-pointer justify-center border-dashed py-2 font-medium")}>
        {state.busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
        {state.busy ? "Uploading…" : value ? "Replace the file" : "Take a photo or choose a file"}
      </label>
      <input id={id} type="file" accept="image/*,application/pdf" className="sr-only" disabled={state.busy} onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        setState({ busy: true });
        const r = await uploadFile(f, type);
        if ("error" in r) setState({ error: r.error }); else { setState({ preview: r.preview }); onChange(r.path, r); }
      }} />
      {state.error && <p role="alert" className="mt-1.5 text-xs font-medium text-destructive">{state.error}</p>}
      {value && !state.busy && (
        <div className="mt-2 flex items-center gap-3 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {state.preview && <img src={state.preview} alt="Preview" className="h-16 w-16 rounded-md border object-cover" />}
          <span className="flex items-center gap-1.5 text-success"><Check className="size-4" aria-hidden /> Attached</span>
          <button type="button" className="min-h-11 px-2 text-sm font-medium text-destructive" onClick={() => { setState({}); onChange(""); }}>Remove</button>
        </div>
      )}
    </div>
  );
}

/** Draws one field from its description. */
export function FieldInput({ f, id, value, values, error, onChange }: { f: Field; id: string; value: Values[string] | undefined; values: Values; error?: string; onChange: (v: Values[string]) => void }) {
  const t = f.type ?? "text", v = typeof value === "string" ? value : "";
  if (t === "check") {
    return (
      <label className="flex min-h-11 items-start gap-3 py-2 text-sm font-medium">
        <input id={id} type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span>{f.label}{f.hint && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{f.hint}</span>}{error && <span role="alert" className="mt-0.5 block text-xs text-destructive">{error}</span>}</span>
      </label>
    );
  }
  const options = f.by ? (f.options ?? []).filter((o) => o.group === values[f.by!]) : f.options ?? [];
  const props = { id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-e` : f.hint ? `${id}-h` : undefined };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{f.label}{!f.required && t !== "photo" && t !== "multi" && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
      {t === "select" && options.length > 10 ? <Combo id={id} value={v} options={options} onChange={onChange} placeholder={f.placeholder ?? f.none ?? "Choose"} invalid={!!error} clearable={!f.required} />
        : t === "select" ? <Select {...props} value={v} onChange={(e) => onChange(e.target.value)}>{(!f.required || !v) && <option value="">{f.none ?? (options.length ? "Choose" : "Nothing to choose yet")}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
        : t === "textarea" ? <Textarea {...props} value={v} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />
        : t === "multi" ? <Multi id={id} value={Array.isArray(value) ? value : []} options={options} onChange={onChange} />
        : t === "photo" ? <PhotoInput id={id} value={v} type={f.upload ?? "receipt"} onChange={(p) => onChange(p)} />
        : <Input {...props} value={v} placeholder={f.placeholder ?? (t === "money" ? "0.00" : undefined)} onChange={(e) => onChange(e.target.value)}
            type={t === "datetime" ? "datetime-local" : t === "date" || t === "tel" || t === "email" ? t : "text"} inputMode={t === "money" || t === "qty" ? "decimal" : t === "int" ? "numeric" : undefined} autoComplete="off" className={t === "money" || t === "qty" ? "num" : undefined} />}
      {f.hint && !error && <p id={`${id}-h`} className="text-xs text-muted-foreground">{f.hint}</p>}
      {error && <p id={`${id}-e`} role="alert" className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
