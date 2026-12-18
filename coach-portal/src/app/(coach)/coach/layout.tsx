import { CoachShell } from "@/components/shell/coach-shell";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { requireCoach } from "@/lib/auth/session";
import { COACH_NAV, readyItems } from "@/lib/nav";
import { createClient } from "@/lib/supabase/server";
import { initials } from "@/lib/utils";

// Every coach page is authorised here, on the server, before anything renders.
export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const me = await requireCoach();
  const unread = await createClient().then((c) => c.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).is("read_at", null));
  const footer = (
    <div className="space-y-2 border-t border-white/10 pt-4">
      <div className="flex items-center gap-3 px-2">
        <span aria-hidden className="flex size-9 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground">{initials(me.fullName)}</span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-medium text-white">{me.fullName}</p>
          <p className="text-xs text-white/60">Coach</p>
        </div>
      </div>
      <SignOutButton variant="ghost" className="w-full justify-start text-white/75 hover:bg-white/10 hover:text-white" />
    </div>
  );
  return <CoachShell items={readyItems(COACH_NAV)} footer={footer} badges={{ "/coach/notifications": unread.count ?? 0 }}>{children}</CoachShell>;
}
