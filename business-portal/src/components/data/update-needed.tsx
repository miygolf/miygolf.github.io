import { Alert } from "@/components/ui/alert";
/** Shown while the website is newer than its database. */
export const UpdateNeeded = () => <Alert variant="warning">This page needs the newest database update. The owner runs it once in Supabase, then it works here. Everything else keeps working meanwhile.</Alert>;
