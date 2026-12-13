import { brand } from "@marketmind/core";
import { cn } from "@/lib/cn";

/** Product logo. Mark + wordmark are driven by brand config so renaming needs no code changes. */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)} dir="ltr">
      <span className="relative grid size-9 place-items-center rounded-xl bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] text-white shadow-lift">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 18V7l5 6 3-4 3 4 5-6v11" />
        </svg>
      </span>
      {!compact && <span className="text-lg">{brand.name}</span>}
    </span>
  );
}
