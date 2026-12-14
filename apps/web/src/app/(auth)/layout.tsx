import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { BusinessTile, type Tile } from "@/components/auth/business-tiles";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { Marquee } from "@/components/landing/marquee";
import { dirOf } from "@/i18n/config";
import { getLocale, getMessages } from "@/i18n/server";

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const t = await getMessages("auth", locale);
  const { approved, strip } = t.showcase;
  const tiles = t.showcase.tiles as Tile[]; // kinds are validated by the BusinessKind union in auth messages
  const dir = dirOf(locale);
  // Three columns with different orders so neighbouring tiles never match.
  const columns = [0, 3, 5].map((shift) => tiles.map((_, i) => tiles[(i + shift) % tiles.length]!));

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex min-w-0 flex-col">
        <div className="flex items-center justify-between px-5 py-5 sm:px-10">
          <Link href="/"><Logo /></Link>
          <LanguageSwitcher />
        </div>

        {/* Small screens: a moving strip of sample posts for different business types */}
        <section className="relative overflow-hidden bg-[linear-gradient(140deg,var(--brand),var(--brand-accent))] pb-5 pt-4 text-white lg:hidden" aria-label={strip}>
          <div className="bg-grid absolute inset-0 opacity-20" aria-hidden />
          <p className="relative mb-3 px-5 text-center text-sm font-semibold text-white/95 sm:px-10">{strip}</p>
          <Marquee
            className="relative py-1"
            repeat={2}
            speed={45}
            itemDir={dir}
            items={tiles.map((tile) => <BusinessTile key={tile.kind} tile={tile} approved={approved} compact />)}
          />
        </section>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 py-10 sm:px-0">{children}</div>
      </div>

      {/* Large screens: scrolling wall of sample posts + promise */}
      <aside className="relative hidden overflow-hidden bg-[linear-gradient(140deg,var(--brand),var(--brand-accent))] text-white lg:block" aria-label={strip}>
        <div className="bg-grid absolute inset-0 opacity-20" aria-hidden />
        <div className="absolute -inset-x-10 -top-24 bottom-0 flex justify-center gap-4 [transform:rotate(-6deg)]" aria-hidden>
          {columns.map((col, c) => (
            <Marquee
              key={c}
              vertical
              repeat={1}
              reverse={c === 1}
              speed={50 + c * 8}
              className="h-[130%]"
              itemDir={dir}
              items={col.map((tile) => <BusinessTile key={tile.kind} tile={tile} approved={approved} />)}
            />
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[color-mix(in_oklab,var(--brand)_70%,black)] via-[color-mix(in_oklab,var(--brand)_80%,transparent)] to-transparent" aria-hidden />
        <div className="relative flex h-full flex-col justify-end p-12">
          <div className="max-w-md">
            <p className="mb-3 text-sm font-medium text-white/80">{strip}</p>
            <h2 className="text-4xl font-bold leading-tight tracking-tight text-balance">{t.panelTitle}</h2>
            <ul className="mt-6 flex flex-col gap-3">
              {t.panelPoints.map((p) => (
                <li key={p} className="flex items-center gap-3 text-lg text-white/90"><CheckCircle2 className="size-5 shrink-0" />{p}</li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
