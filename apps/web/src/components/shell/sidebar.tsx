"use client";

import { createPortal } from "react-dom";
import {
  Bot, CalendarDays, ChartNoAxesCombined, Clapperboard, CreditCard, FolderOpen, Image, LayoutDashboard, Megaphone, MessageSquareText, Settings, Share2, ShieldCheck, WandSparkles, X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/cn";
import { NAV, type NavItem } from "./nav";

const ICONS: Record<string, LucideIcon> = { LayoutDashboard, Bot, MessageSquareText, CalendarDays, WandSparkles, Image, Clapperboard, Megaphone, FolderOpen, ChartNoAxesCombined, Share2, CreditCard, Settings };

export function isActive(pathname: string, href: string) {
  return href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({ allowed, groups, adminLabel, isAdmin, onNavigate }: { allowed: string[]; groups: Record<NavItem["group"], string>; adminLabel: string; isAdmin: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { dict } = useI18n();
  const items = NAV.filter((n) => !n.permission || allowed.includes(n.permission));
  return (
    <nav className="flex flex-col gap-6" aria-label="App">
      {(Object.keys(groups) as NavItem["group"][]).map((g) => {
        const list = items.filter((i) => i.group === g);
        if (!list.length) return null;
        return (
          <div key={g}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted/80">{groups[g]}</p>
            <ul className="flex flex-col gap-0.5">
              {list.map((n) => {
                const Icon = ICONS[n.icon]!;
                const active = isActive(pathname, n.href);
                return (
                  <li key={n.key}>
                    <Link
                      href={n.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                        active ? "bg-brand-50 text-brand-700" : "text-foreground/75 hover:bg-surface-muted hover:text-foreground",
                      )}
                    >
                      <Icon className={cn("size-4.5", active ? "text-brand" : "text-muted")} />
                      {dict.nav[n.key]}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {isAdmin && (
        <Link href="/admin" onClick={onNavigate} className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2 text-sm font-medium text-muted hover:text-foreground">
          <ShieldCheck className="size-4.5" /> {adminLabel}
        </Link>
      )}
    </nav>
  );
}

export function Sidebar(props: Parameters<typeof SidebarNav>[0]) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto border-e border-border bg-surface px-3 py-5 lg:flex">
      <Link href="/app" className="px-3"><Logo /></Link>
      <SidebarNav {...props} />
    </aside>
  );
}

export function MobileDrawer({ open, onClose, ...props }: Parameters<typeof SidebarNav>[0] & { open: boolean; onClose: () => void }) {
  // Rendered on <body>: the top bar's blur (backdrop-filter) would otherwise clip a fixed overlay to the bar's height.
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal>
      <button className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} aria-label="close" />
      <aside className="absolute inset-y-0 start-0 flex w-72 max-w-[85vw] animate-fade-up flex-col gap-6 overflow-y-auto bg-surface px-3 py-5 shadow-lift">
        <div className="flex items-center justify-between px-3">
          <Logo />
          <button onClick={onClose} className="grid size-9 place-items-center rounded-lg hover:bg-surface-muted" aria-label="close"><X className="size-5" /></button>
        </div>
        <SidebarNav {...props} onNavigate={onClose} />
      </aside>
    </div>,
    document.body,
  );
}
