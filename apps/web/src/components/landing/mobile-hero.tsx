import { ArrowLeft, ArrowRight, CheckCircle2, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { InstagramIcon, WhatsAppIcon } from "@/components/icons";
import { PhoneShot } from "@/components/landing/shots";
import { buttonVariants } from "@/components/ui/button";
import { dirOf, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";

const NIGHT =
  "radial-gradient(80% 45% at 85% 0%,#7c5cff66,transparent 70%),radial-gradient(70% 40% at 0% 75%,#ec489955,transparent 70%),linear-gradient(175deg,#2e2775 0%,#1f1856 50%,#150e3a 100%)";

/** Hero for small screens: a dark rounded card with a bold headline, CTAs and the real approval screen in a phone. */
export function MobileHero({ t, locale, className }: { t: Messages<"landing">; locale: Locale; className?: string }) {
  const Arrow = dirOf(locale) === "rtl" ? ArrowLeft : ArrowRight;
  const chip = "absolute z-10 flex items-center gap-2 rounded-2xl bg-white/95 px-3 py-2 text-xs font-semibold text-foreground shadow-[0_12px_30px_-8px_rgba(0,0,0,0.45)] ring-1 ring-black/5";

  return (
    <div className={cn("px-3 pt-1", className)}>
      <div className="relative overflow-hidden rounded-[2rem] text-white" style={{ background: NIGHT }}>
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-[0.08] invert [mask-image:linear-gradient(180deg,black,transparent_70%)]" aria-hidden />

        <div className="relative flex flex-col items-center gap-5 px-5 pt-8 text-center sm:px-10 sm:pt-12">
          <span className="inline-flex animate-fade-up items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium ring-1 ring-white/15 backdrop-blur">
            <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
            {t.hero.badge}
          </span>
          <h1 className="animate-fade-up text-[2.55rem] font-extrabold leading-[1.05] tracking-tight text-balance [animation-delay:80ms] max-[380px]:text-[2.2rem] sm:text-6xl">
            {t.hero.title}
            <br />
            <span className="bg-[linear-gradient(110deg,#c4b5fd,#f9a8d4_60%,#fdba74)] bg-clip-text text-transparent">{t.hero.titleHighlight}</span>
          </h1>
          <p className="max-w-md animate-fade-up text-base leading-relaxed text-pretty text-white/70 [animation-delay:160ms] sm:text-lg">{t.hero.subtitle}</p>
          <div className="flex w-full max-w-md animate-fade-up flex-col gap-2.5 [animation-delay:240ms]">
            <Link href="/signup" className={cn(buttonVariants({ variant: "gradient", size: "lg" }), "h-13 text-base shadow-[0_12px_40px_-10px_#ec4899]")}>
              {t.hero.primary} <Arrow className="size-4" />
            </Link>
            <a href="#how" className="inline-flex h-12 items-center justify-center rounded-xl bg-white/10 font-semibold ring-1 ring-white/20 transition hover:bg-white/20">
              {t.hero.secondary}
            </a>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-white/60"><ShieldCheck className="size-3.5 text-emerald-400" />{t.hero.trust}</p>
        </div>

        {/* The real approval screen, peeking out of the bottom of the card */}
        <div className="relative mx-auto mt-9 h-[21rem] w-[14.5rem] sm:h-[26rem] sm:w-[18rem]">
          <div className="absolute -inset-x-16 top-6 bottom-0 rounded-full bg-[radial-gradient(closest-side,#a78bfa80,transparent)] blur-2xl" aria-hidden />
          <PhoneShot locale={locale} name="approval-m" alt={t.tour.approval} className="absolute inset-x-0 top-0 border-[#0f0b2a] bg-[#0f0b2a] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)]" />

          <span className={cn(chip, "top-10 -start-12 animate-float sm:-start-[5.5rem]")} aria-hidden>
            <span className="grid size-7 place-items-center rounded-lg bg-[#25D366] text-white"><WhatsAppIcon className="size-4" /></span>
            {t.flow.approval}
          </span>
          <span className={cn(chip, "top-36 -end-10 animate-float [animation-delay:1.5s] sm:-end-[5rem]")} aria-hidden>
            <CheckCircle2 className="size-5 text-emerald-500" />
            {t.flow.approved.replace("✓", "").trim()}
          </span>
          <span className={cn(chip, "top-60 -start-10 animate-float [animation-delay:3s] sm:-start-[4.5rem]")} aria-hidden>
            <span className="grid size-7 place-items-center rounded-lg bg-[linear-gradient(135deg,#f58529,#dd2a7b,#8134af)] text-white"><InstagramIcon className="size-4" /></span>
            {t.flow.published}
          </span>
          <span className="absolute -top-3 -end-3 z-10 grid size-10 place-items-center rounded-full bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] shadow-lg ring-4 ring-[#241c5c]" aria-hidden>
            <Sparkles className="size-5" />
          </span>
          <div className="absolute inset-x-[-6rem] bottom-0 h-16 bg-[linear-gradient(180deg,transparent,#150e3a)]" aria-hidden />
        </div>
      </div>
    </div>
  );
}
