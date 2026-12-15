import { ExternalLink, Video } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import type { Access } from "@/lib/auth/types";
import { videoAppLinks } from "@/lib/video-app";

/** Student / parent: one button per coach's video app profile (shown when there is more than one). */
export async function VideoAppsPage({ access, portal }: { access: Access; portal: "student" | "parent" }) {
  const links = await videoAppLinks(access, portal);
  return (
    <>
      <PageHeader
        eyebrow="Swing videos"
        title="Video apps"
        description={portal === "parent" ? "Your children's coaches share swing videos here." : "Your coaches share swing videos here."}
      />
      {links.length === 0 ? (
        <EmptyState icon={Video} title="No video app yet" description="Your coach has not added a video app link." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2" data-testid="video-app-list">
          {links.map((l) => (
            <li key={l.url}>
              <Card className="h-full">
                <CardBody className="flex h-full flex-col gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{l.coaches.length > 0 ? l.coaches.join(", ") : "The academy"}</p>
                    <p className="text-sm text-slate">{l.name}</p>
                  </div>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass("primary", "md", "mt-auto self-start")}
                  >
                    Open {l.name}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
