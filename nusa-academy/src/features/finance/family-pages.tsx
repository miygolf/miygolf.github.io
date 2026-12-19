import Link from "next/link";
import { Package, ShoppingBag, Wallet } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { academyDayRange, formatDateTime, formatMYR } from "@/lib/utils";
import { buyPackageAction, cancelPurchaseAction } from "./actions";
import { LedgerList, PaymentList, PurchaseSummary } from "./components";
import { PaymentForm } from "./forms";
import { familyFinance, forStudent, listPackages, paymentMethods } from "./queries";
import { currentTermsRef, termsValues } from "@/features/terms/queries";
import { TermsTick } from "@/features/terms/tick";

type Portal = "student" | "parent";
type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Kid = { id: string; first_name: string; last_name: string; is_junior: boolean; status: string; canBuy: boolean };

/** The student (own record) or the guardian's linked students. */
async function family(portal: Portal, access: Access): Promise<Kid[]> {
  const supabase = await createClient();
  if (portal === "student") {
    if (!access.student_id) return [];
    const { data } = await supabase.from("students").select("id, first_name, last_name, is_junior, status").eq("id", access.student_id);
    return (data ?? []).map((s) => ({ ...s, canBuy: s.status === "active" }));
  }
  const { data } = await supabase
    .from("parent_students")
    .select("can_book, students(id, first_name, last_name, is_junior, status)")
    .eq("parent_id", access.parent_id ?? "");
  type S = { id: string; first_name: string; last_name: string; is_junior: boolean; status: string };
  return ((data ?? []) as unknown as { can_book: boolean; students: S | null }[])
    .filter((l) => l.students)
    .map((l) => ({ ...l.students!, canBuy: l.can_book && l.students!.status === "active" }));
}

