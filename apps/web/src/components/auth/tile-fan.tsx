"use client";

import { useEffect, useState } from "react";
import { BusinessTile, type Tile } from "./business-tiles";

/**
 * Fan of sample posts that rotates through business types: the next card slides from the side to the centre.
 * Decorative only (aria-hidden); pauses when the user prefers reduced motion.
 */
export function TileFan({ tiles, approved, dir, interval = 3200 }: { tiles: Tile[]; approved: string; dir: "rtl" | "ltr"; interval?: number }) {
  const [index, setIndex] = useState(0);
  const n = tiles.length;

  useEffect(() => {
    if (n < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % n), interval);
    return () => window.clearInterval(id);
  }, [n, interval]);

  return (
    <div dir="ltr" className="relative h-full w-full" aria-hidden>
      {tiles.map((tile, i) => {
        // Position relative to the current card: 0 centre, 1 right, n-1 left, others hidden behind.
        const rel = (i - index + n) % n;
        const slot = rel === 0 ? "center" : rel === 1 ? "right" : rel === n - 1 ? "left" : "hidden";
        const style: Record<typeof slot, React.CSSProperties> = {
          center: { transform: "translateX(-50%) translateY(0) rotate(0deg) scale(1)", opacity: 1, zIndex: 30 },
          right: { transform: "translateX(12%) translateY(12%) rotate(9deg) scale(0.74)", opacity: 0.95, zIndex: 20 },
          left: { transform: "translateX(-112%) translateY(12%) rotate(-9deg) scale(0.74)", opacity: 0.95, zIndex: 20 },
          hidden: { transform: "translateX(-50%) translateY(14%) rotate(0deg) scale(0.6)", opacity: 0, zIndex: 10 },
        };
        return (
          <div
            key={tile.kind}
            dir={dir}
            className="absolute left-1/2 top-0 origin-top transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={style[slot]}
          >
            <BusinessTile tile={tile} approved={approved} />
          </div>
        );
      })}
    </div>
  );
}
