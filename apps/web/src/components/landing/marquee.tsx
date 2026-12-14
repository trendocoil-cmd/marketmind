import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Seamless infinite marquee that is full from the first frame.
 * The track holds two identical halves; each half repeats the items enough times to be wider (or taller)
 * than the viewport, so translating by -50% loops without ever showing an empty edge.
 * Layout is forced LTR so the math is the same in RTL pages; each item keeps the page direction for its text.
 */
export function Marquee({
  items, repeat = 3, vertical = false, reverse = false, speed, className, itemDir = "auto", gapClass = vertical ? "pb-3" : "pe-3",
}: {
  items: ReactNode[];
  repeat?: number;
  vertical?: boolean;
  reverse?: boolean;
  /** Seconds for one loop. */
  speed?: number;
  className?: string;
  itemDir?: "rtl" | "ltr" | "auto";
  gapClass?: string;
}) {
  const half = (copy: number) => (
    <div className={cn("flex shrink-0", vertical ? "flex-col" : "flex-row", vertical ? "gap-3" : "gap-3", gapClass)} aria-hidden={copy > 0 || undefined}>
      {Array.from({ length: repeat }, (_, r) =>
        items.map((item, i) => (
          <div key={`${r}-${i}`} dir={itemDir} className="shrink-0" aria-hidden={(copy === 0 && r > 0) || undefined}>{item}</div>
        )),
      )}
    </div>
  );
  return (
    <div dir="ltr" className={cn("relative overflow-hidden", className)}>
      <div
        className={cn("flex", vertical ? "h-max flex-col animate-marquee-y" : "w-max flex-row animate-marquee")}
        style={{ ...(speed ? { animationDuration: `${speed}s` } : {}), ...(reverse ? { animationDirection: "reverse" } : {}) }}
      >
        {half(0)}
        {half(1)}
      </div>
    </div>
  );
}
