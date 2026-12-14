import { LEAD_HOURS } from "@marketmind/services/content/just-in-time";
import { intlLocale } from "@/lib/format";
import { prisma } from "@marketmind/db";
import { occasionsBetween } from "@marketmind/services/occasions";
import { zonedDate } from "@marketmind/services/time";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { listContent } from "@/lib/content-data";
import { addDays, addMonths, hmOf, isYmd, startOfMonth, startOfWeek, ymdOf } from "@/lib/dates";
import { requireBusiness } from "@/lib/session";
import { CalendarView, type CalEvent, type CalItem } from "./calendar-view";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/app/calendar">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const tz = ctx.business.timezone;
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("content", locale), getDictionary(locale)]);
  const view = sp.view === "week" || sp.view === "day" ? sp.view : "month";
  const today = ymdOf(new Date(), tz);
  const anchor = isYmd(sp.date) ? sp.date : today;

  let from: string, to: string; // inclusive day range rendered
  if (view === "month") {
    from = startOfWeek(startOfMonth(anchor));
    to = addDays(startOfWeek(addDays(addMonths(anchor, 1), -1)), 6);
  } else if (view === "week") {
    from = startOfWeek(anchor);
    to = addDays(from, 6);
  } else {
    from = to = anchor;
  }
  const start = zonedDate(from, "00:00", tz);
  const end = zonedDate(addDays(to, 1), "00:00", tz);

  const [items, events, profile] = await Promise.all([
    listContent({ businessId: ctx.business.id, status: { not: "ARCHIVED" }, OR: [{ scheduledAt: { gte: start, lt: end } }, { scheduledAt: null, publishedAt: { gte: start, lt: end } }] }, { take: 400 }),
    prisma.calendarItem.findMany({ where: { businessId: ctx.business.id, date: { gte: start, lt: end }, type: { not: "HOLIDAY" } } }),
    prisma.businessProfile.findUnique({ where: { businessId: ctx.business.id }, select: { importantDates: true } }),
  ]);
  const occasions = occasionsBetween(start, end, ctx.business.country ?? "IL", (profile?.importantDates as { label: string; date: string; recurring?: boolean }[] | null) ?? []);

  const calItems: CalItem[] = items.map((i) => {
    const when = new Date(i.publishedAt ?? i.scheduledAt!);
    // Planned ideas are produced just-in-time: show the owner when the AI will prepare each one.
    const prep = i.status === "IDEA" && i.scheduledAt ? new Date(new Date(i.scheduledAt).getTime() - LEAD_HOURS[i.type] * 3600_000) : null;
    const preparesOn = prep ? new Intl.DateTimeFormat(intlLocale(locale), { weekday: "short", day: "numeric", month: "numeric", timeZone: tz }).format(prep < new Date() ? new Date() : prep) : undefined;
    return { id: i.id, type: i.type, status: i.status, title: i.title || i.caption || dict.contentType[i.type], day: ymdOf(when, tz), time: hmOf(when, tz), thumb: i.thumb, isVideo: i.isVideo, preparesOn };
  });
  const calEvents: CalEvent[] = [
    ...occasions.map((o) => ({ id: `o-${o.key}-${o.date}`, day: o.date, title: o.name[locale], kind: "holiday" as const })),
    ...events.map((e) => ({ id: e.id, day: ymdOf(e.date, tz), title: e.title, kind: e.type === "CAMPAIGN" ? ("campaign" as const) : ("custom" as const) })),
  ];

  return (
    <div>
      <PageHeader title={t.calendar.title} subtitle={t.calendar.subtitle} />
      <CalendarView
        view={view} anchor={anchor} today={today} from={from} to={to} items={calItems} events={calEvents} locale={locale}
        t={t.calendar} statusLabels={dict.status} canEdit={ctx.permissions.includes("content.edit")} canCreate={ctx.permissions.includes("content.create")}
      />
    </div>
  );
}
