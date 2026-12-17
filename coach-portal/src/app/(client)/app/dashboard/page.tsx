import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActiveClient } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Home" };

export default async function ClientDashboard() {
  const me = await requireActiveClient();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hi {me.fullName.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">Welcome to your coaching portal.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>You are approved</CardTitle>
          <CardDescription>Your account is active. Bookings, lesson reports, swing videos, drills and packages will appear here as your coach switches each part of the portal on.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">Signed in as {me.email}</CardContent>
      </Card>
    </div>
  );
}
