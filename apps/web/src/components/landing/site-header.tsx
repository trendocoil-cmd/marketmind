"use client";

import { brand } from "@marketmind/core";
import { AnimatePresence, m } from "framer-motion";
import { ArrowLeft, ArrowRight, LayoutDashboard, LogIn, Menu, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { LanguageMenu } from "@/components/i18n/language-menu";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { buttonVariants } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { dirOf } from "@/i18n/config";
import { cn } from "@/lib/cn";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const { dict } = useI18n();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const closeMenu = useCallback(() => setOpen(false), []);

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
    <>
    <header className={cn("sticky top-0 z-40 transition-colors", open ? "bg-background" : scrolled ? "glass border-b border-border/70" : "bg-transparent")}>
      {/* Small screens: menu at the start edge · name in the middle · language + login at the end */}
      <div className="grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3 md:hidden">
        <div className="flex justify-start">
          <button type="button" className="grid size-11 place-items-center rounded-xl hover:bg-surface-muted" aria-label={dict.ui.menu} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((v) => !v)}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        <Link href="/" onClick={() => setOpen(false)} className="text-lg font-semibold tracking-tight max-[380px]:text-base" dir="ltr">
          {brand.name}
        </Link>
        <div className="flex items-center justify-end gap-0.5">
          <LanguageMenu plain className="[&>button]:size-11" />
          {signedIn ? (
            <Link href="/app" aria-label={dict.nav.dashboard} className="grid size-11 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted">
              <LayoutDashboard className="size-5" strokeWidth={1.8} />
            </Link>
          ) : (
            <Link href="/login" aria-label={dict.common.login} className="grid size-11 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted">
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
            <Link href="/app" className={buttonVariants({ size: "sm" })}>{dict.nav.dashboard}</Link>
          ) : (
            <>
              <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>{dict.common.login}</Link>
              <Link href="/signup" className={buttonVariants({ size: "sm" })}>{dict.common.getStarted}</Link>
            </>
          )}
        </div>
      </div>
    </header>
    <MobileMenu open={open} onClose={closeMenu} links={links} signedIn={signedIn} />
    </>
  );
}

/** Small screens: a light sheet under the header; links fade in one after another. */
function MobileMenu({ open, onClose, links, signedIn }: { open: boolean; onClose: () => void; links: { href: string; label: string }[]; signedIn: boolean }) {
  const { dict, locale } = useI18n();
  const Arrow = dirOf(locale) === "rtl" ? ArrowLeft : ArrowRight;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <m.div
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label={dict.ui.menu}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ duration: 0.2 }}
          className="fixed inset-x-0 top-16 bottom-0 z-30 flex flex-col overflow-y-auto border-t border-border bg-background md:hidden"
        >
          <m.nav
            aria-label="Mobile"
            className="flex flex-col px-5 pt-2"
            initial="hidden"
            animate="show"
            variants={{ show: { transition: { staggerChildren: 0.045, delayChildren: 0.05 } } }}
          >
            {links.map((l) => (
              <m.a
                key={l.href}
                href={l.href}
                onClick={onClose}
                variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: [0.22, 1, 0.36, 1] } } }}
                className="flex items-center justify-between border-b border-border py-4 text-xl font-semibold"
              >
                {l.label}
                <Arrow className="size-4 text-muted" />
              </m.a>
            ))}
          </m.nav>
          <m.div
            className="mt-auto flex flex-col gap-2.5 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.2 }}
          >
            {signedIn ? (
              <Link href="/app" onClick={onClose} className={buttonVariants({ size: "lg" })}>{dict.nav.dashboard}</Link>
            ) : (
              <>
                <Link href="/signup" onClick={onClose} className={buttonVariants({ size: "lg" })}>{dict.common.getStarted}</Link>
                <Link href="/login" onClick={onClose} className={buttonVariants({ variant: "secondary", size: "lg" })}>{dict.common.login}</Link>
              </>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