export async function MyPackagesPage({ access, portal, sp }: { access: Access; portal: Portal; sp: SP }) {
  const kids = await family(portal, access);
  const fin = await familyFinance(kids.map((k) => k.id));
  const multi = portal === "parent";
  const nameOf = (id: string) => {
    const k = kids.find((x) => x.id === id);
    return k ? `${k.first_name} ${k.last_name}` : undefined;
  };
  const open = fin.purchases.filter((p) => !["cancelled"].includes(p.status));
  const unpaid = open.filter((p) => p.status === "pending_payment");
  const running = open.filter((p) => p.status !== "pending_payment");
  const canBuy = kids.some((k) => k.canBuy);
  const buy = canBuy ? (
    <ButtonLink href={`/${portal}/packages/buy`}>
      <ShoppingBag className="h-4 w-4" /> Buy a package
    </ButtonLink>
  ) : undefined;

  return (
    <>
      <PageHeader
        eyebrow={multi ? "Family" : "My packages"}
        title="Packages & payments"
        description="Lesson credits, what is left to pay, and your receipts."
        actions={buy}
      />
      {one(sp, "paid") && (
        <Alert tone="success" title="Payment sent" className="mb-6">
          The academy checks it (usually within a working day). You will get a receipt here once it is verified.
        </Alert>
      )}
      {one(sp, "started") && <Alert tone="success" title="Package ready" className="mb-6">Your lesson credits are ready to use.</Alert>}
      {fin.error && <Alert tone="danger" className="mb-6">Could not load: {fin.error}</Alert>}
      {kids.length === 0 && (
        <Alert tone="info" className="mb-6">
          {multi ? "No junior is linked to your account yet." : "Your student profile is not set up yet. Please contact the academy."}
        </Alert>
      )}

      {(unpaid.length > 0 || fin.lessons.length > 0) && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">To pay</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {unpaid.map((p) => (
              <Card key={p.id}>
                <CardBody className="space-y-4">
                  <PurchaseSummary p={p} showStudent={multi ? nameOf(p.student_id) : undefined} />
                  <div className="flex flex-wrap gap-2">
                    {p.due > 0 && (
                      <ButtonLink href={`/${portal}/packages/pay?purchase=${p.id}`} size="sm">
                        Pay {formatMYR(p.due)}
                      </ButtonLink>
                    )}
                    {p.pending === 0 && p.paid === 0 && (
                      <ConfirmAction
                        trigger="Cancel"
                        triggerVariant="ghost"
                        title="Cancel this purchase?"
                        description="Nothing has been paid yet, so nothing is charged."
                        confirmLabel="Cancel purchase"
                        confirmVariant="danger"
                        action={cancelPurchaseAction}
                        hidden={{ purchase_id: p.id }}
                      />
                    )}
                  </div>
                </CardBody>
              </Card>
            ))}
            {fin.lessons.map((b) => (
              <Card key={b.id}>
                <CardBody className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {b.late_fee_percent ? `Late cancellation fee (${b.late_fee_percent}%) · ${b.programmes?.name}` : Number(b.coach_top_up_myr) > 0 ? `Coach price difference · ${b.programmes?.name}` : `${b.programmes?.name} (pay per lesson)`}
                      </p>
                      <p className="text-sm text-slate">
                        {multi && nameOf(b.student_id) && <>{nameOf(b.student_id)} · </>}
                        {formatDateTime(b.starts_at)} · {b.coaches?.display_name}
                      </p>
                    </div>
                    <Badge tone="warning">{formatMYR(b.due)} to pay</Badge>
                  </div>
                  {b.pending > 0 && <p className="text-sm text-slate">{formatMYR(b.pending)} waiting for verification</p>}
                  {b.due > 0 && (
                    <ButtonLink href={`/${portal}/packages/pay?booking=${b.id}`} size="sm">
                      Pay {formatMYR(b.due)}
                    </ButtonLink>
                  )}
                </CardBody>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">Packages</h2>
        {running.length === 0 ? (
          <Card>
            <EmptyState icon={Package} title="No packages yet" description="A package gives you lesson credits at a better price than single lessons." action={buy} />
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {running.map((p) => (
              <Card key={p.id}>
                <CardBody className="space-y-4">
                  <PurchaseSummary p={p} showStudent={multi ? nameOf(p.student_id) : undefined} />
                  {p.due > 0 && p.status !== "refunded" && (
                    <ButtonLink href={`/${portal}/packages/pay?purchase=${p.id}`} size="sm" variant="secondary">
                      Pay {formatMYR(p.due)}
                    </ButtonLink>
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
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">Payments & receipts</h2>
        <Card>
          {fin.payments.length === 0 ? <EmptyState icon={Wallet} title="No payments yet" /> : <PaymentList rows={fin.payments} showStudent={multi} />}
        </Card>
      </section>
    </>
  );
}

export async function BuyPackagePage({ access, portal, sp }: { access: Access; portal: Portal; sp: SP }) {
  const kids = (await family(portal, access)).filter((k) => k.canBuy);
  const chosen = kids.find((k) => k.id === one(sp, "student")) ?? (kids.length === 1 ? kids[0] : undefined);
  const back = { href: `/${portal}/packages`, label: "Packages" };
  if (kids.length === 0) {
    return (
      <>
        <BackLink {...back} />
        <Card>
          <EmptyState icon={Package} title="Nobody to buy for" description={portal === "parent" ? "Link a junior first (or ask the academy to allow you to book for them)." : "Your profile is not active."} />
        </Card>
      </>
    );
  }
  if (!chosen) {
    return (
      <>
        <BackLink {...back} />
        <PageHeader eyebrow="Buy a package" title="Who is it for?" />
        <Card>
          <ul className="divide-y divide-mist">
            {kids.map((k) => (
              <li key={k.id}>
                <Link href={`/${portal}/packages/buy?student=${k.id}`} className="block px-5 py-4 font-medium hover:bg-paper/60">
                  {k.first_name} {k.last_name}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </>
    );
  }
  const today = academyDayRange().ymd;
  const [{ rows }, terms, values] = await Promise.all([listPackages(true), currentTermsRef(), termsValues()]);
  const list = forStudent(rows, chosen.is_junior, today);
  // Every coach who teaches, with their own lesson prices and the packages that suit them
  // (packages ticked for that coach, plus packages open to any coach).
  const supabase = await createClient();
  const [coachRows, priceRows, progRows] = await Promise.all([
    supabase.from("coaches").select("id, display_name, title, coach_locations(location_id)").eq("is_active", true).order("display_name"),
    supabase.from("coach_prices").select("coach_id, programme_id, price_myr"),
    supabase.from("programmes").select("id, name, audience, base_price_myr").eq("is_active", true).eq("max_participants", 1).order("sort_order").order("name"),
  ]);
  const { data: perCoach } = await supabase.rpc("package_prices");
  const coachPrice = new Map(((perCoach ?? []) as { package_id: string; coach_id: string; price_myr: number }[]).map((r) => [`${r.package_id}:${r.coach_id}`, Number(r.price_myr)]));
  const privateProgs = ((progRows.data ?? []) as { id: string; name: string; audience: string; base_price_myr: number | null }[]).filter(
    (g) => g.base_price_myr !== null && (g.audience === "all" || (g.audience === "junior") === chosen.is_junior),
  );
  const prices = (priceRows.data ?? []) as { coach_id: string; programme_id: string; price_myr: number }[];
  const coaches = ((coachRows.data ?? []) as unknown as { id: string; display_name: string; title: string | null; coach_locations: unknown[] }[]).filter(
    (c) => c.coach_locations.length > 0,
  );
  const groups = coaches
    .map((c) => ({
      key: c.id,
      title: `Coach ${c.display_name}`,
      subtitle: c.title ?? undefined,
      lessons: privateProgs.map((g) => ({ name: g.name, price: prices.find((x) => x.coach_id === c.id && x.programme_id === g.id)?.price_myr ?? g.base_price_myr! })),
      items: list.filter((p) => p.package_coaches.length === 0 || p.package_coaches.some((x) => x.coach_id === c.id)),
    }))
    .filter((g) => g.items.length > 0);
  // Packages open to any coach (and priced the same for all) also appear once here, on top.
  const openToAny = list.filter((p) => p.package_coaches.length === 0 && !p.price_per_coach);
  if (openToAny.length > 0) groups.unshift({ key: "any", title: "Any coach", subtitle: "Use with any coach", lessons: [], items: openToAny });
  else if (groups.length === 0 && list.length > 0) groups.push({ key: "any", title: "Any coach", subtitle: undefined, lessons: [], items: list });
  return (
    <>
      <BackLink {...back} />
      <PageHeader
        eyebrow={portal === "parent" ? `For ${chosen.first_name}` : "Buy a package"}
        title="Choose a package"
        description="Credits are added once the academy has verified your payment. Each lesson you attend uses one credit. For private lessons you can book any coach; if that coach charges more than the coach you bought for, you pay the difference for that lesson."
      />
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={Package} title="No packages on sale right now" description="Please ask the academy." />
        </Card>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="text-sm font-semibold tracking-wide text-slate uppercase">{g.title}</h2>
              {(g.subtitle || g.lessons.length > 0) && (
                <p className="mb-3 mt-1 text-sm text-slate">
                  {g.subtitle}
                  {g.subtitle && g.lessons.length > 0 && " · "}
                  {g.lessons.length > 0 && <>Single lesson: {g.lessons.map((l) => `${l.name} ${formatMYR(l.price)}`).join(" · ")}</>}
                </p>
              )}
              <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {g.items.map((raw) => {
                  const p = { ...raw, price_myr: raw.price_per_coach ? coachPrice.get(`${raw.id}:${g.key}`) ?? raw.price_myr : raw.price_myr };
                  return (
                  <Card key={`${g.key}-${p.id}`} className="flex flex-col">
                    <CardHeader title={p.name} description={p.description ?? undefined} />
                    <CardBody className="mt-auto space-y-4">
                      <div>
                        <p className="text-2xl font-semibold tabular-nums">{formatMYR(p.price_myr)}</p>
                        <p className="text-sm text-slate">
                          {p.credits} lesson{p.credits === 1 ? "" : "s"} · {formatMYR(Number(p.price_myr) / p.credits)} each · valid {p.validity_days} days
                          {p.price_per_coach && Number(p.discount_percent) > 0 && <> · {Number(p.discount_percent)}% package discount</>}
                        </p>
                        {p.package_programmes.length > 0 && (
                          <p className="mt-1 text-xs text-slate">For: {p.package_programmes.map((x) => x.programmes?.name).join(", ")}</p>
                        )}
                        {p.package_locations.length > 0 && (
                          <p className="text-xs text-slate">At: {p.package_locations.map((x) => x.locations?.name).join(", ")}</p>
                        )}
                        {p.package_coaches.length > 0 && (
                          <p className="text-xs text-slate">With coach: {(g.key !== "any" && p.price_per_coach ? p.package_coaches.filter((x) => x.coach_id === g.key) : p.package_coaches).map((x) => x.coaches?.display_name).join(", ")}</p>
                        )}
                      </div>
                      <ConfirmAction
                        trigger={`Buy ${p.name}`}
                        triggerVariant="primary"
                        triggerSize="md"
                        title={`Buy ${p.name}?`}
                        description={
                          <div className="space-y-4">
                            <p>
                              {Number(p.price_myr) === 0
                                ? "It is free and starts straight away."
                                : `${formatMYR(p.price_myr)} for ${p.credits} lesson${p.credits === 1 ? "" : "s"}. Next you send the payment (bank transfer / DuitNow with the receipt, or pay at the counter).`}
                            </p>
                            {terms && <TermsTick terms={terms} feePercent={values.late_fee_percent} />}
                          </div>
                        }
                        confirmLabel="Continue"
                        action={buyPackageAction}
                        hidden={{ student_id: chosen.id, package_id: p.id, portal, ...(g.key !== "any" && (p.price_per_coach || p.package_coaches.length > 0) ? { coach_id: g.key } : {}) }}
                      />
                    </CardBody>
                  </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export async function PayPage({ access, portal, sp }: { access: Access; portal: Portal; sp: SP }) {
  const back = { href: `/${portal}/packages`, label: "Packages" };
  const kids = await family(portal, access);
  const fin = await familyFinance(kids.map((k) => k.id));
  const purchaseId = GUID.test(one(sp, "purchase") ?? "") ? one(sp, "purchase") : undefined;
  const bookingId = GUID.test(one(sp, "booking") ?? "") ? one(sp, "booking") : undefined;
  const purchase = purchaseId ? fin.purchases.find((p) => p.id === purchaseId) : undefined;
  const lesson = bookingId ? fin.lessons.find((b) => b.id === bookingId) : undefined;
  const target = purchase ?? lesson;
  if (!target) {
    return (
      <>
        <BackLink {...back} />
        <Card>
          <EmptyState icon={Wallet} title="Nothing to pay here" description="It may already be paid. Check your packages page." />
        </Card>
      </>
    );
  }
  const studentId = purchase ? purchase.student_id : lesson!.student_id;
  const due = target.due;
  const methods = (await paymentMethods()).filter((m) => !m.is_online);
  return (
    <>
      <BackLink {...back} />
      <PageHeader
        eyebrow="Payment"
        title={purchase ? purchase.package_name : `${lesson!.programmes?.name} · ${formatDateTime(lesson!.starts_at)}`}
        description={`Total ${formatMYR(purchase ? purchase.price_myr : lesson!.price_myr)} · left to pay ${formatMYR(due)}`}
      />
      {lesson && one(sp, "hold") && due > 0 && (
        <Alert tone="warning" title="Your time is held" className="mb-6">
          You have no lesson credits left, so please pay now to keep this lesson. Upload your receipt here. If nothing is paid or sent in time, the time is released for other students.
        </Alert>
      )}
      {due <= 0 ? (
        <Alert tone="success" title="Nothing left to pay">
          {target.pending > 0 ? "Your payment is waiting for verification." : "This is fully paid."}
        </Alert>
      ) : (
        <Card className="max-w-2xl">
          <CardBody className="py-6">
            <PaymentForm
              studentId={studentId}
              purchaseId={purchase?.id}
              bookingId={lesson?.id}
              due={due}
              methods={methods}
              done={`/${portal}/packages?paid=1`}
              today={academyDayRange().ymd}
            />
          </CardBody>
        </Card>
      )}
    </>
  );
}
