import { Check, Coffee, Dumbbell, Home, Lightbulb, type LucideIcon, ShoppingBag, Sparkles, Stethoscope, UtensilsCrossed } from "lucide-react";
import type { BusinessKind } from "@/i18n/messages/auth";
import { cn } from "@/lib/cn";

const KINDS: Record<BusinessKind, { icon: LucideIcon; bg: string }> = {
  cafe: { icon: Coffee, bg: "from-amber-500 via-orange-500 to-rose-500" },
  clinic: { icon: Stethoscope, bg: "from-sky-500 via-cyan-500 to-teal-400" },
  beauty: { icon: Sparkles, bg: "from-pink-500 via-fuchsia-500 to-purple-500" },
  fitness: { icon: Dumbbell, bg: "from-lime-500 via-emerald-500 to-teal-600" },
  shop: { icon: ShoppingBag, bg: "from-violet-600 via-indigo-500 to-blue-500" },
  realestate: { icon: Home, bg: "from-slate-700 via-blue-700 to-sky-500" },
  restaurant: { icon: UtensilsCrossed, bg: "from-orange-500 via-red-500 to-rose-600" },
  coach: { icon: Lightbulb, bg: "from-yellow-400 via-amber-500 to-orange-600" },
};

export type Tile = { kind: BusinessKind; handle: string; caption: string };

/** A sample Instagram-style post for a business type (illustrative, generated look). */
export function BusinessTile({ tile, approved, compact = false }: { tile: Tile; approved: string; compact?: boolean }) {
  const { icon: Icon, bg } = KINDS[tile.kind];
  return (
    <div className={cn("overflow-hidden rounded-2xl bg-white text-slate-900 shadow-[0_10px_30px_-10px_rgb(0_0_0/0.35)]", compact ? "w-36" : "w-52")}>
      <div dir="ltr" className={cn("flex items-center gap-2", compact ? "px-2 py-1.5" : "px-3 py-2")}>
        <span className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br text-white", bg, compact ? "size-5" : "size-7")}>
          <Icon className={compact ? "size-3" : "size-3.5"} />
        </span>
        <span className={cn("truncate font-semibold", compact ? "text-[10px]" : "text-xs")}>{tile.handle}</span>
      </div>
      <div className={cn("relative grid aspect-square place-items-center overflow-hidden bg-gradient-to-br p-3 text-center", bg)}>
        <Icon className="absolute -end-4 -top-4 size-24 text-white/15" strokeWidth={1.5} />
        <span className="absolute -bottom-8 -start-8 size-24 rounded-full bg-white/10" />
        <p className={cn("relative font-bold leading-snug text-white text-balance drop-shadow", compact ? "text-xs" : "text-base")}>{tile.caption}</p>
      </div>
      {!compact && (
        <div className="flex items-center justify-between px-3 py-2">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-3.5 rounded-full border-2 border-slate-300" />
            <span className="size-3.5 rounded-full border-2 border-slate-300" />
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"><Check className="size-3" />{approved}</span>
        </div>
      )}
    </div>
  );
}
