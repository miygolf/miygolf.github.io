import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { SITE_URL } from "@/lib/env";

/**
 * Email (SMTP) and WhatsApp (Meta WhatsApp Cloud API) senders. Server-only:
 * the credentials come from server environment variables and never reach the
 * browser. A channel without its settings is "not set up" and its messages are
 * marked skipped instead of failing again and again.
 */

export type Message = {
  title: string;
  body: string | null;
  link: string | null;
  recipientName: string | null;
  academy: string;
};

export class NotSetUp extends Error {}

const env = (k: string) => (process.env[k] ?? "").trim();

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------
export function emailConfigured() {
  return Boolean(env("SMTP_HOST") && env("SMTP_USER") && env("SMTP_PASS"));
}

function emailFrom(academy: string) {
  const from = env("EMAIL_FROM") || env("SMTP_USER");
  return from.includes("<") ? from : `"${academy.replace(/"/g, "")}" <${from}>`;
}

let transport: Transporter | null = null;
function smtp() {
  if (!emailConfigured()) throw new NotSetUp("Email is not set up on the server (SMTP settings missing)");
  if (!transport) {
    const port = Number(env("SMTP_PORT") || 465);
    transport = nodemailer.createTransport({
      host: env("SMTP_HOST"),
      port,
      secure: port === 465,
      requireTLS: port !== 465 && env("SMTP_INSECURE") !== "true",
      auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS") },
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transport;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function appUrl(link: string | null) {
  return `${SITE_URL}${link && link.startsWith("/") ? link : "/notifications"}`;
}

/** The address emails are sent from (the organiser of calendar invitations). */
export function senderAddress() {
  const from = env("EMAIL_FROM") || env("SMTP_USER");
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
}

/**
 * The mailbox an address reaches. Gmail ignores dots and anything after "+",
 * so ali+coach@gmail.com and a.li@gmail.com both reach ali@gmail.com.
 */
export function mailbox(address: string) {
  const [local = "", domain = ""] = address.trim().toLowerCase().split("@");
  if (domain === "gmail.com" || domain === "googlemail.com") return `${local.split("+")[0]!.replace(/\./g, "")}@gmail.com`;
  return `${local}@${domain}`;
}

/**
 * A calendar invitation (REQUEST) or cancellation (CANCEL). The iCalendar part
 * goes in as a text/calendar alternative, which Gmail, Outlook and Apple Mail
 * turn into a calendar event (added, moved or removed).
 */
export async function sendCalendarEmail(
  to: string,
  m: Message & { subject: string; ics: string; method: "REQUEST" | "CANCEL" },
) {
  const { text, html } = renderEmail(m);
  await smtp().sendMail({
    from: emailFrom(m.academy),
    to,
    subject: m.subject,
    text,
    html,
    icalEvent: { method: m.method, content: m.ics, filename: m.method === "CANCEL" ? "cancel.ics" : "invite.ics" },
  });
}

export function renderEmail(m: Message) {
  const url = appUrl(m.link);
  const hello = m.recipientName ? `Hi ${m.recipientName.split(" ")[0]},` : "Hi,";
  const text = [hello, "", m.title, m.body ?? "", "", `Open: ${url}`, "", "—", m.academy,
    `You can turn email updates off in My account: ${SITE_URL}/account`].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#0b0d12">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0b0d12;color:#e6e8ec;padding:18px 24px;font-size:14px;letter-spacing:.2em;text-transform:uppercase">${esc(m.academy)}</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px;font-size:15px">${esc(hello)}</p>
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${esc(m.title)}</h1>
${m.body ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#3b4150">${esc(m.body).replace(/\n/g, "<br>")}</p>` : ""}
<a href="${esc(url)}" style="display:inline-block;background:#0b0d12;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-size:14px">Open in the app</a>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e6e8ec;font-size:12px;color:#6b7280">
You get this because you have an account with ${esc(m.academy)}. <a href="${esc(SITE_URL)}/account" style="color:#6b7280">Turn email updates off</a>.
</td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

export async function sendEmail(to: string, m: Message) {
  const { text, html } = renderEmail(m);
  await smtp().sendMail({
    from: emailFrom(m.academy),
    to,
    subject: m.title.slice(0, 160),
    text,
    html,
  });
}

// ---------------------------------------------------------------------------
// WhatsApp (Cloud API, approved message template with 3 body variables:
// {{1}} title, {{2}} message, {{3}} link)
// ---------------------------------------------------------------------------
export function whatsappConfigured() {
  return Boolean(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_NUMBER_ID"));
}

/** "012-345 6789" → "60123456789" (default country code 60, Malaysia). */
export function whatsappNumber(phone: string) {
  let digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = (env("WHATSAPP_DEFAULT_COUNTRY") || "60") + digits.slice(1);
  digits = digits.replace(/\D/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

// Template variables may not hold new lines, tabs or more than four spaces in a row.
const param = (s: string, max: number) => {
  const clean = s.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim();
  return (clean || "-").slice(0, max);
};

export async function sendWhatsApp(phone: string, m: Message) {
  if (!whatsappConfigured()) throw new NotSetUp("WhatsApp is not set up on the server");
  const to = whatsappNumber(phone);
  if (!to) throw new NotSetUp("The phone number cannot be used for WhatsApp");
  const base = (env("WHATSAPP_API_BASE") || "https://graph.facebook.com/v21.0").replace(/\/$/, "");
  const res = await fetch(`${base}/${encodeURIComponent(env("WHATSAPP_PHONE_NUMBER_ID"))}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: env("WHATSAPP_TEMPLATE") || "nusa_update",
        language: { code: env("WHATSAPP_TEMPLATE_LANG") || "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: param(m.title, 160) },
              { type: "text", text: param(m.body ?? "", 600) },
              { type: "text", text: appUrl(m.link) },
            ],
          },
        ],
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { error?: { message?: string; code?: number } };
      if (j.error?.message) detail = `${j.error.code ?? res.status}: ${j.error.message}`;
    } catch {}
    throw new Error(`WhatsApp refused the message (${detail})`);
  }
}
