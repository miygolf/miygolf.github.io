import type { Metadata } from "next";
import { Drafts } from "@/components/form/drafts";
export const metadata: Metadata = { title: "Drafts" };
export const dynamic = "force-static"; // the same page for everyone, so the phone may keep it for use without a connection
export default function Page() { return <Drafts />; }
