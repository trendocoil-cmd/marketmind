import Image from "next/image";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/cn";

/** Real screenshots of the app (demo café account), captured per UI language into /public/showcase/<locale>/. */
export type ShotName = "dashboard" | "calendar" | "analytics" | "approval" | "approval-m" | "calendar-m" | "analytics-m";
export const shotSrc = (locale: Locale, name: ShotName) => `/showcase/${locale}/${name}.webp`;

export function BrowserShot({ locale, name, alt, className, priority }: { locale: Locale; name: ShotName; alt: string; className?: string; priority?: boolean }) {
  return (
    <figure className={cn("overflow-hidden rounded-2xl border border-border bg-surface shadow-lift ring-1 ring-black/5", className)}>
      <div dir="ltr" className="flex items-center gap-1.5 border-b border-border bg-surface-muted/70 px-3 py-2">
        <span className="size-2.5 rounded-full bg-rose-400" />
        <span className="size-2.5 rounded-full bg-amber-400" />
        <span className="size-2.5 rounded-full bg-emerald-400" />
        <span className="mx-auto h-4 w-1/3 rounded-md bg-border/70" />
      </div>
      <Image src={shotSrc(locale, name)} alt={alt} width={1600} height={1000} priority={priority} sizes="(min-width: 1024px) 50vw, 100vw" className="h-auto w-full" />
    </figure>
  );
}

export function PhoneShot({ locale, name, alt, className }: { locale: Locale; name: ShotName; alt: string; className?: string }) {
  return (
    <figure className={cn("overflow-hidden rounded-[2rem] border-[6px] border-foreground bg-foreground shadow-lift", className)}>
      <Image src={shotSrc(locale, name)} alt={alt} width={780} height={1688} sizes="280px" className="h-auto w-full rounded-[1.6rem]" />
    </figure>
  );
}
