import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { AuthTabs } from "@/components/auth/auth-tabs";
import { BusinessTile, type Tile } from "@/components/auth/business-tiles";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { dirOf } from "@/i18n/config";
import { getLocale, getMessages } from "@/i18n/server";

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const dir = dirOf(locale);
  const t = await getMessages("auth", locale);
  const tiles = t.showcase.tiles as Tile[]; // kinds are validated by the BusinessKind union in auth messages
  const pick = (kind: Tile["kind"]) => tiles.find((x) => x.kind === kind) ?? tiles[0]!;
  const [left, center, right] = [pick("cafe"), pick("beauty"), pick("fitness")];

  return (
    <div className="min-h-dvh bg-surface-muted pb-10">
      {/* Hero: light → deep brand night, with a fan of sample posts */}
      <header className="relative overflow-hidden rounded-b-[2.5rem] bg-[linear-gradient(180deg,var(--surface-muted)_0%,#3a3487_38%,#241c5c_72%,#2d1a63_100%)] pb-24">
        <div className="bg-grid absolute inset-0 opacity-30 [mask-image:linear-gradient(to_bottom,transparent_30%,black)]" aria-hidden />
        <div className="relative mx-auto flex max-w-5xl items-center justify-between px-5 pt-5 sm:px-8">
          <Link href="/" aria-label="Home"><Logo /></Link>
          <LanguageSwitcher className="rounded-xl border border-border bg-surface px-3 py-2 shadow-soft" />
        </div>

        <div dir="ltr" className="relative mx-auto mt-6 h-[17rem] w-full max-w-md sm:h-[19rem]" aria-label={t.showcase.strip}>
          <div dir={dir} className="absolute right-1/2 top-10 mr-9 origin-top-right -rotate-[9deg] scale-[0.85] sm:mr-16 sm:scale-100">
            <BusinessTile tile={left} approved={t.showcase.approved} compact />
          </div>
          <div dir={dir} className="absolute left-1/2 top-10 ml-9 origin-top-left rotate-[9deg] scale-[0.85] sm:ml-16 sm:scale-100">
            <BusinessTile tile={right} approved={t.showcase.approved} compact />
          </div>
          <div dir={dir} className="absolute left-1/2 top-0 z-10 -translate-x-1/2 animate-float">
            <div className="origin-top scale-90 sm:scale-100">
              <BusinessTile tile={center} approved={t.showcase.approved} />
            </div>
          </div>
        </div>

        <h1 className="relative mx-auto mt-4 max-w-md px-5 sm:max-w-2xl text-center text-3xl font-bold leading-tight tracking-tight text-white text-balance sm:text-4xl">
          {t.heroTitle}
        </h1>
      </header>

      {/* Ticket card */}
      <main className="relative mx-auto -mt-16 w-[calc(100%-2rem)] max-w-md rounded-[2rem] bg-surface shadow-[0_30px_60px_-25px_rgb(30_20_80/0.45)]">
        <div className="p-3">
          <Suspense>
            <AuthTabs login={t.tabs.login} signup={t.tabs.signup} />
          </Suspense>
        </div>
        <div className="relative mx-6 border-t-2 border-dashed border-border" aria-hidden>
          <span className="absolute -start-9 -top-3 size-6 rounded-full bg-surface-muted" />
          <span className="absolute -end-9 -top-3 size-6 rounded-full bg-surface-muted" />
        </div>
        <div className="px-6 pb-8 pt-7 sm:px-8">{children}</div>
      </main>

      <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted">
        <MessageCircle className="size-4" aria-hidden />
        {t.help.q} <Link href="/contact" className="font-semibold text-foreground underline underline-offset-4">{t.help.link}</Link>
      </p>
    </div>
  );
}
