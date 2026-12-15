"use client";
import { FormMessage } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { saveSettingsAction } from "./actions";
import { LIMITS, LOCKED, OPTIONAL_TEXT, UNITS } from "./constants";

export interface SettingItem {
  key: string;
  value: unknown;
  description: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export function SettingsGroupForm({ items }: { items: SettingItem[] }) {
  const initial: Record<string, string | boolean> = {};
  for (const i of items) initial[`v_${i.key}`] = typeof i.value === "boolean" ? i.value : String(i.value ?? "");
  const { state, run, val, on } = useFormAction(saveSettingsAction, initial);

  return (
    <form action={run} className="space-y-4">
      <FormMessage state={state} />
      <ul className="divide-y divide-mist">
        {items.map((i) => {
          const id = `v_${i.key}`;
          const locked = LOCKED.has(i.key);
          const [min, max] = LIMITS[i.key] ?? [0, undefined];
          return (
            <li key={i.key} className="grid gap-2 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[1fr_14rem] sm:items-center sm:gap-6">
              <input type="hidden" name="keys" value={i.key} />
              <div className="min-w-0">
                <label htmlFor={id} className="text-sm font-medium">
                  {i.description ?? i.key}
                </label>
                <p className="truncate font-mono text-[0.7rem] text-slate">
                  {i.key}
                  {i.updatedBy ? ` · changed by ${i.updatedBy}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 sm:justify-end">
                {locked ? (
                  <Badge title="Fixed: changing it would break existing records">{String(i.value)}</Badge>
                ) : typeof i.value === "boolean" ? (
                  <Checkbox id={id} name={id} defaultChecked={on(id)} label={<span className="text-slate">On</span>} />
                ) : typeof i.value === "number" ? (
                  <>
                    <Input id={id} name={id} type="number" min={min} max={max} defaultValue={val(id)} className="h-10 w-28 text-right tabular-nums" />
                    {UNITS[i.key] && <span className="w-14 text-sm text-slate">{UNITS[i.key]}</span>}
                  </>
                ) : (
                  <Input
                    id={id}
                    name={id}
                    defaultValue={val(id)}
                    maxLength={OPTIONAL_TEXT[i.key]?.max ?? 120}
                    placeholder={OPTIONAL_TEXT[i.key]?.placeholder}
                    type={i.key === "videos.app_url" ? "url" : "text"}
                    inputMode={i.key === "videos.app_url" ? "url" : undefined}
                    className="h-10"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex justify-end">
        <SubmitButton size="sm" pendingText="Saving…">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}
