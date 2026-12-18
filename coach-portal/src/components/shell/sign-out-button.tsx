import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/auth/actions";

export function SignOutButton({ className, variant = "ghost" }: { className?: string; variant?: "ghost" | "outline" }) {
  return (
    <form action={logout}>
      <Button type="submit" variant={variant} className={className}>
        <LogOut aria-hidden /> Sign out
      </Button>
    </form>
  );
}
