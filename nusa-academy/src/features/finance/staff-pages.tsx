import Link from "next/link";
import { ExternalLink, FileText, Package, Plus, Wallet } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { academyDayRange, formatDate, formatDateTime, formatMYR } from "@/lib/utils";
import { ReasonAction } from "@/features/booking/forms";
import { cancelPurchaseAction, rejectPaymentAction, removePackageAction, runExpiryAction, verifyPaymentAction, waiveLateFeeAction } from "./actions";
import { LedgerList, PaymentBadge, PaymentList, PurchaseSummary, paymentFor } from "./components";
import {
  AdjustCreditsButton,
  ExtendPackageButton,
  PackageForm,
  PackageScopeForm,
  PaymentForm,
  PaymentMethodForm,
  RefundButton,
  SellPackageForm,
} from "./forms";
import { familyFinance, forStudent, getPackage, getPayment, listPackages, listPayments, paymentMethods, personName, receiptLink } from "./queries";

const AUDIENCE: Record<string, string> = { all: "Everyone", adult: "Adults", junior: "Juniors" };

// =============================================================================
// Package catalogue
// =============================================================================
export async function PackagesListPage({ access, base }: StaffPageProps) {
  const { rows, error } = await listPackages();
  const add = (
    <ButtonLink href={`${base}/packages/new`}>
      <Plus className="h-4 w-4" /> Add package
    </ButtonLink>
  );
  return (
    <>
      <PageHeader
        eyebrow="Packages"
        title="Lesson packages"
        description="Bundles of lesson credits students buy. Price and lessons are copied into each sale, so changes here never alter what was already sold."
        actions={add}
      />
      {error && <Alert tone="danger">Could not load packages: {error}</Alert>}
      <Card>
        {!error && rows.length === 0 ? (
          <EmptyState icon={Package} title="No packages yet" description="Create a package such as 5 private lessons valid for 90 days." action={add} />
        ) : (
          <ul className="divide-y divide-mist">
            {rows.map((p) => (
              <li key={p.id}>
                <Link href={`${base}/packages/${p.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-paper/60">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-slate">
                      {p.credits} lesson{p.credits === 1 ? "" : "s"} · {p.validity_days} days · {AUDIENCE[p.audience]}
                      {p.package_programmes.length > 0 && <> · {p.package_programmes.map((x) => x.programmes?.name).join(", ")}</>}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatMYR(p.price_myr)}</span>
                  {!p.is_active && <Badge>Off sale</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {can(access, "packages.manage") && (
        <Card className="mt-6">
          <CardHeader
            title="Expiry"
            description="Packages past their last day expire automatically when a lesson is marked. Run it now to tidy up every student's balance."
            action={<ConfirmAction trigger="Expire due packages" title="Expire packages now?" description="Credits left on packages past their last day are removed (lessons already booked before the expiry keep theirs)." action={runExpiryAction} />}
          />
        </Card>
      )}
    </>
  );
}

export function NewPackagePage({ base }: StaffPageProps) {
  return (
    <>
      <BackLink href={`${base}/packages`} label="Packages" />
      <PageHeader eyebrow="Packages" title="Add a package" description="Next you can choose which lessons and locations it covers." />
      <Card>
        <CardBody className="py-6">
          <PackageForm base={base} />
        </CardBody>
      </Card>
    </>
  );
}

export async function PackageDetailPage({ access, base, id, created }: StaffPageProps & { id: string; created?: boolean }) {
  const { pkg, programmes, locations, coaches } = await getPackage(id);
  if (!pkg) {
    return (
      <>
        <BackLink href={`${base}/packages`} label="Packages" />
        <Card>
          <EmptyState icon={Package} title="Package not found" />
        </Card>
      </>
    );
  }
  return (
    <>
      <BackLink href={`${base}/packages`} label="Packages" />
      <PageHeader eyebrow="Package" title={pkg.name} description={`${pkg.credits} lessons · ${formatMYR(pkg.price_myr)} · ${pkg.validity_days} days`} />
      {created && <Alert tone="success" title="Package created" className="mb-6">Now choose which lessons, locations and coaches it covers (or leave all open).</Alert>}
      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <PackageForm base={base} pkg={pkg} />
            {can(access, "packages.manage") && (
              <div className="mt-6 border-t border-mist pt-4">
                <ConfirmAction
                  trigger="Remove package"
                  triggerVariant="ghost"
                  title={`Remove ${pkg.name}?`}
                  description="A package that was never sold is deleted. One that students already bought is only taken off sale, so their lessons and history stay."
                  confirmLabel="Remove"
                  confirmVariant="danger"
                  action={removePackageAction}
                  hidden={{ id: pkg.id, base }}
                />
              </div>
            )}
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title="Where it can be used" description="Bookings use a package only for these lessons, locations and coaches." />
          <CardBody>
            <PackageScopeForm
              id={pkg.id}
              programmes={programmes}
              locations={locations}
              programmeIds={pkg.package_programmes.map((x) => x.programme_id)}
              locationIds={pkg.package_locations.map((x) => x.location_id)}
              coaches={coaches}
              coachIds={pkg.package_coaches.map((x) => x.coach_id)}
            />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

// =============================================================================
// Payments: verification queue and history
// =============================================================================
export async function PaymentsPage({ access, base, tab }: StaffPageProps & { tab: "check" | "all" }) {
  const today = academyDayRange();
  const monthStart = `${today.ymd.slice(0, 7)}-01T00:00:00+08:00`;
  const supabase = await createClient();
  const [queue, recent, month] = await Promise.all([
    listPayments({ statuses: ["submitted"], limit: 200 }),
    tab === "all" ? listPayments({ statuses: ["verified", "rejected", "refunded", "partially_refunded"], limit: 100 }) : Promise.resolve({ rows: [], error: null }),
    supabase.from("payments").select("amount_myr, status").gte("verified_at", new Date(monthStart).toISOString()).in("status", ["verified", "partially_refunded", "refunded"]),
  ]);
  const received = (month.data ?? []).reduce((s, p) => s + Number(p.amount_myr), 0);
  const waiting = queue.rows.reduce((s, p) => s + Number(p.amount_myr), 0);
  const rows = tab === "check" ? queue.rows : recent.rows;
  return (
    <>
      <PageHeader
        eyebrow="Payments"
        title="Payments"
        description="Receipts sent by students and parents wait here until someone with “Verify payments” checks the money arrived."
        actions={
          can(access, "payments.manage") ? (
            <ButtonLink href={`${base}/payments/methods`} variant="secondary">
              Payment methods
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="To check" value={queue.rows.length} hint={formatMYR(waiting)} icon={Wallet} />
        <StatCard label="Received this month" value={formatMYR(received)} icon={Wallet} />
        <StatCard label="Receipts this month" value={(month.data ?? []).length} icon={FileText} />
      </div>
      <div className="mt-6 mb-3 flex gap-2" role="tablist">
        <ButtonLink href={`${base}/payments`} size="sm" variant={tab === "check" ? "primary" : "secondary"} role="tab" aria-selected={tab === "check"}>
          To check ({queue.rows.length})
        </ButtonLink>
        <ButtonLink href={`${base}/payments?tab=all`} size="sm" variant={tab === "all" ? "primary" : "secondary"} role="tab" aria-selected={tab === "all"}>
          Checked
        </ButtonLink>
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={Wallet} title={tab === "check" ? "Nothing to check" : "No payments yet"} description={tab === "check" ? "New receipts appear here." : undefined} />
        ) : (
          <PaymentList rows={rows} showStudent href={(id) => `${base}/payments/${id}`} />
        )}
      </Card>
    </>
  );
}

export async function PaymentDetailPage({ access, base, id }: StaffPageProps & { id: string }) {
  const p = await getPayment(id);
  if (!p) {
    return (
      <>
        <BackLink href={`${base}/payments`} label="Payments" />
        <Card>
          <EmptyState icon={Wallet} title="Payment not found" />
        </Card>
      </>
    );
  }
  const [link, methods] = await Promise.all([receiptLink(p.receipt_path), paymentMethods(true)]);
  const refunded = p.refunds.filter((r) => r.status === "processed").reduce((s, r) => s + Number(r.amount_myr), 0);
  const studentHref = `${base}/students/${p.student_id}/packages`;
  return (
    <>
      <BackLink href={`${base}/payments`} label="Payments" />
      <PageHeader eyebrow={personName(p.students)} title={`${formatMYR(p.amount_myr)} · ${paymentFor(p)}`} actions={<PaymentBadge status={p.status} />} />
      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate">Student</dt>
              <dd>
                <Link href={studentHref} className="font-medium underline-offset-2 hover:underline">
                  {personName(p.students)}
                </Link>
              </dd>
              <dt className="text-slate">Method</dt>
              <dd>{p.payment_methods?.name}</dd>
              <dt className="text-slate">Reference</dt>
              <dd>{p.reference ?? "—"}</dd>
              <dt className="text-slate">Paid on</dt>
              <dd>{p.paid_at ? formatDate(p.paid_at) : "—"}</dd>
              <dt className="text-slate">Sent</dt>
              <dd>{formatDateTime(p.created_at)}</dd>
              {p.notes && (
                <>
                  <dt className="text-slate">Note</dt>
                  <dd>{p.notes}</dd>
                </>
              )}
              {p.receipt_number && (
                <>
                  <dt className="text-slate">Receipt no.</dt>
                  <dd>{p.receipt_number}</dd>
                </>
              )}
              {p.rejection_reason && (
                <>
                  <dt className="text-slate">Not accepted</dt>
                  <dd className="text-danger">{p.rejection_reason}</dd>
                </>
              )}
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              {link ? (
                <a href={link} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-mist px-3 text-sm font-medium hover:border-silver">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open uploaded receipt
                </a>
              ) : (
                p.receipt_path && <span className="text-sm text-slate">The uploaded file could not be found.</span>
              )}
              {p.receipt_number && (
                <a href={`/receipts/${p.id}`} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-mist px-3 text-sm font-medium hover:border-silver">
                  <FileText className="h-4 w-4" aria-hidden="true" /> Receipt PDF
                </a>
              )}
            </div>
          </CardBody>
        </Card>
        <Card className="self-start">
          <CardHeader title={p.status === "submitted" ? "Check this payment" : "Refunds"} />
          <CardBody className="space-y-4">
            {p.status === "submitted" &&
              (can(access, "payments.verify") ? (
                <div className="flex flex-wrap gap-2">
                  <ConfirmAction
                    trigger="Verify — money received"
                    triggerVariant="primary"
                    triggerSize="md"
                    title="Verify this payment?"
                    description={`Confirm ${formatMYR(p.amount_myr)} arrived in the academy account. A receipt is issued and the package starts once fully paid.`}
                    confirmLabel="Verify"
                    action={verifyPaymentAction}
                    hidden={{ payment_id: p.id }}
                  />
                  <ReasonAction
                    trigger="Not accepted"
                    triggerVariant="secondary"
                    triggerSize="md"
                    title="Not accept this payment?"
                    description="The payer sees your reason and can send it again."
                    required
                    placeholder="e.g. No transfer found with this reference"
                    confirmLabel="Not accepted"
                    confirmVariant="danger"
                    action={rejectPaymentAction}
                    hidden={{ payment_id: p.id }}
                  />
                </div>
              ) : (
                <Alert tone="info">Verifying needs the “Verify payments” permission.</Alert>
              ))}
            {p.refunds.length > 0 && (
              <ul className="divide-y divide-mist rounded-xl border border-mist text-sm">
                {p.refunds.map((r) => (
                  <li key={r.id} className="px-4 py-2.5">
                    <p className="font-medium">
                      {formatMYR(r.amount_myr)} refunded{r.credits_reversed > 0 && ` · ${r.credits_reversed} credit${r.credits_reversed === 1 ? "" : "s"} removed`}
                    </p>
                    <p className="text-xs text-slate">
                      {r.reason} · {r.processed_at ? formatDateTime(r.processed_at) : r.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {["verified", "partially_refunded"].includes(p.status) &&
              (can(access, "refunds.manage") ? (
                <RefundButton
                  paymentId={p.id}
                  max={Number(p.amount_myr) - refunded}
                  forPackage={Boolean(p.package_purchase_id)}
                  methods={methods.map((m) => ({ id: m.id, name: m.name }))}
                />
              ) : (
                <p className="text-sm text-slate">Refunds need the “Manage refunds” permission.</p>
              ))}
            {p.status !== "submitted" && p.refunds.length === 0 && !["verified", "partially_refunded"].includes(p.status) && (
              <p className="text-sm text-slate">Nothing to do.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export async function PaymentMethodsPage({ base }: StaffPageProps) {
  const methods = await paymentMethods(true);
  return (
    <>
      <BackLink href={`${base}/payments`} label="Payments" />
      <PageHeader
        eyebrow="Payments"
        title="Payment methods"
        description="What payers see when they send a payment. Put the bank account and DuitNow details in the instructions."
      />
      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {methods.map((m) => (
          <Card key={m.id}>
            <CardHeader title={m.name} action={m.is_online ? <Badge tone="info">Online (later)</Badge> : undefined} />
            <CardBody>
              <PaymentMethodForm m={m} />
            </CardBody>
          </Card>
        ))}
      </div>
    </>
  );
}

// =============================================================================
// One student's packages and payments (staff)
// =============================================================================
export async function StudentPackagesPage({ access, base, studentId }: StaffPageProps & { studentId: string }) {
  const supabase = await createClient();
  const { data: student } = await supabase.from("students").select("id, first_name, last_name, is_junior, status").eq("id", studentId).maybeSingle();
  if (!student) {
    return (
      <>
        <BackLink href={`${base}/students`} label="Students" />
        <Card>
          <EmptyState icon={Package} title="Student not found" />
        </Card>
      </>
    );
  }
  const today = academyDayRange().ymd;
  const [fin, pkgs, methods] = await Promise.all([familyFinance([studentId]), listPackages(true), paymentMethods()]);
  const sellCoaches = ((await (await createClient()).from("coaches").select("id, display_name").eq("is_active", true).order("display_name")).data ?? []) as { id: string; display_name: string }[];
  const name = `${student.first_name} ${student.last_name}`;
  const offline = methods.filter((m) => !m.is_online);
  const canPay = can(access, "payments.manage");
  const open = fin.purchases.filter((p) => !["cancelled", "refunded"].includes(p.status));
  const closed = fin.purchases.filter((p) => ["cancelled", "refunded"].includes(p.status));
  return (
    <>
      <BackLink href={`${base}/students/${studentId}`} label={name} />
      <PageHeader eyebrow={name} title="Packages & payments" description="Sell packages, record payments, and adjust credits. Every change is kept in the history." />
      {fin.error && <Alert tone="danger" className="mb-6">Could not load: {fin.error}</Alert>}
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <div className="space-y-6">
          {open.length === 0 && (
            <Card>
              <EmptyState icon={Package} title="No packages" description="Sell one on the right, or the student can buy one in their portal." />
            </Card>
          )}
          {open.map((p) => (
            <Card key={p.id}>
              <CardBody className="space-y-4">
                <PurchaseSummary p={p} />
                {p.notes && <p className="text-xs text-slate">{p.notes}</p>}
                <div className="flex flex-wrap gap-2">
                  {can(access, "credits.adjust") && ["active", "exhausted"].includes(p.status) && <AdjustCreditsButton purchaseId={p.id} />}
                  {can(access, "packages.manage") && ["active", "exhausted", "expired"].includes(p.status) && (
                    <ExtendPackageButton purchaseId={p.id} current={p.expires_at ? formatDate(new Date(Date.parse(p.expires_at) - 1)) : null} />
                  )}
                  {can(access, "packages.manage") && p.status === "pending_payment" && p.pending === 0 && p.paid === 0 && (
                    <ReasonAction
                      trigger="Cancel sale"
                      triggerVariant="ghost"
                      title="Cancel this sale?"
                      confirmLabel="Cancel sale"
                      confirmVariant="danger"
                      action={cancelPurchaseAction}
                      hidden={{ purchase_id: p.id }}
                    />
                  )}
                </div>
                {canPay && p.due > 0 && (
                  <details className="rounded-xl border border-mist px-4 py-3">
                    <summary className="cursor-pointer text-sm font-medium">Record a payment ({formatMYR(p.due)} left)</summary>
                    <div className="mt-4">
                      <PaymentForm
                        studentId={studentId}
                        purchaseId={p.id}
                        due={p.due}
                        methods={offline}
                        done={`${base}/students/${studentId}/packages`}
                        staff
                        canVerify={can(access, "payments.verify")}
                        today={today}
                      />
                    </div>
                  </details>
                )}
                <details>
                  <summary className="cursor-pointer text-sm text-slate">Credit history</summary>
                  <div className="mt-2">
                    <LedgerList rows={p.ledger} />
                  </div>
                </details>
              </CardBody>
            </Card>
          ))}
          {fin.lessons.length > 0 && (
            <Card>
              <CardHeader title="Lessons to pay" description="Lessons without a package (pay per lesson)." />
              <ul className="divide-y divide-mist">
                {fin.lessons.map((b) => (
                  <li key={b.id} className="space-y-3 px-5 py-3.5">
                    <p className="text-sm">
                      {b.late_fee_percent ? <Badge tone="warning">Late cancellation fee ({b.late_fee_percent}%)</Badge> : null}{" "}
                      <span className="font-medium">{b.programmes?.name}</span> · {formatDateTime(b.starts_at)} ·{" "}
                      <span className="font-medium text-warning">{formatMYR(b.due)} to pay</span>
                      {b.pending > 0 && <span className="text-slate"> · {formatMYR(b.pending)} waiting</span>}
                    </p>
                    {canPay && b.late_fee_percent && b.pending === 0 && b.due === Number(b.price_myr) ? (
                      <ReasonAction
                        trigger="Waive fee"
                        triggerVariant="ghost"
                        title="Waive this late cancellation fee?"
                        description="Nothing will be due for this lesson. The student (and guardian) are told."
                        required
                        placeholder="e.g. Family emergency"
                        confirmLabel="Waive fee"
                        action={waiveLateFeeAction}
                        hidden={{ booking_id: b.id }}
                      />
                    ) : null}
                    {canPay && b.due > 0 && (
                      <details className="rounded-xl border border-mist px-4 py-3">
                        <summary className="cursor-pointer text-sm font-medium">Record a payment</summary>
                        <div className="mt-4">
                          <PaymentForm studentId={studentId} bookingId={b.id} due={b.due} methods={offline} done={`${base}/students/${studentId}/packages`} staff canVerify={can(access, "payments.verify")} today={today} />
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Payments" />
            {fin.payments.length === 0 ? (
              <EmptyState icon={Wallet} title="No payments yet" />
            ) : (
              <PaymentList rows={fin.payments} href={can(access, "payments.view") ? (id) => `${base}/payments/${id}` : undefined} />
            )}
          </Card>
          {closed.length > 0 && (
            <Card>
              <CardHeader title="Cancelled and refunded" />
              <CardBody className="space-y-4">
                {closed.map((p) => (
                  <PurchaseSummary key={p.id} p={p} />
                ))}
              </CardBody>
            </Card>
          )}
        </div>
        {can(access, "packages.manage") && (
          <Card className="self-start">
            <CardHeader title="Sell a package" description={student.status === "active" ? undefined : "Only active students can buy packages."} />
            <CardBody>
              <SellPackageForm studentId={studentId} packages={forStudent(pkgs.rows, student.is_junior, today)} coaches={sellCoaches} />
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}

/** A small table of a student's credits for the student profile page. */
export async function StudentPackagesCard({ base, studentId }: { base: string; studentId: string }) {
  const fin = await familyFinance([studentId]);
  const active = fin.purchases.filter((p) => ["active", "pending_payment"].includes(p.status));
  const due = fin.purchases.reduce((s, p) => s + (["cancelled", "refunded"].includes(p.status) ? 0 : Math.max(0, p.due)), 0) +
    fin.lessons.reduce((s, b) => s + Math.max(0, b.due), 0);
  return (
    <Card>
      <CardHeader
        title="Packages & payments"
        description={due > 0 ? `${formatMYR(due)} outstanding` : "Nothing outstanding"}
        action={
          <ButtonLink href={`${base}/students/${studentId}/packages`} size="sm" variant="secondary">
            Open
          </ButtonLink>
        }
      />
      {active.length > 0 && (
        <ul className="divide-y divide-mist border-t border-mist">
          {active.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0 truncate font-medium text-ink">{p.package_name}</span>
              <span className="shrink-0 text-right tabular-nums text-slate">
                {p.status === "pending_payment" ? "Unpaid" : `${p.credits_left}/${p.credits_total} left · ${p.credits_used} taken`}
                {p.expires_at && <span className="block text-xs text-slate">until {formatDate(new Date(Date.parse(p.expires_at) - 1))}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
