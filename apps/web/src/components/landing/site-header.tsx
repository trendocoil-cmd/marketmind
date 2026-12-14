"use client";

import { brand } from "@marketmind/core";
import { ArrowLeft, ArrowRight, LayoutDashboard, LogIn, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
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
    <header className={cn("sticky top-0 z-40 transition-all", scrolled ? "glass border-b border-border/70" : "bg-transparent")}>
      {/* Small screens: menu at the start edge · name in the middle · language + login at the end */}
      <div className="grid h-16 grid-cols-[1fr_auto_1fr] items-center px-3 md:hidden">
        <div className="flex justify-start">
          <button type="button" className="grid size-10 place-items-center rounded-xl hover:bg-surface-muted" aria-label={dict.ui.menu} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((v) => !v)}>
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
    </header>
    <MobileMenu open={open} onClose={() => setOpen(false)} links={links} signedIn={signedIn} />
    </>
  );
}

const NIGHT = "radial-gradient(120% 60% at 100% 0%,#6d4aff55,transparent 60%),radial-gradient(90% 50% at 0% 100%,#ec489940,transparent 60%),linear-gradient(170deg,#2b2470 0%,#1d1650 55%,#160f3d 100%)";

/** Full-screen night menu for small screens: opens as a circle growing from the menu button, links slide in one by one. */
function MobileMenu({ open, onClose, links, signedIn }: { open: boolean; onClose: () => void; links: { href: string; label: string }[]; signedIn: boolean }) {
  const { dict, locale } = useI18n();
  const rtl = dirOf(locale) === "rtl";
  const Arrow = rtl ? ArrowLeft : ArrowRight;
  const origin = `${rtl ? "calc(100% - 2rem)" : "2rem"} 2rem`;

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

  const stagger = (i: number) => ({ transitionDelay: open ? `${180 + i * 70}ms` : "0ms" });
  const reveal = cn("transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]", open ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0");

  return (
    <div
      id="mobile-menu"
      role="dialog"
      aria-modal="true"
      aria-label={dict.ui.menu}
      inert={!open}
      className={cn("fixed inset-0 z-50 flex flex-col overflow-y-auto text-white md:hidden", !open && "pointer-events-none")}
      style={{
        background: NIGHT,
        clipPath: `circle(${open ? "150%" : "0%"} at ${origin})`,
        transition: "clip-path 650ms cubic-bezier(0.7,0,0.2,1)",
      }}
    >
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-[0.07] invert" aria-hidden />
      <div className="relative grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3">
        <div className="flex justify-start">
          <button type="button" onClick={onClose} aria-label={dict.ui.close} className="grid size-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 transition hover:bg-white/20">
            <X className="size-5" />
          </button>
        </div>
        <span className="text-lg font-semibold tracking-tight" dir="ltr">{brand.name}</span>
        <div className="flex justify-end">
          <LanguageMenu plain className="[&>button]:text-white [&>button:hover]:bg-white/10" />
        </div>
      </div>

      <nav className="relative mt-6 flex flex-col px-6" aria-label="Mobile">
        {links.map((l, i) => (
          <a
            key={l.href}
            href={l.href}
            onClick={onClose}
            style={stagger(i)}
            className={cn(reveal, "group flex items-center gap-4 border-b border-white/10 py-5")}
          >
            <span className="w-7 text-sm font-semibold tabular-nums text-white/40" dir="ltr">0{i + 1}</span>
            <span className="text-3xl font-bold tracking-tight">{l.label}</span>
            <span className="ms-auto grid size-10 place-items-center rounded-full bg-white/5 text-white/60 ring-1 ring-white/10 transition group-hover:bg-white group-hover:text-[#2b2470]">
              <Arrow className="size-4" />
            </span>
          </a>
        ))}
      </nav>

      <div className="relative mt-auto flex flex-col gap-3 px-6 pb-8 pt-10">
        {signedIn ? (
          <Link href="/app" onClick={onClose} style={stagger(links.length)} className={cn(reveal, buttonVariants({ variant: "gradient", size: "lg" }))}>
            <LayoutDashboard className="size-4" />{dict.nav.dashboard}
          </Link>
        ) : (
          <>
            <Link href="/signup" onClick={onClose} style={stagger(links.length)} className={cn(reveal, buttonVariants({ variant: "gradient", size: "lg" }), "shadow-[0_10px_40px_-10px_#ec4899]")}>
              {dict.common.getStarted} <Arrow className="size-4" />
            </Link>
            <Link href="/login" onClick={onClose} style={stagger(links.length + 1)} className={cn(reveal, "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold ring-1 ring-white/20 transition hover:bg-white/20")}>
              <LogIn className="size-4 rtl:-scale-x-100" />{dict.common.login}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
