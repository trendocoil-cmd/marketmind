import { brand } from "@marketmind/core";
import { cn } from "@/lib/cn";
import { BRAIN, MARK_VIEWBOX, WORDMARK } from "./logo-paths";

/** The mark: a brain with an idea spark, white on the brand colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox={MARK_VIEWBOX} className={cn("size-9 shrink-0", className)} aria-hidden>
      <rect width="512" height="512" rx="116" fill="var(--brand)" />
      <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
        <path strokeWidth={30} d={BRAIN.lobes} />
        <path strokeWidth={24} d={BRAIN.folds} />
      </g>
      <path d={BRAIN.spark} fill="var(--brand-accent)" />
    </svg>
  );
}

const [, , VB_W, VB_H] = WORDMARK.viewBox.split(" ").map(Number) as [number, number, number, number];

/** Product logo: the monoline "marketmind" wordmark (colour follows currentColor, the spark is the accent).
 *  The mark alone is used only where a square icon is needed (browser tab, app icon) — or with `compact`. */
export function Logo({ className, compact = false, wordClassName }: { className?: string; compact?: boolean; wordClassName?: string }) {
  if (compact) return <LogoMark className={className} />;
  return (
    <span className={cn("inline-flex items-center", className)} dir="ltr">
      <svg
        viewBox={WORDMARK.viewBox}
        // Safari sizes an inline SVG with only a CSS height as 0 wide: give it intrinsic size + ratio.
        width={VB_W}
        height={VB_H}
        style={{ aspectRatio: `${VB_W} / ${VB_H}` }}
        className={cn("h-[32px] w-auto text-brand", wordClassName)}
        role="img"
        aria-label={brand.shortName}
      >
        <path d={WORDMARK.stroke} fill="none" stroke="currentColor" strokeWidth={WORDMARK.width} strokeLinecap="round" strokeLinejoin="round" />
        <path d={WORDMARK.spark} fill="var(--brand-accent)" />
      </svg>
    </span>
  );
}
