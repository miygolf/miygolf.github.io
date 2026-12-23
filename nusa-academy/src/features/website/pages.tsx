import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsGroupForm } from "@/features/settings/forms";
import { listSettings } from "@/features/settings/queries";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { BRAND } from "@/lib/brand";
import { groupWithoutSize, isBundle } from "@/features/site/format";
import { AnswersForm } from "./answers";
import { CoachPhotoPicker, HomePhotoPicker, VisibilitySwitch } from "./controls";
import { websiteLists } from "./queries";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function List({ kind, rows, empty }: { kind: "programmes" | "packages" | "locations"; rows: { id: string; name: string; note: string; warn?: string | null; shown: boolean }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate">{empty}</p>;
  return (
    <ul className="divide-y divide-mist">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <p className="text-sm font-medium">{r.name}</p>
            <p className="text-sm text-slate">{r.note}</p>
            {r.warn && r.shown && <p className="mt-0.5 text-sm font-medium text-warning">{r.warn}</p>}
          </div>
          <VisibilitySwitch kind={kind} id={r.id} name={r.name} shown={r.shown} />
        </li>
      ))}
    </ul>
  );
}

function Section({ title, description, testId, children }: { title: string; description: string; testId: string; children: ReactNode }) {
  return (
    <Card data-testid={testId}>
      <CardHeader title={title} description={description} />
      <CardBody>{children}</CardBody>
    </Card>
  );
}

/** Staff page: what the public website shows. */
export async function WebsitePage({ access, base }: StaffPageProps) {
  if (!BRAND.publicSite) notFound();
  const [lists, { rows, error }] = await Promise.all([websiteLists(), listSettings()]);
  const settings = rows.filter((r) => r.key.startsWith("website."));
  // The two switches first, then the contact details in the order people think of them.
  const order = ["published", "show_prices", "whatsapp", "email", "instagram", "tiktok", "facebook"];
  settings.sort((a, b) => order.indexOf(a.key.slice(8)) - order.indexOf(b.key.slice(8)));
  const published = settings.find((r) => r.key === "website.published")?.value === true;
  const contact = settings.some((r) => (r.key === "website.whatsapp" || r.key === "website.email") && r.value);
  const editCoach = can(access, "coaches.view");

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Website"
        description="Choose what visitors see before they sign in. Changes show on the website straight away."
        actions={
          <a href="/" target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
            Open the website <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        }
      />
      <div className="mb-6 space-y-3 empty:hidden">
        {(lists.error || error) && <Alert tone="danger">Could not load everything: {lists.error ?? error}</Alert>}
        {!published && <Alert tone="info" title="The website is off">Visitors see only a sign-in page. Turn it on under Website and contact.</Alert>}
        {published && lists.coaches.every((c) => !c.show_on_website) && (
          <Alert tone="warning" title="No coach is on the website yet">
            Visitors cannot see coaches or free times until you switch on at least one coach below.
          </Alert>
        )}
        {published && !contact && (
          <Alert tone="info" title="Visitors have no way to ask a question">Add your WhatsApp number or email under Website and contact.</Alert>
        )}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-6">
        <Section title="Coaches" testId="web-coaches" description="Ask each coach first: their name, photo and profile go on the open internet.">
          {lists.coaches.length === 0 ? (
            <p className="text-sm text-slate">There are no active coaches yet.</p>
          ) : (
            <ul className="divide-y divide-mist">
              {lists.coaches.map((c) => {
                const missing = [!c.title && "title", !c.bio && "bio", c.specialties.length === 0 && "specialties"].filter(Boolean).join(", ");
                return (
                  <li key={c.id} className="flex items-start gap-4 py-4 first:pt-1 last:pb-1">
                    <CoachPhotoPicker coachId={c.id} name={c.display_name} src={c.photoUrl} />
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="font-medium">{c.display_name}</p>
                      {c.title && <p className="text-sm text-slate">{c.title}</p>}
                      {missing && <p className="mt-1 text-sm text-slate">Still empty: {missing}</p>}
                      {editCoach && (
                        <Link href={`${base}/coaches/${c.id}`} className="mt-1 inline-block py-1 text-sm font-medium underline underline-offset-4">
                          Edit profile
                        </Link>
                      )}
                    </div>
                    <VisibilitySwitch kind="coaches" id={c.id} name={c.display_name} shown={c.show_on_website} />
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title="Lessons" testId="web-programmes" description="Your active programmes, with prices from Programmes.">
          <List
            kind="programmes"
            empty="There are no active programmes yet."
            rows={lists.programmes.map((p) => ({
              id: p.id, name: p.name, shown: p.show_on_website,
              warn: isBundle(p)
                ? "This reads as a single lesson. If you also sell it under Packages, switch it off here."
                : groupWithoutSize({ ...p, max: p.max_participants })
                  ? "A group with room for 1 golfer. Set the real group size in Programmes."
                  : null,
              note: `${plural(p.default_duration_minutes, "minute")}, ${p.max_participants === 1 ? "1-to-1" : `up to ${p.max_participants} golfers`}`,
            }))}
          />
        </Section>

          {lists.content && (
            <Section title="Questions people ask" testId="web-answers" description="Your own answers, first in the list before booking. Leave one empty and it does not show.">
              <AnswersForm saved={lists.content.faq} />
            </Section>
          )}
        </div>
        <div className="space-y-6">
        <Section title="Website and contact" testId="web-settings" description="WhatsApp takes a normal Malaysian number. For Instagram, TikTok and Facebook, a name such as @nusagolf is enough. Empty lines are left out.">
          <SettingsGroupForm
            items={settings.map((r) => ({ key: r.key, value: r.value, description: r.description, updatedBy: r.profiles?.full_name ?? null, updatedAt: r.updated_at }))}
          />
        </Section>

          {lists.content && (
            <Section title="Home page photo" testId="web-photo" description="A wide photo of a real lesson works best. Ask the people in it first, and a parent for any child. Without a photo, a drawing of a driving range shows.">
              <HomePhotoPicker src={lists.content.photoUrl} />
            </Section>
          )}
          <Section title="Packages" testId="web-packages" description="Your packages on sale.">
            <List
              kind="packages"
              empty="There are no packages on sale yet."
              rows={lists.packages.map((k) => ({ id: k.id, name: k.name, shown: k.show_on_website, note: plural(k.credits, "lesson") }))}
            />
          </Section>
          <Section title="Locations" testId="web-locations" description="Each one gets its own page with a map link and lesson hours.">
            <List kind="locations" empty="There are no active locations yet." rows={lists.locations.map((l) => ({ id: l.id, name: l.name, shown: l.show_on_website, note: l.city, warn: l.location_operating_hours.length === 0 ? "No hours set, so nobody can book here online. Add them in Locations." : null }))} />
          </Section>
        </div>
      </div>
    </>
  );
}
