import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CreateClientForm } from "@/components/clients/create-client-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireCoach } from "@/lib/auth/session";

export const metadata: Metadata = { title: "New client" };

export default async function NewClientPage() {
  await requireCoach();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/coach/clients" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Clients</Link>
      <Card>
        <CardHeader>
          <CardTitle>New client</CardTitle>
          <CardDescription>Create an account for a student you already coach.</CardDescription>
        </CardHeader>
        <CardContent><CreateClientForm /></CardContent>
      </Card>
    </div>
  );
}
