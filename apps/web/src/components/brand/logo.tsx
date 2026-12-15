import { brand } from "@marketmind/core";
import { cn } from "@/lib/cn";
import { MARK_VIEWBOX, WORDMARK } from "./logo-paths";

/** The mark: half brain (the thinking) and half network (the AI), white on the brand colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox={MARK_VIEWBOX} className={cn("size-9 shrink-0", className)} aria-hidden>
      <rect width="512" height="512" rx="116" fill="var(--brand)" />
      <g transform="translate(-14 0)">
        <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
          <path strokeWidth={30} d="M256,140c-14,-30 -66,-36 -84,-2c-38,-2 -58,40 -38,68c-28,18 -26,64 6,78c-6,38 30,68 64,52c14,28 52,22 52,-6Z" />
          <path strokeWidth={30} d="M256,140V336" />
          <path strokeWidth={24} d="M256,180H318L350,148M256,238H372M256,296H318L350,328" />
        </g>
        <circle cx="356" cy="142" r="22" fill="var(--brand-accent)" />
        <circle cx="384" cy="238" r="22" fill="#fff" />
        <circle cx="356" cy="334" r="22" fill="#fff" />
      </g>
    </svg>
  );
}

/** Product logo: the monoline "marketmind" wordmark (colour follows currentColor, the spark is the accent).
 *  The mark alone is used only where a square icon is needed (browser tab, app icon) — or with `compact`. */
export function Logo({ className, compact = false, wordClassName }: { className?: string; compact?: boolean; wordClassName?: string }) {
  if (compact) return <LogoMark className={className} />;
  return (
    <span className={cn("inline-flex items-center", className)} dir="ltr">
      <svg viewBox={WORDMARK.viewBox} className={cn("h-[32px] w-auto text-brand", wordClassName)} role="img" aria-label={brand.shortName}>
        <path d={WORDMARK.stroke} fill="none" stroke="currentColor" strokeWidth={WORDMARK.width} strokeLinecap="round" strokeLinejoin="round" />
        <path d={WORDMARK.spark} fill="var(--brand-accent)" />
      </svg>
    </span>
  );
}
