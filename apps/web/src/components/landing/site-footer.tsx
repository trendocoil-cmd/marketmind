import { brand } from "@marketmind/core";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { getDictionary, getMessages } from "@/i18n/server";

export async function SiteFooter() {
  const [t, dict] = [await getMessages("landing"), await getDictionary()];
  const cols = [
    { title: t.footer.product, links: [{ href: "/#how", label: dict.nav.howItWorks }, { href: "/#features", label: dict.nav.features }, { href: "/#pricing", label: dict.nav.pricing }, { href: "/#faq", label: dict.nav.faq }] },
    { title: t.footer.company, links: [{ href: "/about", label: t.footer.about }, { href: "/contact", label: t.footer.contact }, { href: "/help", label: t.footer.help }] },
    { title: t.footer.legal, links: [{ href: "/privacy", label: t.footer.privacy }, { href: "/terms", label: t.footer.terms }, { href: "/cookies", label: t.footer.cookies }, { href: "/data-deletion", label: t.footer.dataDeletion }] },
  ];
  const socials = Object.entries(brand.social).filter(([, url]) => url);
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="flex flex-col gap-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted">{t.footer.tagline}</p>
          <a href={`mailto:${brand.supportEmail}`} className="text-sm font-medium text-brand" dir="ltr">{brand.supportEmail}</a>
          {socials.length > 0 && (
            <div className="flex gap-3 text-sm">
              {socials.map(([name, url]) => (
                <a key={name} href={url} target="_blank" rel="noopener noreferrer" className="capitalize text-muted hover:text-foreground">{name}</a>
              ))}
            </div>
          )}
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <h3 className="mb-4 text-sm font-semibold">{c.title}</h3>
            <ul className="flex flex-col gap-2.5">
              {c.links.map((l) => (
                <li key={l.href}><Link href={l.href} className="text-sm text-muted transition hover:text-foreground">{l.label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-muted sm:flex-row sm:px-6">
          <span>© {new Date().getFullYear()} {brand.name}. {t.footer.rights}</span>
          <LanguageSwitcher />
        </div>
      </div>
    </footer>
  );
}
