"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Unread notification count. Reads only the signed-in person's own rows (RLS);
 * nothing is stored on the device. Refreshes on navigation and every minute
 * while the tab is visible.
 */
export function NotificationBell({ userId, dark = true }: { userId: string; dark?: boolean }) {
  const [count, setCount] = useState(0);
  const pathname = usePathname();

  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const { count: n, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", userId)
        .is("read_at", null);
      if (!stopped && !error) setCount(n ?? 0);
    };
    load();
    const timer = window.setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [userId, pathname]);

  const label = count > 0 ? `Notifications: ${count} unread` : "Notifications";
  return (
    <Link
      href="/notifications"
      aria-label={label}
      title={label}
      data-testid="bell"
      className={cn(
        "relative grid h-9 w-9 place-items-center rounded-lg",
        dark ? "text-silver hover:bg-steel hover:text-white" : "text-slate hover:bg-paper hover:text-ink",
      )}
    >
      <Bell className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" />
      {count > 0 && (
        <span
          data-testid="bell-count"
          className="absolute -right-0.5 -top-0.5 grid h-[1.1rem] min-w-[1.1rem] place-items-center rounded-full bg-danger px-1 text-[0.65rem] font-semibold leading-none text-white"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
