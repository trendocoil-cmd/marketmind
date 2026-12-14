"use client";

import { brand } from "@marketmind/core";
import { LayoutDashboard, LogIn, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { LanguageMenu } from "@/components/i18n/language-menu";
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
      {/* Small screens: menu at the start edge · name in the middle · language + login at the end */}
      <div className="grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3 md:hidden">
        <div className="flex justify-start">
          <button type="button" className="grid size-10 place-items-center rounded-xl hover:bg-surface-muted" aria-label={dict.ui.menu} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        <Link href="/" onClick={() => setOpen(false)} className="text-lg font-semibold tracking-tight max-[380px]:text-base" dir="ltr">
          {brand.name}
        </Link>
        <div className="flex items-center justify-end gap-1.5">
          <LanguageMenu plain />
          {signedIn ? (
            <Link href="/app" aria-label={dict.nav.dashboard} className="grid size-9 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted">
              <LayoutDashboard className="size-5" strokeWidth={1.8} />
            </Link>
          ) : (
            <Link href="/login" aria-label={dict.common.login} className="grid size-9 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted">
              <LogIn className="size-5 rtl:-scale-x-100" strokeWidth={1.8} />
            </Link>
          )}
        </div>
      </div>

      {/* Medium screens and up */}
      <div className="mx-auto hidden h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 md:flex">
        <Link href="/" aria-label="Home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1" aria-label="Main">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-surface-muted hover:text-foreground">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-3">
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
          </div>
        </div>
      )}
    </header>
  );
}
