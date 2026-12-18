"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { assignPackage } from "@/lib/packages/actions";
import { useAction } from "@/lib/use-action";

export function AssignForm({ clients, packages, defaultClientId }: { clients: { id: string; name: string }[]; packages: { id: string; label: string }[]; defaultClientId?: string }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  const router = useRouter();
  if (packages.length === 0) return <p className="text-sm text-muted-foreground">Add a package above before assigning one.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(() => assignPackage({ clientId: String(f.get("clientId")), packageId: String(f.get("packageId")), purchasedAt: String(f.get("purchasedAt") ?? "") }), (r) => {
          if (r.data?.id) router.push(`/coach/packages/${r.data.id}`);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="as-client" label="Client" error={fieldErrors.clientId}>
          <Select id="as-client" name="clientId" defaultValue={defaultClientId ?? ""}><option value="">Choose a client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
        <Field id="as-package" label="Package" error={fieldErrors.packageId}>
          <Select id="as-package" name="packageId" defaultValue={packages[0]?.id}>{packages.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
        </Field>
        <Field id="as-date" label="Purchase date (optional)" error={fieldErrors.purchasedAt} hint="Defaults to today. The expiry counts from this date."><Input id="as-date" name="purchasedAt" type="date" /></Field>
      </div>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Assigning grants the credits and tells the client. It does not record any payment: do that on the Payments page.</p>
      <Button type="submit" size="sm" loading={pending} disabled={!ready}>Assign package</Button>
    </form>
  );
}
