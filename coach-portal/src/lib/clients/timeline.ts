// Merges a client's bookings, lessons, payments and packages into one newest-first history.

export interface TimelineInput {
  bookings: { id: string; starts_at: string; status: string; lesson_type: string | null; location: string | null }[];
  lessons: { id: string; lesson_at: string; published_at: string | null }[];
  payments: { id: string; created_at: string; amount_sen: number; paid_sen: number; status: string; method: string }[];
  packages: { id: string; purchased_at: string; name: string; total_credits: number }[];
}

export type TimelineKind = "booking" | "lesson" | "payment" | "package";
export interface TimelineEvent {
  key: string;
  kind: TimelineKind;
  at: string;
  title: string;
  detail: string;
  status?: string;
  href?: string;
}

const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function buildTimeline(input: TimelineInput, formatMoney: (sen: number) => string): TimelineEvent[] {
  const events: TimelineEvent[] = [
    ...input.bookings.map((b): TimelineEvent => ({
      key: `booking:${b.id}`, kind: "booking", at: b.starts_at,
      title: b.lesson_type ?? "Lesson", detail: b.location ?? "", status: b.status,
    })),
    ...input.lessons.map((l): TimelineEvent => ({
      key: `lesson:${l.id}`, kind: "lesson", at: l.lesson_at,
      title: "Lesson report", detail: l.published_at ? "Published to the client" : "Draft: not visible to the client",
      status: l.published_at ? "published" : "draft",
    })),
    ...input.payments.map((p): TimelineEvent => ({
      key: `payment:${p.id}`, kind: "payment", at: p.created_at,
      title: `Payment ${formatMoney(p.amount_sen)}`,
      detail: `${label(p.method)} · received ${formatMoney(p.paid_sen)}`, status: p.status,
    })),
    ...input.packages.map((k): TimelineEvent => ({
      key: `package:${k.id}`, kind: "package", at: k.purchased_at,
      title: k.name, detail: `${k.total_credits} lesson credits`,
    })),
  ];
  // Newest first; ties broken by key so the order is stable between renders.
  return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.key.localeCompare(b.key)));
}
