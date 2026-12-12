import type { Metadata } from "next";
import { MyBookingsPage } from "@/features/booking/pages";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Bookings" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requirePortal("parent");
  return <MyBookingsPage access={access} portal="parent" sp={await searchParams} />;
}
