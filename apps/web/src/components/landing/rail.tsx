"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { dirOf } from "@/i18n/config";
import { cn } from "@/lib/cn";

/**
 * A row of cards: swipeable with scroll-snap below `breakpoint`, a plain grid above it.
 * The next card peeks in so it is obvious there is more; arrow buttons + a counter give a non-swipe way through.
 */
export function Rail({
  children,
  label,
  grid = "md:grid-cols-3",
  breakpoint = "md",
  itemClassName,
  className,
}: {
  children: ReactNode;
  label: string;
  grid?: string;
  breakpoint?: "md" | "lg";
  itemClassName?: string;
  className?: string;
}) {
  const { locale, dict } = useI18n();
  const rtl = dirOf(locale) === "rtl";
  const items = Children.toArray(children);
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);

  const onScroll = useCallback(() => {
    const el = track.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    const step = first.offsetWidth + parseFloat(getComputedStyle(el).columnGap || "0");
    const atEnd = Math.abs(el.scrollLeft) + el.clientWidth >= el.scrollWidth - 4;
    setActive(atEnd ? items.length - 1 : Math.round(Math.abs(el.scrollLeft) / step));
  }, [items.length]);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [onScroll]);

  const go = (i: number) => {
    const el = track.current?.children[Math.max(0, Math.min(items.length - 1, i))] as HTMLElement | undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest", inline: "start" });
  };

  const lg = breakpoint === "lg";
  const Prev = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;
  const btn = "grid size-11 place-items-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-muted disabled:opacity-35";

  return (
    <div className={className} role="region" aria-roledescription="carousel" aria-label={label}>
      <ul
        ref={track}
        className={cn(
          "-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:scroll-px-6 sm:px-6 [&::-webkit-scrollbar]:hidden",
          lg ? "lg:mx-0 lg:grid lg:overflow-visible lg:px-0 lg:pb-0" : "md:mx-0 md:grid md:overflow-visible md:px-0 md:pb-0",
          grid,
        )}
      >
        {items.map((child, i) => (
          <li
            key={i}
            aria-roledescription="slide"
            aria-label={`${i + 1} / ${items.length}`}
            className={cn("flex w-[84%] shrink-0 snap-start sm:w-[46%]", lg ? "lg:w-auto" : "md:w-auto", itemClassName)}
          >
            {child}
          </li>
        ))}
      </ul>
      {items.length > 1 && (
        <div className={cn("mt-5 flex items-center justify-between gap-4", lg ? "lg:hidden" : "md:hidden")}>
          <div className="flex items-center gap-3 text-sm tabular-nums text-muted" aria-live="polite">
            <span className="h-1 w-24 overflow-hidden rounded-full bg-border" aria-hidden>
              <span className="block h-full rounded-full bg-foreground transition-[width] duration-300" style={{ width: `${((active + 1) / items.length) * 100}%` }} />
            </span>
            <span dir="ltr">{active + 1} / {items.length}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" className={btn} onClick={() => go(active - 1)} disabled={active === 0} aria-label={dict.ui.previous}>
              <Prev className="size-5" />
            </button>
            <button type="button" className={btn} onClick={() => go(active + 1)} disabled={active === items.length - 1} aria-label={dict.ui.next}>
              <Next className="size-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
