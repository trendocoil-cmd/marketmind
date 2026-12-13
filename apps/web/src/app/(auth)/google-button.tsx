import { GoogleIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";

/** Rendered only when Google OAuth is configured (GOOGLE_CLIENT_ID / SECRET). */
export function GoogleButton({ label, orLabel, next }: { label: string; orLabel: string; next?: string }) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return null;
  return (
    <>
      <a href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`} className={buttonVariants({ variant: "secondary", size: "lg", className: "w-full" })}>
        <GoogleIcon className="size-5" /> {label}
      </a>
      <div className="flex items-center gap-3 text-xs uppercase text-muted">
        <span className="h-px flex-1 bg-border" />{orLabel}<span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}
