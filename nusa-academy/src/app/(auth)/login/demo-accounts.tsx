"use client";
import { Loader2 } from "lucide-react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { FormMessage } from "@/components/ui/alert";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo";
import { signIn } from "../actions";

/** One tap signs in as each demo role (demo deployment only). */
export function DemoAccounts({ next }: { next: string }) {
  const [state, action] = useActionState(signIn, null);
  return (
    <section className="mt-8 rounded-2xl border border-mist bg-white p-4" aria-labelledby="demo-title" data-testid="demo-accounts">
      <h2 id="demo-title" className="text-sm font-semibold">Pick a role</h2>
      <p className="mt-1 text-sm text-slate">One tap signs you in. Everything you change resets each night.</p>
      <div className="mt-3"><FormMessage state={state} /></div>
      <ul className="mt-3 space-y-2">
        {DEMO_ACCOUNTS.map((a) => (
          <li key={a.email}>
            <form action={action}>
              <input type="hidden" name="email" value={a.email} />
              <input type="hidden" name="password" value={DEMO_PASSWORD} />
              <input type="hidden" name="next" value={next} />
              <RoleButton role={a.role} name={a.name} sees={a.sees} />
            </form>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate">
        Or sign in below, for example as <span className="font-mono text-ink">{DEMO_ACCOUNTS[0].email}</span> with the
        password <span className="font-mono text-ink">{DEMO_PASSWORD}</span>.
      </p>
    </section>
  );
}

// Its own button: the shared Button is one line high and centred (cn() does not merge classes).
function RoleButton({ role, name, sees }: { role: string; name: string; sees: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex w-full items-center gap-3 rounded-xl border border-mist bg-white px-4 py-2.5 text-left text-sm transition-colors hover:border-silver hover:bg-paper disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{role} · {name}</span>
        <span className="block text-xs text-slate">{sees}</span>
      </span>
      {pending && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-label="Signing in" />}
    </button>
  );
}
