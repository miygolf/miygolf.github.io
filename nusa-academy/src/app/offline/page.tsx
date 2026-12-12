import { WifiOff } from "lucide-react";
import { Logo } from "@/components/brand/logo";

export default function OfflinePage() {
  return (
    <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center text-white">
      <div>
        <Logo onDark className="justify-center" />
        <WifiOff className="mx-auto mt-10 h-8 w-8 text-silver" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold">You are offline</h1>
        <p className="mt-2 text-sm text-silver">Reconnect to see your latest lessons and feedback.</p>
      </div>
    </div>
  );
}
