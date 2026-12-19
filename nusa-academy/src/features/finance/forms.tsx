"use client";
import { startTransition, useActionState, useMemo, useRef, useState, type ReactNode } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";
import { cn, formatMYR } from "@/lib/utils";
import {
  adjustCreditsAction,
  adjustEarningAction,
  createPackageAction,
  extendPackageAction,
  markAttendanceAction,
  recordRefundAction,
  savePackageScopeAction,
  savePaymentMethodAction,
  savePayRuleAction,
  sellPackageAction,
  submitPaymentAction,
  updatePackageAction,
} from "./actions";
import { ATTENDANCE, PAY_RULE_TYPES, RECEIPT_MAX_MB, RECEIPT_TYPES } from "./constants";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;
type Helpers = { val: (k: string) => string; on: (k: string) => boolean; err: (k: string) => string | undefined };

// -----------------------------------------------------------------------------
// A button that opens a small form in a dialog; the outcome shows under it.
// -----------------------------------------------------------------------------
export function ActionDialog({
  trigger,
  triggerVariant = "secondary",
  triggerSize = "sm",
  title,
  description,
  confirmLabel = "Save",
  confirmVariant = "primary",
  action,
  hidden,
  initial,
  children,
}: {
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  action: Action;
  hidden: Record<string, string>;
  initial?: Record<string, string | number | boolean | null | undefined>;
  children: (h: Helpers) => ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { state, run, val, on, err } = useFormAction(action, initial);
  return (
    <div>
      <Button type="button" size={triggerSize} variant={triggerVariant} onClick={() => ref.current?.showModal()}>
        {trigger}
      </Button>
      {state?.error && (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
      {state?.ok && state.message && (
        <p className="mt-1.5 text-sm text-success" role="status">
          {state.message}
        </p>
      )}
      <dialog
        ref={ref}
        className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-mist bg-white p-0 shadow-[var(--shadow-pop)] backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <form action={run} onSubmit={() => ref.current?.close()} className="space-y-4 p-6">
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {description && <div className="mt-1.5 text-sm text-slate">{description}</div>}
          </div>
          {children({ val, on, err })}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>
              Back
            </Button>
            <Button type="submit" variant={confirmVariant}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

// =============================================================================
// Package catalogue
// =============================================================================
export type PackageInitial = {
  id?: string;
  name?: string;
  description?: string | null;
  audience?: string;
  price_myr?: number;
  credits?: number;
  validity_days?: number;
  sale_ends_on?: string | null;
  is_transferable?: boolean;
  transfer_rules?: string | null;
  is_active?: boolean;
  sort_order?: number;
  price_per_coach?: boolean;
  discount_percent?: number;
  coach_price_is_total?: boolean;
};

export function PackageForm({ base, pkg }: { base: string; pkg?: PackageInitial }) {
  const editing = Boolean(pkg?.id);
  const { state, run, val, on, err } = useFormAction(editing ? updatePackageAction : createPackageAction, {
    audience: "all",
    credits: 5,
    validity_days: 90,
    sort_order: 100,
    is_active: true,
    coach_price_is_total: true,
    ...(pkg ?? {}),
  });
  return (
    <form action={run} className="space-y-5" noValidate>
      <input type="hidden" name="base" value={base} />
      {editing && <input type="hidden" name="id" value={pkg!.id} />}
      {editing && <input type="hidden" name="is_active_present" value="1" />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Package name" htmlFor="name" error={err("name")}>
          <Input id="name" name="name" defaultValue={val("name")} aria-invalid={!!err("name")} placeholder="e.g. 5-Session Package" />
        </Field>
        <Field label="For" htmlFor="audience">
          <Select id="audience" name="audience" defaultValue={val("audience")}>
            <option value="all">Everyone</option>
            <option value="adult">Adults only</option>
            <option value="junior">Juniors only</option>
          </Select>
        </Field>
      </div>
      <Field label="Description" htmlFor="description" hint="Shown to students when they buy.">
        <Textarea id="description" name="description" rows={2} defaultValue={val("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Price (RM)" htmlFor="price_myr" error={err("price_myr")}>
          <Input id="price_myr" name="price_myr" inputMode="decimal" defaultValue={val("price_myr")} aria-invalid={!!err("price_myr")} placeholder="0.00" />
        </Field>
        <Field label="Lessons (credits)" htmlFor="credits" error={err("credits")}>
          <Input id="credits" name="credits" inputMode="numeric" defaultValue={val("credits")} aria-invalid={!!err("credits")} />
        </Field>
        <Field label="Valid for (days)" htmlFor="validity_days" error={err("validity_days")} hint="Counted from the day it starts.">
          <Input id="validity_days" name="validity_days" inputMode="numeric" defaultValue={val("validity_days")} aria-invalid={!!err("validity_days")} />
        </Field>
      </div>
      <div className="space-y-3 rounded-xl border border-mist p-4">
        <Checkbox name="price_per_coach" defaultChecked={on("price_per_coach")} label="Price from the coach's own lesson price" />
        <p className="text-xs text-slate">
          The student chooses a coach when buying. Price = that coach's price for the package programme (see the next box), less the discount. The fixed price above is used only if a coach has no price.
        </p>
        <input type="hidden" name="coach_price_is_total_present" value="1" />
        <Checkbox name="coach_price_is_total" defaultChecked={on("coach_price_is_total")} label="The coach's price is for the whole package (not per lesson)" />
        <p className="text-xs text-slate">
          Ticked: the coach's price for the package programme (Coaches → Lesson prices) is the package price. Not ticked: it is multiplied by the number of lessons.
        </p>
        <Field label="Package discount % (optional)" htmlFor="discount_percent" error={err("discount_percent")} hint="0 = no discount. Only used with the box above ticked.">
          <Input id="discount_percent" name="discount_percent" inputMode="decimal" defaultValue={val("discount_percent")} aria-invalid={!!err("discount_percent")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Last day on sale (optional)" htmlFor="sale_ends_on" hint="Leave empty to keep selling.">
          <Input id="sale_ends_on" name="sale_ends_on" type="date" defaultValue={val("sale_ends_on")} />
        </Field>
        <Field label="Order in lists" htmlFor="sort_order">
          <Input id="sort_order" name="sort_order" inputMode="numeric" defaultValue={val("sort_order")} />
        </Field>
      </div>
      <Checkbox name="is_transferable" defaultChecked={on("is_transferable")} label="Can be transferred to another student (staff decide)" />
      <Field label="Transfer rules (optional)" htmlFor="transfer_rules">
        <Input id="transfer_rules" name="transfer_rules" defaultValue={val("transfer_rules")} />
      </Field>
      {editing && <Checkbox name="is_active" defaultChecked={on("is_active")} label="On sale (students can buy it)" />}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save package" : "Create package"}</SubmitButton>
      </div>
    </form>
  );
}

export function PackageScopeForm({
  id,
  programmes,
  locations,
  programmeIds,
  locationIds,
  coaches,
  coachIds,
}: {
  id: string;
  programmes: { id: string; name: string; is_active: boolean }[];
  locations: { id: string; name: string; is_active: boolean }[];
  programmeIds: string[];
  locationIds: string[];
  coaches: { id: string; display_name: string; is_active: boolean }[];
  coachIds: string[];
}) {
  const [state, run] = useActionState(savePackageScopeAction, null);
  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="id" value={id} />
      <FormMessage state={state} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Lessons it can be used for</legend>
        <p className="mb-3 text-xs text-slate">Tick none to allow every programme.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {programmes.map((p) => (
            <Checkbox key={p.id} name="programme_ids" value={p.id} defaultChecked={programmeIds.includes(p.id)} label={`${p.name}${p.is_active ? "" : " (inactive)"}`} />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Locations</legend>
        <p className="mb-3 text-xs text-slate">Tick none to allow every location.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {locations.map((l) => (
            <Checkbox key={l.id} name="location_ids" value={l.id} defaultChecked={locationIds.includes(l.id)} label={`${l.name}${l.is_active ? "" : " (closed)"}`} />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Coaches</legend>
        <p className="mb-3 text-xs text-slate">The coach this package is sold for (shown to students when they buy). Tick none for any coach. Students can still book another coach for private lessons: if that coach charges more, they pay the difference. Coaches with the same price? Tick all of them and there is no difference to pay.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {coaches.map((c) => (
            <Checkbox key={c.id} name="coach_ids" value={c.id} defaultChecked={coachIds.includes(c.id)} label={`${c.display_name}${c.is_active ? "" : " (inactive)"}`} />
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save where it can be used</SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Payment form (payer uploads the receipt straight to private storage first)
// =============================================================================
export type PayMethod = { id: string; name: string; instructions: string | null; requires_reference: boolean; requires_receipt: boolean };

export function PaymentForm({
  studentId,
  purchaseId,
  bookingId,
  due,
  methods,
  done,
  staff = false,
  canVerify = false,
  today,
}: {
  studentId: string;
  purchaseId?: string;
  bookingId?: string;
  due: number;
  methods: PayMethod[];
  done: string;
  staff?: boolean;
  canVerify?: boolean;
  today: string;
}) {
  const [state, formAction, pending] = useActionState(submitPaymentAction, null);
  const [methodId, setMethodId] = useState(state?.values?.method_id ?? (staff ? methods.find((m) => !m.requires_receipt)?.id : methods.find((m) => m.requires_receipt)?.id) ?? methods[0]?.id ?? "");
  const [upload, setUpload] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const method = useMemo(() => methods.find((m) => m.id === methodId), [methods, methodId]);
  const echoed = state && !state.ok ? state.values : undefined;
  const v = (k: string, d = "") => echoed?.[k] ?? d;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const file = fd.get("receipt");
    fd.delete("receipt");
    setUpload({ busy: false });
    if (file instanceof File && file.size > 0) {
      const ext = RECEIPT_TYPES[file.type];
      if (!ext) return setUpload({ busy: false, error: "Upload a photo (JPG, PNG, WEBP, HEIC) or a PDF." });
      if (file.size > RECEIPT_MAX_MB * 1024 * 1024) return setUpload({ busy: false, error: `The file is larger than ${RECEIPT_MAX_MB} MB.` });
      setUpload({ busy: true });
      const path = `${studentId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("payment-receipts").upload(path, file, { contentType: file.type, upsert: false });
      if (error) return setUpload({ busy: false, error: "The receipt could not be uploaded. Check your connection and try again." });
      fd.set("receipt_path", path);
      setUpload({ busy: false });
    }
    startTransition(() => formAction(fd));
  }

  const busy = pending || upload.busy;
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <input type="hidden" name="done" value={done} />
      {purchaseId && <input type="hidden" name="purchase_id" value={purchaseId} />}
      {bookingId && <input type="hidden" name="booking_id" value={bookingId} />}
      {staff && <input type="hidden" name="staff" value="1" />}
      <FormMessage state={state} />
      {upload.error && <FormMessage state={{ ok: false, error: upload.error }} />}
      <Field label={staff ? "Paid by" : "How did you pay?"} htmlFor="method_id" error={state?.fieldErrors?.method_id}>
        <Select id="method_id" name="method_id" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
          {methods.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </Field>
      {method?.instructions && (
        <div className="rounded-xl border border-mist bg-paper px-4 py-3 text-sm whitespace-pre-line">{method.instructions}</div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (RM)" htmlFor="amount" hint={`Left to pay: ${formatMYR(due)}`} error={state?.fieldErrors?.amount}>
          <Input id="amount" name="amount" inputMode="decimal" defaultValue={v("amount", due > 0 ? due.toFixed(2) : "")} aria-invalid={!!state?.fieldErrors?.amount} />
        </Field>
        <Field label="Date paid" htmlFor="paid_on" error={state?.fieldErrors?.paid_on}>
          <Input id="paid_on" name="paid_on" type="date" max={today} defaultValue={v("paid_on", today)} />
        </Field>
      </div>
      <Field
        label={method?.requires_reference ? "Transfer reference" : "Reference (optional)"}
        htmlFor="reference"
        hint="The reference or transaction number on the bank / DuitNow receipt."
      >
        <Input id="reference" name="reference" maxLength={120} defaultValue={v("reference")} />
      </Field>
      <Field
        label={method?.requires_receipt && !staff ? "Receipt (photo or PDF)" : "Receipt (optional)"}
        htmlFor="receipt"
        hint={`Kept private — only you and the academy's finance staff can open it. Up to ${RECEIPT_MAX_MB} MB.`}
      >
        <Input id="receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="h-auto py-2 text-sm" />
      </Field>
      <Field label="Note (optional)" htmlFor="note">
        <Textarea id="note" name="note" rows={2} maxLength={500} defaultValue={v("note")} />
      </Field>
      {staff && canVerify && <Checkbox name="verify_now" defaultChecked label="Money received — verify now and issue the receipt" />}
      <div className="flex justify-end">
        <Button type="submit" loading={busy}>
          {upload.busy ? "Uploading receipt…" : pending ? "Sending…" : staff ? "Record payment" : "Send payment for checking"}
        </Button>
      </div>
    </form>
  );
}

// =============================================================================
// Staff: sell a package, adjust credits, extend, refund
// =============================================================================
export function SellPackageForm({
  studentId,
  packages,
  coaches,
}: {
  studentId: string;
  packages: { id: string; name: string; price_myr: number; credits: number; price_per_coach?: boolean }[];
  coaches: { id: string; display_name: string }[];
}) {
  const { state, run, val, on, err } = useFormAction(sellPackageAction, {});
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="student_id" value={studentId} />
      <FormMessage state={state} />
      <Field label="Package" htmlFor="package_id" error={err("package_id")}>
        <Select id="package_id" name="package_id" defaultValue={val("package_id")}>
          <option value="">Choose a package…</option>
          {packages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.credits} lesson{p.credits === 1 ? "" : "s"} · {p.price_per_coach ? "price from coach" : formatMYR(p.price_myr)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Coach (needed for packages priced from the coach)" htmlFor="coach_id">
        <Select id="coach_id" name="coach_id" defaultValue={val("coach_id")}>
          <option value="">No coach</option>
          {coaches.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Price (RM, optional)" htmlFor="price_myr" hint="Leave empty for the list price." error={err("price_myr")}>
          <Input id="price_myr" name="price_myr" inputMode="decimal" defaultValue={val("price_myr")} />
        </Field>
        <Field label="Note" htmlFor="note" hint="Needed when the price is different.">
          <Input id="note" name="note" maxLength={500} defaultValue={val("note")} />
        </Field>
      </div>
      <Checkbox name="activate" defaultChecked={on("activate")} label="Start it now (the student pays later)" />
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Sell package</SubmitButton>
      </div>
    </form>
  );
}

export function AdjustCreditsButton({ purchaseId }: { purchaseId: string }) {
  return (
    <ActionDialog
      trigger="Adjust credits"
      title="Adjust credits"
      description="Add (e.g. 2) or remove (e.g. -1) lesson credits. The reason is kept in the history."
      action={adjustCreditsAction}
      hidden={{ purchase_id: purchaseId }}
    >
      {({ val }) => (
        <>
          <Field label="Credits" htmlFor={`cr-${purchaseId}`}>
            <Input id={`cr-${purchaseId}`} name="credits" inputMode="numeric" defaultValue={val("credits")} placeholder="e.g. 1 or -1" />
          </Field>
          <Field label="Reason" htmlFor={`crr-${purchaseId}`}>
            <Input id={`crr-${purchaseId}`} name="reason" maxLength={500} defaultValue={val("reason")} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function ExtendPackageButton({ purchaseId, current }: { purchaseId: string; current?: string | null }) {
  return (
    <ActionDialog
      trigger="Extend expiry"
      title="Extend expiry"
      description={current ? `Currently the last day is ${current}. An expired package gets its expired credits back.` : undefined}
      action={extendPackageAction}
      hidden={{ purchase_id: purchaseId }}
    >
      {({ val }) => (
        <>
          <Field label="New last day" htmlFor={`ex-${purchaseId}`}>
            <Input id={`ex-${purchaseId}`} name="last_day" type="date" defaultValue={val("last_day")} />
          </Field>
          <Field label="Reason" htmlFor={`exr-${purchaseId}`}>
            <Input id={`exr-${purchaseId}`} name="reason" maxLength={500} defaultValue={val("reason")} placeholder="e.g. Injury break" />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function RefundButton({
  paymentId,
  max,
  forPackage,
  methods,
}: {
  paymentId: string;
  max: number;
  forPackage: boolean;
  methods: { id: string; name: string }[];
}) {
  return (
    <ActionDialog
      trigger="Record refund"
      triggerVariant="secondary"
      title="Record a refund"
      description={`Up to ${formatMYR(max)} can still be refunded on this payment. Record it after the money has been returned.`}
      confirmLabel="Record refund"
      action={recordRefundAction}
      hidden={{ payment_id: paymentId }}
    >
      {({ val }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount (RM)" htmlFor={`rf-${paymentId}`}>
              <Input id={`rf-${paymentId}`} name="amount" inputMode="decimal" defaultValue={val("amount")} />
            </Field>
            {forPackage && (
              <Field label="Credits to remove" htmlFor={`rfc-${paymentId}`} hint="Lessons no longer available.">
                <Input id={`rfc-${paymentId}`} name="credits" inputMode="numeric" defaultValue={val("credits") || "0"} />
              </Field>
            )}
          </div>
          <Field label="Reason" htmlFor={`rfr-${paymentId}`}>
            <Input id={`rfr-${paymentId}`} name="reason" maxLength={500} defaultValue={val("reason")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Refunded by (optional)" htmlFor={`rfm-${paymentId}`}>
              <Select id={`rfm-${paymentId}`} name="method_id" defaultValue={val("method_id")}>
                <option value="">—</option>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reference (optional)" htmlFor={`rfx-${paymentId}`}>
              <Input id={`rfx-${paymentId}`} name="reference" maxLength={120} defaultValue={val("reference")} />
            </Field>
          </div>
        </>
      )}
    </ActionDialog>
  );
}

export function PaymentMethodForm({ m }: { m: { id: string; name: string; instructions: string | null; requires_reference: boolean; requires_receipt: boolean; is_active: boolean; is_online: boolean } }) {
  const { state, run, val, on } = useFormAction(savePaymentMethodAction, m);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="id" value={m.id} />
      <FormMessage state={state} />
      <Field label="Name" htmlFor={`pm-${m.id}`}>
        <Input id={`pm-${m.id}`} name="name" defaultValue={val("name")} />
      </Field>
      <Field label="Instructions for payers" htmlFor={`pmi-${m.id}`} hint="e.g. bank name, account name and number, DuitNow ID.">
        <Textarea id={`pmi-${m.id}`} name="instructions" rows={3} defaultValue={val("instructions")} />
      </Field>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox name="requires_reference" defaultChecked={on("requires_reference")} label="Reference needed" />
        <Checkbox name="requires_receipt" defaultChecked={on("requires_receipt")} label="Receipt upload needed" />
        <Checkbox name="is_active" defaultChecked={on("is_active")} label={m.is_online ? "On (gateway comes later)" : "On"} />
      </div>
      <div className="flex justify-end">
        <SubmitButton size="sm" pendingText="Saving…">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}

// =============================================================================
// Attendance: four big buttons per student (works well on a phone at the range)
// =============================================================================
export function AttendanceButtons({ bookingId, current, notes }: { bookingId: string; current?: string | null; notes?: string | null }) {
  const [state, run, pending] = useActionState(markAttendanceAction, null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [showNote, setShowNote] = useState(Boolean(notes));
  const selected = pending ? chosen : current;
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="booking_id" value={bookingId} />
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Attendance">
        {ATTENDANCE.map((a) => (
          <button
            key={a.key}
            type="submit"
            name="status"
            value={a.key}
            disabled={pending}
            onClick={() => setChosen(a.key)}
            aria-pressed={selected === a.key}
            title={a.hint}
            className={cn(
              "h-10 rounded-xl border text-xs font-medium transition sm:text-sm",
              selected === a.key
                ? a.tone === "danger"
                  ? "border-danger bg-danger text-white"
                  : a.tone === "neutral"
                    ? "border-steel bg-steel text-white"
                    : "border-ink bg-ink text-white"
                : "border-mist bg-white hover:border-silver",
            )}
          >
            {a.label}
          </button>
        ))}
      </div>
      {showNote ? (
        <Input name="notes" defaultValue={notes ?? ""} maxLength={1000} placeholder="Note (optional) — saved with the next mark" className="h-9 text-sm" />
      ) : (
        <button type="button" className="text-xs text-slate underline-offset-2 hover:underline" onClick={() => setShowNote(true)}>
          Add a note
        </button>
      )}
      {state?.error && (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
      {state?.ok && state.message && (
        <p className="text-sm text-success" role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}

// =============================================================================
// Coach pay
// =============================================================================
export type RuleInitial = {
  id?: string;
  coach_id?: string | null;
  programme_id?: string | null;
  location_id?: string | null;
  rule_type?: string;
  amount_myr?: number | null;
  percentage?: number | null;
  description?: string | null;
  priority?: number;
  effective_from?: string;
  effective_to?: string | null;
  is_active?: boolean;
};

export function PayRuleForm({
  rule,
  coaches,
  programmes,
  locations,
  defaultFrom,
}: {
  rule?: RuleInitial;
  coaches: { id: string; display_name: string }[];
  programmes: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  defaultFrom: string;
}) {
  const { state, run, val, on, err } = useFormAction(savePayRuleAction, {
    rule_type: "per_lesson_fixed",
    priority: 100,
    effective_from: defaultFrom,
    is_active: true,
    ...(rule ?? {}),
  });
  const [type, setType] = useState(val("rule_type") || "per_lesson_fixed");
  const unit = PAY_RULE_TYPES.find((t) => t.key === type)?.unit;
  const sfx = rule?.id ?? "new";
  return (
    <form action={run} className="space-y-4" noValidate>
      {rule?.id && <input type="hidden" name="id" value={rule.id} />}
      {rule?.id && <input type="hidden" name="is_active_present" value="1" />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Coach" htmlFor={`rc-${sfx}`}>
          <Select id={`rc-${sfx}`} name="coach_id" defaultValue={val("coach_id")}>
            <option value="">Every coach (academy default)</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Programme" htmlFor={`rp-${sfx}`}>
          <Select id={`rp-${sfx}`} name="programme_id" defaultValue={val("programme_id")}>
            <option value="">Any programme</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Location" htmlFor={`rl-${sfx}`}>
          <Select id={`rl-${sfx}`} name="location_id" defaultValue={val("location_id")}>
            <option value="">Any location</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Pay" htmlFor={`rt-${sfx}`} hint={PAY_RULE_TYPES.find((t) => t.key === type)?.hint} error={err("rule_type")}>
          <Select id={`rt-${sfx}`} name="rule_type" value={type} onChange={(e) => setType(e.target.value)}>
            {PAY_RULE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        {unit === "amount" && (
          <Field label="Amount (RM)" htmlFor={`ra-${sfx}`} error={err("amount_myr")}>
            <Input id={`ra-${sfx}`} name="amount_myr" inputMode="decimal" defaultValue={val("amount_myr")} aria-invalid={!!err("amount_myr")} />
          </Field>
        )}
        {unit === "percentage" && (
          <Field label="Percentage" htmlFor={`rpc-${sfx}`} error={err("percentage")}>
            <Input id={`rpc-${sfx}`} name="percentage" inputMode="decimal" defaultValue={val("percentage")} aria-invalid={!!err("percentage")} placeholder="e.g. 60" />
          </Field>
        )}
        <Field label="Priority" htmlFor={`rpr-${sfx}`} hint="Lower number wins; then the most specific rule.">
          <Input id={`rpr-${sfx}`} name="priority" inputMode="numeric" defaultValue={val("priority")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="From" htmlFor={`rf-${sfx}`} error={err("effective_from")}>
          <Input id={`rf-${sfx}`} name="effective_from" type="date" defaultValue={val("effective_from")} />
        </Field>
        <Field label="Until (optional)" htmlFor={`ru-${sfx}`} error={err("effective_to")}>
          <Input id={`ru-${sfx}`} name="effective_to" type="date" defaultValue={val("effective_to")} />
        </Field>
        <Field label={type === "custom" ? "Description" : "Description (optional)"} htmlFor={`rd-${sfx}`} error={err("description")}>
          <Input id={`rd-${sfx}`} name="description" maxLength={300} defaultValue={val("description")} />
        </Field>
      </div>
      {rule?.id && <Checkbox name="is_active" defaultChecked={on("is_active")} label="Rule in use" />}
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{rule?.id ? "Save rule" : "Add rule"}</SubmitButton>
      </div>
    </form>
  );
}

export function AdjustEarningButton({ earningId, amount }: { earningId: string; amount: number }) {
  return (
    <ActionDialog
      trigger="Change"
      triggerVariant="ghost"
      title="Change this pay line"
      description="A changed line is kept as it is when the month is recalculated."
      action={adjustEarningAction}
      hidden={{ earning_id: earningId }}
      initial={{ amount: Number(amount).toFixed(2) }}
    >
      {({ val }) => (
        <>
          <Field label="Amount (RM)" htmlFor={`ea-${earningId}`}>
            <Input id={`ea-${earningId}`} name="amount" inputMode="decimal" defaultValue={val("amount")} />
          </Field>
          <Field label="Reason" htmlFor={`er-${earningId}`}>
            <Input id={`er-${earningId}`} name="reason" maxLength={300} defaultValue={val("reason")} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}
