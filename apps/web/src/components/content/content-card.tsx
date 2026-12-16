import { Clapperboard, ImageIcon, Layers, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ContentStatus } from "@marketmind/core";
import { StatusBadge } from "@/components/content/status-badge";
import type { Dictionary } from "@/i18n/dictionaries/he";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/cn";
import type { ContentCardData } from "@/lib/content-data";
import { dateTime } from "@/lib/format";

export function ContentThumb({ item, className }: { item: Pick<ContentCardData, "thumb" | "isVideo" | "type" | "status">; className?: string }) {
  const Icon = item.type === "REEL" ? Clapperboard : item.type === "CAROUSEL" ? Layers : ImageIcon;
  return (
    <div className={cn("relative overflow-hidden bg-[linear-gradient(150deg,var(--surface-muted),color-mix(in_oklab,var(--brand)_10%,var(--surface-muted)))]", className)}>
      {item.thumb ? (
        item.isVideo ? (
          <video src={`${item.thumb}#t=1.5`} muted playsInline preload="metadata" className="size-full object-cover" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.thumb} alt="" className="size-full object-cover" loading="lazy" />
        )
      ) : (
        <div className="grid size-full place-items-center text-muted/60">
          {item.status === "GENERATING" || item.status === "RESEARCHING" ? <Sparkles className="size-6 animate-pulse text-brand" /> : <Icon className="size-6" />}
        </div>
      )}
      {item.type !== "POST" && (
        <span className="absolute end-2 top-2 grid size-6 place-items-center rounded-md bg-black/55 text-white"><Icon className="size-3.5" /></span>
      )}
    </div>
  );
}

export function ContentCard({ item, dict, locale, tz }: { item: ContentCardData; dict: Dictionary; locale: Locale; tz: string }) {
  return (
    <Link href={`/app/content/${item.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
      <ContentThumb item={item} className={item.type === "REEL" || item.type === "STORY" ? "aspect-[9/12]" : "aspect-[4/5]"} />
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <StatusBadge status={item.status as ContentStatus} />
          <span className="text-[11px] text-muted">{dict.contentType[item.type]}</span>
        </div>
        <p className="line-clamp-2 text-sm font-medium leading-snug">{item.title || item.caption}</p>
        {(item.scheduledAt || item.publishedAt) && (
          <p className="mt-auto text-xs text-muted">{dateTime(item.publishedAt ?? item.scheduledAt, locale, tz, "short")}</p>
        )}
      </div>
    </Link>
  );
}

export function ContentRow({ item, dict, locale, tz, action }: { item: ContentCardData; dict: Dictionary; locale: Locale; tz: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-surface-muted">
      <Link href={`/app/content/${item.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <ContentThumb item={item} className="size-14 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.title || item.caption || dict.contentType[item.type]}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <StatusBadge status={item.status as ContentStatus} />
            <span>{dict.contentType[item.type]}</span>
            {item.scheduledAt && <span>· {dateTime(item.scheduledAt, locale, tz, "short")}</span>}
          </div>
        </div>
      </Link>
      {action}
    </div>
  );
}
