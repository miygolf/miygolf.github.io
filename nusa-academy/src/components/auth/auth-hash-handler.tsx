"use client";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Emails sent from the Supabase dashboard (e.g. "Send password recovery") use the
 * implicit flow: the session arrives in the URL fragment of the Site URL, which the
 * server never sees. Turn it into a cookie session, then go to the right page.
 */
export function AuthHashHandler() {
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error")) {
      window.location.replace("/login?error=link");
      return;
    }
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    if (!access_token || !refresh_token) return;
    const type = hash.get("type");
    createClient()
      .auth.setSession({ access_token, refresh_token })
      .then(({ error }) => {
        if (error) window.location.replace("/login?error=link");
        else window.location.replace(type === "recovery" ? "/reset-password" : "/");
      });
  }, []);
  return null;
}
