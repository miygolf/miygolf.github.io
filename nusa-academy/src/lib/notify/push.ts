import "server-only";
import { sendNotification, WebPushError } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/lib/env";
import { NotSetUp, type Message } from "./channels";

/**
 * Web Push (notifications on a phone or computer while the app is closed).
 * The VAPID private key stays on the server; the public key is what the
 * browser subscribes with. Payloads are encrypted end to end by the protocol.
 */

const env = (k: string) => (process.env[k] ?? "").trim();

export const vapidPublicKey = () => env("NEXT_PUBLIC_VAPID_PUBLIC_KEY");

export function pushConfigured() {
  return /^[A-Za-z0-9_-]{80,90}$/.test(vapidPublicKey()) && /^[A-Za-z0-9_-]{40,45}$/.test(env("VAPID_PRIVATE_KEY"));
}

// The server only ever posts to the browsers' own push services, so a forged
// subscription cannot make it call anything else (SSRF).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

export function pushEndpointAllowed(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const extra = env("PUSH_EXTRA_HOSTS").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (extra.includes(url.host.toLowerCase())) return true;
  return !url.port && PUSH_HOSTS.some((re) => re.test(url.hostname.toLowerCase()));
}

type Sub = { id: string; endpoint: string; p256dh: string; auth_key: string };

/**
 * Sends one notification to every device of the recipient. Devices the push
 * service says are gone (404/410) or that point anywhere unexpected are
 * removed. Throws NotSetUp when there is nothing to send to.
 */
export async function sendPush(
  admin: SupabaseClient,
  recipientId: string,
  msg: Message & { tag?: string },
) {
  if (!pushConfigured()) throw new NotSetUp("Phone notifications are not set up on the server (VAPID keys missing)");
  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth_key")
    .eq("profile_id", recipientId);
  if (error) throw new Error(`Could not read devices: ${error.message}`);
  const subs = (data ?? []) as Sub[];

  const payload = JSON.stringify({
    title: msg.title,
    body: msg.body ?? "",
    url: msg.link && msg.link.startsWith("/") && !msg.link.startsWith("//") ? msg.link : "/notifications",
    tag: msg.tag,
  });
  const options = {
    vapidDetails: { subject: env("VAPID_SUBJECT") || SITE_URL, publicKey: vapidPublicKey(), privateKey: env("VAPID_PRIVATE_KEY") },
    TTL: 24 * 60 * 60,
    urgency: "normal" as const,
    timeout: 15_000,
  };

  let sent = 0;
  let lastError: unknown = null;
  const gone: string[] = [];
  for (const s of subs) {
    if (!pushEndpointAllowed(s.endpoint)) {
      gone.push(s.id);
      continue;
    }
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, payload, options);
      sent++;
    } catch (e) {
      if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) gone.push(s.id);
      else lastError = e instanceof WebPushError ? new Error(`Push service answered ${e.statusCode}`) : e;
    }
  }
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  if (sent > 0) return;
  if (lastError) throw lastError;
  throw new NotSetUp("No phone with notifications turned on");
}
