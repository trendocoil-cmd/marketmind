"use client";

import { Bell, Building2, Check, ChevronDown, Coins, HelpCircle, LogOut, Menu, Plus, Settings, User } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { markNotificationsRead, startNewBusiness, switchBusiness } from "@/app/app/actions";
import { logoutAction } from "@/app/(auth)/actions";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { Popover } from "@/components/ui/popover";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { MobileDrawer } from "./sidebar";
import type { NavItem } from "./nav";

export interface TopbarProps {
  user: { name: string | null; email: string; avatarUrl: string | null };
  business: { id: string; name: string; logoUrl: string | null };
  businesses: { id: string; name: string; role: string }[];
  credits: number;
  notifications: { id: string; title: string; body: string | null; link: string | null; createdAt: string; readAt: string | null }[];
  unread: number;
  nav: { allowed: string[]; groups: Record<NavItem["group"], string>; adminLabel: string; isAdmin: boolean };
  labels: { helpCenter: string };
}

function Avatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img src={url} alt="" className={cn("size-8 rounded-full object-cover", className)} />;
  return <span className={cn("grid size-8 place-items-center rounded-full bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))] text-sm font-semibold text-white", className)}>{name.slice(0, 1).toUpperCase()}</span>;
}

export function Topbar({ user, business, businesses, credits, notifications, unread, nav, labels }: TopbarProps) {
  const { dict, locale } = useI18n();
  const [drawer, setDrawer] = useState(false);
  const [, start] = useTransition();
  const [readAll, setReadAll] = useState(false);

  return (
    <header className="glass sticky top-0 z-30 border-b border-border/70">
      <div className="flex h-16 items-center gap-2 px-3 sm:px-6">
        <button className="grid size-10 place-items-center rounded-xl hover:bg-surface-muted lg:hidden" onClick={() => setDrawer(true)} aria-label={dict.ui.menu}>
          <Menu className="size-5" />
        </button>

        {/* Business switcher */}
        <Popover
          label={dict.ui.switchBusiness}
          align="start"
          className="w-72"
          trigger={() => (
            <span className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-surface-muted">
              {business.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={business.logoUrl} alt="" className="size-8 rounded-lg object-cover" />
              ) : (
                <span className="grid size-8 place-items-center rounded-lg bg-brand-100 text-brand-700"><Building2 className="size-4" /></span>
              )}
              <span className="max-w-[9rem] truncate text-sm font-semibold sm:max-w-[14rem]">{business.name}</span>
              <ChevronDown className="size-4 text-muted" />
            </span>
          )}
        >
          {(close) => (
            <div className="flex flex-col">
              <p className="px-3 py-2 text-xs font-semibold text-muted">{dict.ui.switchBusiness}</p>
              {businesses.map((b) => (
                <button key={b.id} className="flex items-center gap-2 rounded-xl px-3 py-2 text-start text-sm hover:bg-surface-muted" onClick={() => { close(); if (b.id !== business.id) start(async () => { await switchBusiness({ businessId: b.id }); }); }}>
                  <span className="flex-1 truncate">{b.name}</span>
                  <span className="text-xs text-muted">{dict.role[b.role as keyof typeof dict.role]}</span>
                  {b.id === business.id && <Check className="size-4 text-brand" />}
                </button>
              ))}
              <form action={startNewBusiness} className="mt-1 border-t border-border pt-1">
                <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-brand hover:bg-brand-50"><Plus className="size-4" />{dict.ui.newBusiness}</button>
              </form>
            </div>
          )}
        </Popover>

        <div className="ms-auto flex items-center gap-1 sm:gap-2">
          <Link href="/app/billing" className="hidden items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold shadow-soft hover:border-brand/40 sm:flex" title={dict.ui.credits}>
            <Coins className="size-3.5 text-amber-500" /> {credits.toLocaleString(locale)}
          </Link>

          {/* Notifications */}
          <Popover
            label={dict.ui.notifications}
            className="w-[min(22rem,calc(100vw-1.5rem))]"
            trigger={() => (
              <span className="relative grid size-10 place-items-center rounded-xl hover:bg-surface-muted">
                <Bell className="size-5" />
                {unread > 0 && !readAll && <span className="absolute end-1.5 top-1.5 grid min-w-4.5 place-items-center rounded-full bg-brand-accent px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
              </span>
            )}
          >
            {(close) => (
              <div className="flex max-h-[70vh] flex-col">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-sm font-semibold">{dict.ui.notifications}</span>
                  {unread > 0 && !readAll && (
                    <button className="text-xs font-medium text-brand hover:underline" onClick={() => { setReadAll(true); start(async () => { await markNotificationsRead({}); }); }}>{dict.ui.markAllRead}</button>
                  )}
                </div>
                <div className="overflow-y-auto">
                  {notifications.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">{dict.ui.noNotifications}</p>}
                  {notifications.map((n) => (
                    <Link
                      key={n.id}
                      href={n.link ?? "/app/notifications"}
                      onClick={() => { close(); if (!n.readAt) start(async () => { await markNotificationsRead({ id: n.id }); }); }}
                      className="flex gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-muted"
                    >
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt || readAll ? "bg-transparent" : "bg-brand")} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium leading-snug">{n.title}</span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>}
                        <span className="mt-1 block text-[11px] text-muted">{relativeTime(n.createdAt, locale)}</span>
                      </span>
                    </Link>
                  ))}
                </div>
                <Link href="/app/notifications" onClick={close} className="mt-1 border-t border-border px-3 py-2 text-center text-xs font-medium text-brand">{dict.ui.viewAll}</Link>
              </div>
            )}
          </Popover>

          {/* User menu */}
          <Popover label={dict.ui.profile} className="w-64" trigger={() => <span className="flex items-center rounded-full p-1 hover:bg-surface-muted"><Avatar name={user.name ?? user.email} url={user.avatarUrl} /></span>}>
            {(close) => (
              <div className="flex flex-col">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold">{user.name}</p>
                  <p className="truncate text-xs text-muted" dir="ltr">{user.email}</p>
                </div>
                <div className="border-t border-border py-1">
                  <Link href="/app/settings/account" onClick={close} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface-muted"><User className="size-4 text-muted" />{dict.ui.profile}</Link>
                  <Link href="/app/settings" onClick={close} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface-muted"><Settings className="size-4 text-muted" />{dict.nav.settings}</Link>
                  <Link href="/help" onClick={close} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-surface-muted"><HelpCircle className="size-4 text-muted" />{labels.helpCenter}</Link>
                  <div className="px-3 py-2"><LanguageSwitcher /></div>
                </div>
                <form action={logoutAction} className="border-t border-border pt-1">
                  <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-danger hover:bg-red-50"><LogOut className="size-4" />{dict.common.logout}</button>
                </form>
              </div>
            )}
          </Popover>
        </div>
      </div>
      <MobileDrawer open={drawer} onClose={() => setDrawer(false)} {...nav} />
    </header>
  );
}
