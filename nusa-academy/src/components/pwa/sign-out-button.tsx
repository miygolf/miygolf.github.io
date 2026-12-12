"use client";
import { useRef, type ReactNode } from "react";
import { forgetThisDevice } from "./sw-register";

/**
 * Sign out. On a shared phone, first turns this device's notifications off,
 * so the next person never sees the previous person's news.
 */
export function SignOutButton({ className, children, label = "Sign out" }: { className?: string; children: ReactNode; label?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  return (
    <form
      ref={form}
      action="/auth/signout"
      method="post"
      onSubmit={(e) => {
        if (busy.current) return;
        e.preventDefault();
        busy.current = true;
        const done = () => form.current?.submit();
        Promise.race([forgetThisDevice(), new Promise((r) => setTimeout(r, 2500))]).finally(done);
      }}
    >
      <button className={className} aria-label={label} title={label}>
        {children}
      </button>
    </form>
  );
}
