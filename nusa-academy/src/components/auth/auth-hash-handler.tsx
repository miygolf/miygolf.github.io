"use client";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

const SET_PASSWORD_TYPES = new Set(["recovery", "invite"]);

function safePath(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : null;
}

/**
 * Links made by Supabase itself (dashboard "Send password recovery", staff invites with
 * the default email template) use the implicit flow: the session arrives in the URL
 * fragment, which the server never sees. Turn it into a cookie session, then continue.
 * `fallback` is where to go when the URL carries no session at all.
 */
export function AuthHashHandler({ next, fallback }: { next?: string; fallback?: string }) {
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error")) {
      window.location.replace("/login?error=link");
      return;
    }
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    if (!access_token || !refresh_token) {
      if (fallback) window.location.replace(fallback);
      return;
    }
    const type = hash.get("type") ?? "";
    const target = safePath(next ?? null) ?? (SET_PASSWORD_TYPES.has(type) ? "/reset-password" : "/");
    createClient()
      .auth.setSession({ access_token, refresh_token })
      .then(({ error }) => window.location.replace(error ? "/login?error=link" : target));
  }, [next, fallback]);
  return null;
}
