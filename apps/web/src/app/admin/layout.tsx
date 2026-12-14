import { brand } from "@marketmind/core";
import { ArrowLeft, Bot, Building2, CircleDollarSign, LayoutDashboard, LifeBuoy, MessageSquareQuote, Package, TriangleAlert, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getMessages } from "@/i18n/server";
import { requireAdmin } from "@/lib/session";
import { AdminNav } from "./nav";

export const metadata: Metadata = { title: { default: "Admin", template: `%s · Admin · ${brand.name}` }, robots: { index: false } };

const ITEMS = [
  { key: "overview", href: "/admin", icon: LayoutDashboard },
  { key: "businesses", href: "/admin/businesses", icon: Building2 },
  { key: "users", href: "/admin/users", icon: Users },
  { key: "profitability", href: "/admin/profitability", icon: CircleDollarSign },
  { key: "plans", href: "/admin/plans", icon: Package },
  { key: "providers", href: "/admin/providers", icon: Bot },
  { key: "content", href: "/admin/content", icon: MessageSquareQuote },
  { key: "support", href: "/admin/support", icon: LifeBuoy },
  { key: "errors", href: "/admin/errors", icon: TriangleAlert },
] as const;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const s = await requireAdmin();
  const t = await getMessages("admin", await getLocale());
  return (
    <div className="flex min-h-dvh flex-col bg-surface-muted/40 lg:flex-row">
      <aside className="border-b border-border bg-surface lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:border-b-0 lg:border-e">
        <div className="flex items-center justify-between gap-2 px-5 py-4">
          <span className="font-bold">{brand.shortName} <span className="rounded-md bg-foreground px-1.5 py-0.5 text-xs text-background">{t.title}</span></span>
        </div>
        <AdminNav items={ITEMS.map((i) => ({ href: i.href, label: t.nav[i.key], icon: <i.icon className="size-4" /> }))} />
        <div className="hidden px-5 py-4 text-xs text-muted lg:block">
          <p className="truncate" dir="ltr">{s.user.email}</p>
          <p>{s.user.systemRole}</p>
          <Link href="/app" className="mt-3 inline-flex items-center gap-1 text-brand hover:underline"><ArrowLeft className="size-3.5 rtl:rotate-180" /> {t.backToApp}</Link>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
