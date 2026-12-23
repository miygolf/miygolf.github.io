import type { Metadata } from "next";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { academyName } from "@/lib/academy";
import { bookingPath } from "@/lib/auth/signup-next";
import { JuniorForm } from "./junior-form";

export const metadata: Metadata = { title: "Register a junior" };

export default async function RegisterJuniorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = bookingPath((await searchParams).next);
  return (
    <>
      <PageHeader eyebrow="My family" title="Register a junior golfer" description="Juniors don't need their own login — you book and follow their journey from your account." />
      <Card className="max-w-2xl">
        <CardBody className="py-6">
          <JuniorForm academy={await academyName()} next={next} />
        </CardBody>
      </Card>
    </>
  );
}
