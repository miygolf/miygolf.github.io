import { redirect } from "next/navigation";
import { homePathFor } from "@/lib/auth/routing";
import { getSessionProfile } from "@/lib/auth/session";

/** The front door: send each person where they belong. */
export default async function Home() {
  redirect(homePathFor(await getSessionProfile()));
}
