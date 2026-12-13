"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { buttonVariants } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/cn";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const { dict } = useI18n();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { href: "/#how", label: dict.nav.howItWorks },
    { href: "/#features", label: dict.nav.features },
    { href: "/#pricing", label: dict.nav.pricing },
    { href: "/#faq", label: dict.nav.faq },
  ];

  return (
    <header className={cn("sticky top-0 z-40 transition-all", scrolled ? "glass border-b border-border/70" : "bg-transparent")}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="Home" onClick={() => setOpen(false)}>
          <Logo />
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-surface-muted hover:text-foreground">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-3 md:flex">
          <LanguageSwitcher />
          {signedIn ? (
            <Link href="/app" className={buttonVariants({ variant: "gradient", size: "sm" })}>{dict.nav.dashboard}</Link>
          ) : (
            <>
              <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>{dict.common.login}</Link>
              <Link href="/signup" className={buttonVariants({ variant: "gradient", size: "sm" })}>{dict.common.getStarted}</Link>
            </>
          )}
        </div>
        <button type="button" className="grid size-10 place-items-center rounded-xl hover:bg-surface-muted md:hidden" aria-label={dict.ui.menu} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {open && (
        <div className="glass border-t border-border px-4 pb-6 pt-2 md:hidden">
          <nav className="flex flex-col" aria-label="Mobile">
            {links.map((l) => (
              <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-lg px-2 py-3 text-base font-medium">
                {l.label}
              </a>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-2">
            {signedIn ? (
              <Link href="/app" className={buttonVariants({ variant: "gradient" })}>{dict.nav.dashboard}</Link>
            ) : (
              <>
                <Link href="/signup" className={buttonVariants({ variant: "gradient" })}>{dict.common.getStarted}</Link>
                <Link href="/login" className={buttonVariants({ variant: "secondary" })}>{dict.common.login}</Link>
              </>
            )}
            <LanguageSwitcher className="mt-2 justify-center" />
          </div>
        </div>
      )}
    </header>
  );
}
