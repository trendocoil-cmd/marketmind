import { prisma } from "@marketmind/db";
import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { dateTime } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { MarkAllRead } from "./mark-all";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const t = await getMessages("app", locale);
  const items = await prisma.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t.notifications.title} actions={unread > 0 && <MarkAllRead label={t.notifications.markAll} />} />
      {items.length === 0 ? (
        <EmptyState icon={Bell} title={t.notifications.empty} />
      ) : (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          {items.map((n) => (
            <li key={n.id}>
              <Link href={n.link ?? "#"} className={cn("flex gap-3 px-5 py-4 transition hover:bg-surface-muted", !n.readAt && "bg-brand-50/40")}>
                <span className={cn("mt-2 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand")} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-sm text-muted">{n.body}</p>}
                  <p className="mt-1 text-xs text-muted">{dateTime(n.createdAt, locale, ctx.business.timezone)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
