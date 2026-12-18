import { Badge } from "@/components/ui/badge";

const VARIANT = {
  active: "success", confirmed: "success", completed: "success", paid: "success", published: "success",
  pending: "warning", partially_paid: "warning", draft: "neutral", assigned: "neutral", expired: "neutral",
  rejected: "danger", suspended: "danger", cancelled: "neutral", no_show: "danger", refunded: "neutral",
} as const;

export function StatusBadge({ status }: { status: string }) {
  const variant = (VARIANT as Record<string, "success" | "warning" | "danger" | "neutral">)[status] ?? "default";
  return <Badge variant={variant}>{status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}</Badge>;
}
