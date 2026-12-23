import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { getSiteOrNull } from "@/features/site/data";
import { waLink } from "@/features/site/format";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "Privacy notice" };

/**
 * PDPA 2010 notice. TEMPLATE — the academy must review it with its own
 * details (company name, registration number, data protection contact) before launch.
 */
export default async function PrivacyPage() {
  const settings = (await getSiteOrNull())?.settings;
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/">
        <Logo />
      </Link>
      <article className="mt-10 space-y-5 text-[0.95rem] leading-relaxed text-ink/90 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink">
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Privacy notice</h1>
        <p className="text-sm text-slate">Version 2026-12 · Personal Data Protection Act 2010 (Malaysia)</p>
        <h2>What we collect</h2>
        <p>
          Your name, email, phone number, date of birth (for juniors), golf experience, goals, lesson bookings, attendance,
          coaching notes, assessments, practice records, swing videos you or your coach upload, package and payment records.
        </p>
        <h2>Why we use it</h2>
        <p>
          To run your coaching: scheduling lessons, tracking your progress on the {BRAND.journey}, managing packages and payments,
          sending reminders, and meeting our legal and accounting duties.
        </p>
        <h2>Who can see it</h2>
        <p>
          Only you, your coach(es), and academy staff whose role needs it. Parents and guardians see the records of the juniors
          linked to them. We do not sell personal data. Payment providers receive only what is needed to process a payment.
        </p>
        <h2>Junior golfers</h2>
        <p>
          Golfers under 18 are registered by a parent or guardian, who gives consent on their behalf, including separate consent
          for swing video recording.
        </p>
        <h2>Security and retention</h2>
        <p>
          Data is stored in access-controlled databases and private file storage, transmitted over encrypted connections, and
          kept while you are an active student and for a limited period afterwards, then deleted or anonymised.
        </p>
        <h2>Your choices</h2>
        <p>
          You may access and correct your data in your account, withdraw optional consents, or ask for a copy or deletion by
          contacting the academy. Withdrawing consent to processing may mean we can no longer provide coaching services.
        </p>
        <h2>Contact</h2>
        <p>
          For any question about your personal data, or to ask for a copy, a correction or deletion, contact {await academyName()}
          {settings?.email && (
            <>
              {" "}by email at <a href={`mailto:${settings.email}`} className="underline underline-offset-4">{settings.email}</a>
            </>
          )}
          {settings?.whatsapp && (
            <>
              {settings.email ? " or" : ""} on <a href={waLink(settings.whatsapp)} className="underline underline-offset-4">WhatsApp</a>
            </>
          )}
          {!settings?.email && !settings?.whatsapp && " through your coach or at the academy"}.
        </p>
      </article>
    </main>
  );
}
