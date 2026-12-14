import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AuthTabs } from "@/components/auth/auth-tabs";
import { BusinessTile, type Tile } from "@/components/auth/business-tiles";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { dirOf } from "@/i18n/config";
import { getLocale, getMessages } from "@/i18n/server";

const NIGHT = "linear-gradient(180deg,var(--surface-muted) 0%,#3a3487 32%,#241c5c 62%,#2d1a63 100%)";

/**
 * Ticket-style entry pages.
 * Small screens: night hero (fan of sample posts + headline) with the form card overlapping it.
 * Large screens: one rounded night panel — hero on one side, the ticket card on the other.
 */
export default async function AuthLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const dir = dirOf(locale);
  const t = await getMessages("auth", locale);
  const tiles = t.showcase.tiles as Tile[]; // kinds are validated by the BusinessKind union in auth messages
  const pick = (kind: Tile["kind"]) => tiles.find((x) => x.kind === kind) ?? tiles[0]!;
  const [left, center, right] = [pick("cafe"), pick("beauty"), pick("fitness")];

  return (
    <div className="min-h-dvh bg-surface-muted pb-10 lg:p-4">
      <div className="relative lg:flex lg:min-h-[calc(100dvh-2rem)] lg:flex-col lg:overflow-hidden lg:rounded-[2.5rem] lg:[background:var(--night)]" style={{ "--night": NIGHT } as React.CSSProperties}>
        <div className="bg-grid absolute inset-0 hidden opacity-25 [mask-image:linear-gradient(to_bottom,transparent_25%,black)] lg:block" aria-hidden />

        <div className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-5 pt-5 sm:px-8 lg:px-12 lg:pt-8">
          <Link href="/" aria-label="Home"><Logo /></Link>
          <LanguageSwitcher className="rounded-xl border border-border bg-surface px-3 py-2 shadow-soft" />
        </div>

        <div className="relative mx-auto w-full max-w-7xl lg:grid lg:flex-1 lg:grid-cols-2 lg:items-center lg:gap-12 lg:px-12 lg:py-10">
          {/* Hero */}
          <section className="relative overflow-hidden rounded-b-[2.5rem] pb-24 [background:var(--night)] lg:overflow-visible lg:rounded-none lg:pb-0 lg:[background:none]" style={{ "--night": "linear-gradient(180deg,var(--surface-muted) 0%,#3a3487 30%,#241c5c 70%,#2d1a63 100%)" } as React.CSSProperties}>
            <div className="bg-grid absolute inset-0 opacity-30 [mask-image:linear-gradient(to_bottom,transparent_30%,black)] lg:hidden" aria-hidden />
            <div dir="ltr" className="relative mx-auto mt-6 h-[17rem] w-full max-w-md sm:h-[19rem] lg:mt-0 lg:h-[21rem]" aria-label={t.showcase.strip}>
              <div dir={dir} className="absolute right-1/2 top-10 mr-9 origin-top-right -rotate-[9deg] scale-[0.85] sm:mr-16 sm:scale-100">
                <BusinessTile tile={left} approved={t.showcase.approved} compact />
              </div>
              <div dir={dir} className="absolute left-1/2 top-10 ml-9 origin-top-left rotate-[9deg] scale-[0.85] sm:ml-16 sm:scale-100">
                <BusinessTile tile={right} approved={t.showcase.approved} compact />
              </div>
              <div dir={dir} className="absolute left-1/2 top-0 z-10 -translate-x-1/2 animate-float">
                <div className="origin-top scale-90 sm:scale-100 lg:scale-110">
                  <BusinessTile tile={center} approved={t.showcase.approved} />
                </div>
              </div>
            </div>

            <h1 className="relative mx-auto mt-4 max-w-md px-5 text-center text-3xl font-bold leading-tight tracking-tight text-white text-balance sm:max-w-2xl sm:text-4xl lg:mt-10 lg:text-5xl">
              {t.heroTitle}
            </h1>
            <p className="relative mx-auto mt-4 hidden max-w-lg text-center text-lg text-white/70 lg:block">{t.heroSubtitle}</p>
            <ol className="relative mt-7 hidden flex-wrap items-center justify-center gap-3 text-sm text-white/85 lg:flex">
              {t.heroSteps.map((step, i) => (
                <li key={step} className="flex items-center gap-3">
                  <span className="flex items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-full bg-white/15 text-xs font-bold text-white">{i + 1}</span>
                    {step}
                  </span>
                  {i < t.heroSteps.length - 1 && <span className="h-px w-6 bg-white/30" aria-hidden />}
                </li>
              ))}
            </ol>
          </section>

          {/* Ticket card */}
          <div className="relative lg:mx-auto lg:w-full lg:max-w-md">
            <main className="relative mx-auto -mt-16 w-[calc(100%-2rem)] max-w-md rounded-[2rem] bg-surface shadow-[0_30px_60px_-25px_rgb(30_20_80/0.45)] lg:mt-0 lg:w-full lg:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.6)]">
              <div className="p-3">
                <Suspense>
                  <AuthTabs login={t.tabs.login} signup={t.tabs.signup} />
                </Suspense>
              </div>
              <div className="relative mx-6 border-t-2 border-dashed border-border" aria-hidden>
                <span className="absolute -start-9 -top-3 size-6 rounded-full bg-surface-muted lg:bg-[#2b2470]" />
                <span className="absolute -end-9 -top-3 size-6 rounded-full bg-surface-muted lg:bg-[#2b2470]" />
              </div>
              <div className="px-6 pb-8 pt-7 sm:px-8">{children}</div>
            </main>

            <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted lg:text-white/70">
              <MessageCircle className="size-4" aria-hidden />
              {t.help.q} <Link href="/contact" className="font-semibold text-foreground underline underline-offset-4 lg:text-white">{t.help.link}</Link>
            </p>
            <nav className="mt-4 flex items-center justify-center gap-5 text-xs text-muted lg:text-white/60">
              <Link href="/terms" className="hover:underline">{t.links.terms}</Link>
              <Link href="/privacy" className="hover:underline">{t.links.privacy}</Link>
              <Link href="/contact" className="hover:underline">{t.links.contact}</Link>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
