import { Clock } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { academyName } from "@/lib/academy";
import { requireAccess } from "@/lib/auth/access";

export default async function PendingPage() {
  const access = await requireAccess();
  const suspended = access.status === "suspended" || access.status === "archived";
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="max-w-sm">
        <Logo className="justify-center" />
        <Clock className="mx-auto mt-10 h-8 w-8 text-slate" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold tracking-tight">{suspended ? "Your account is paused" : "Almost ready"}</h1>
        <p className="mt-2 text-sm text-slate">
          {suspended
            ? `Please contact ${await academyName()} to reactivate your account.`
            : "Your account exists, but the academy has not assigned your role yet. You will get access as soon as they do."}
        </p>
        <form action="/auth/signout" method="post" className="mt-6">
          <button className="text-sm text-slate underline underline-offset-4 hover:text-ink">Sign out</button>
        </form>
      </div>
    </div>
  );
}
